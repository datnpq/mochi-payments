import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import {
  recordAcquirerCost, recordCapture, recordSettlement, releaseDueBalances, releasePending, releaseReserve,
} from '../../src/ledger/payments.ts';
import { confirmPayout, createPayout, failPayout, markPayoutSubmitted, returnPayout } from '../../src/ledger/payouts.ts';
import { getBalance, IdempotencyConflictError } from '../../src/ledger/post.ts';
import { recordChargeback, recordRefund, resolveChargeback, resolveChargebackTax, resolveRefund } from '../../src/ledger/reversals.ts';
import { addDays } from '../../src/ledger/terms.ts';
import { fundPayoutProvider, recordFxResult, remitTax } from '../../src/ledger/treasury.ts';
import { assertBooksBalance, balances, createMerchant, sale, T0, useDatabase, type TestDb } from './helpers.ts';

const at = (days: number) => addDays(T0, days);

async function vendor(db: TestDb, merchantId: string) {
  const get = (type: 'available' | 'pending' | 'rolling_reserve') => getBalance(db.pool, { type, merchantId, currency: 'USD' });
  return { available: await get('available'), pending: await get('pending'), reserve: await get('rolling_reserve') };
}

/** Puts `minor` US dollars into available through a real sale. */
async function fund(db: TestDb, merchantId: string, grossMinor: bigint): Promise<void> {
  const input = sale(merchantId, { grossMinor, taxMinor: 0n });
  const { paymentId } = await db.tx((tx) => recordCapture(tx, input));
  await db.tx((tx) => recordSettlement(tx, {
    acquirer: 'test_acquirer', batchRef: randomUUID(), currency: 'USD', receivableMinor: grossMinor, cashCurrency: 'USD',
    cashMinor: grossMinor, paymentIds: [paymentId], settledAt: at(2),
  }));
  await db.tx((tx) => releasePending(tx, paymentId, at(9)));
}

describe('the documented $30 sale, from capture to VND payout', () => {
  const db = useDatabase();

  test('leaves only revenue, cost and cash', async () => {
    const merchantId = await createMerchant(db);
    const payments: string[] = [];
    for (let i = 0; i < 4; i++) payments.push((await db.tx((tx) => recordCapture(tx, sale(merchantId)))).paymentId);
    // One sale: 3000 = 500 tax + 175 fee + 125 reserve + 2200 pending.
    assert.deepEqual(await balances(db), {
      acquirer_receivable: 12_000n, tax_payable: 2_000n, platform_revenue: 700n, rolling_reserve: 500n, pending: 8_800n,
    });

    await db.tx((tx) => recordAcquirerCost(tx, { acquirer: 'test_acquirer', reportLineRef: 'fees-1', currency: 'USD', costMinor: 400n, at: at(2) }));
    await db.tx((tx) => recordSettlement(tx, {
      acquirer: 'test_acquirer', batchRef: 'batch-1', currency: 'USD', receivableMinor: 11_600n, cashCurrency: 'USD',
      cashMinor: 11_600n, paymentIds: payments, settledAt: at(2),
    }));

    assert.deepEqual(await releaseDueBalances(db.pool, at(8.9)), { pending: 0, reserves: 0 });
    assert.deepEqual(await releaseDueBalances(db.pool, at(9)), { pending: 4, reserves: 0 });
    assert.deepEqual(await releaseDueBalances(db.pool, at(61.9)), { pending: 0, reserves: 0 });
    assert.deepEqual(await releaseDueBalances(db.pool, at(62)), { pending: 0, reserves: 4 });
    assert.deepEqual(await vendor(db, merchantId), { available: 9_300n, pending: 0n, reserve: 0n });

    // 9300 - 1% spread (93) = 9207 cents at 26,000 = VND 2,393,820.
    const { payoutId } = await db.tx((tx) => createPayout(tx, {
      requestId: 'w1', merchantId, midRate: '26000', rateSource: 'test', provider: 'test_provider', now: at(63),
    }));
    assert.deepEqual(await balances(db, 'VND'), { fx_clearing: 2_393_820n, payout_in_transit: 2_393_820n });
    await db.tx((tx) => fundPayoutProvider(tx, { ref: 'fund-1', currency: 'USD', amountMinor: 9_250n, at: at(63) }));
    await db.tx((tx) => markPayoutSubmitted(tx, payoutId, 'prov_1', at(63)));
    await db.tx((tx) => confirmPayout(tx, { payoutId, sourceCostMinor: 9_200n, providerFeeMinor: 50n, at: at(64) }));
    await db.tx((tx) => remitTax(tx, { ref: 'vat-q1', currency: 'USD', taxMinor: 2_000n, cashCurrency: 'USD', cashMinor: 2_000n, at: at(90) }));

    assert.deepEqual(await balances(db, 'VND'), {});
    // Income 700 + 93 + 7 - cost 450 = 350, which is exactly the cash left.
    assert.deepEqual(await balances(db), {
      platform_revenue: 700n, fx_revenue: 93n, fx_gain_loss: 7n, processing_cost: 450n, cash_operating: 350n,
    });
    await assertBooksBalance(db);
  });
});

describe('a sale in EUR for a USD vendor', () => {
  const db = useDatabase();

  test('keeps tax in EUR and closes both FX legs', async () => {
    const merchantId = await createMerchant(db);
    const { paymentId } = await db.tx((tx) => recordCapture(tx, sale(merchantId, { currency: 'EUR', fxRate: '1.10' })));
    assert.deepEqual(await balances(db, 'EUR'), { acquirer_receivable: 3_000n, tax_payable: 500n, fx_clearing: -2_500n });
    // 3300 x 4.5% + 40 = 188.5 -> 189; 2750 x 5% = 137.5 -> 138.
    assert.deepEqual(await balances(db), { fx_clearing: 2_750n, platform_revenue: 189n, rolling_reserve: 138n, pending: 2_423n });

    await db.tx((tx) => recordSettlement(tx, {
      acquirer: 'test_acquirer', batchRef: 'eur-1', currency: 'EUR', receivableMinor: 3_000n, cashCurrency: 'USD',
      cashMinor: 3_290n, paymentIds: [paymentId], settledAt: at(2),
    }));
    await db.tx((tx) => remitTax(tx, { ref: 'oss-q1', currency: 'EUR', taxMinor: 500n, cashCurrency: 'USD', cashMinor: 550n, at: at(90) }));
    assert.deepEqual(await balances(db, 'EUR'), {});
    assert.equal((await balances(db))['fx_clearing'], 10n);
    await db.tx((tx) => recordFxResult(tx, { ref: 'eur-1', currency: 'USD', gainMinor: -10n, at: at(90) }));
    assert.deepEqual(await balances(db), { platform_revenue: 189n, rolling_reserve: 138n, pending: 2_423n, cash_operating: 2_740n, fx_gain_loss: -10n });
    await assertBooksBalance(db);
  });

  test('partial refunds add up to the exact original amounts', async () => {
    const merchantId = await createMerchant(db);
    const { paymentId } = await db.tx((tx) => recordCapture(tx, sale(merchantId, { currency: 'EUR', fxRate: '1.0937', grossMinor: 2_999n, taxMinor: 503n })));
    const before = await balances(db, 'EUR');
    for (const [i, amountMinor] of [333n, 1_000n, 1n, 1_665n].entries()) {
      await db.tx((tx) => recordRefund(tx, { requestId: `eur-r${i}`, paymentId, amountMinor, reason: 'requested', at: at(3) }));
    }
    const p = (await db.pool.query('SELECT status, reversed_tax_minor, reversed_net_settle_minor = net_settle_minor AS all_net FROM payments WHERE id = $1', [paymentId])).rows[0];
    assert.deepEqual(p, { status: 'reversed', reversed_tax_minor: 503n, all_net: true });
    const after = await balances(db, 'EUR');
    assert.equal(before['tax_payable']! - (after['tax_payable'] ?? 0n), 503n);
    assert.equal((after['acquirer_receivable'] ?? 0n), before['acquirer_receivable']! - 2_999n);
    await assertBooksBalance(db);
  });
});

describe('refunds and chargebacks', () => {
  const db = useDatabase();

  test('a full refund keeps the fee, so the vendor owes it', async () => {
    const merchantId = await createMerchant(db);
    const { paymentId } = await db.tx((tx) => recordCapture(tx, sale(merchantId)));
    await db.tx((tx) => recordRefund(tx, { requestId: 'full', paymentId, amountMinor: 3_000n, reason: 'requested', at: at(1) }));
    assert.deepEqual(await vendor(db, merchantId), { available: -175n, pending: 0n, reserve: 0n });
    await assert.rejects(db.tx((tx) => recordRefund(tx, { requestId: 'again', paymentId, amountMinor: 1n, reason: 'requested', at: at(1) })), /exceeds the refundable amount 0/);
    assert.equal(await db.tx((tx) => releaseReserve(tx, paymentId, at(100))), null);
  });

  test('a refund uses payable sums first and touches the reserve last', async () => {
    const merchantId = await createMerchant(db);
    await fund(db, merchantId, 10_000n); // available 9,010, reserve 500
    const { paymentId } = await db.tx((tx) => recordCapture(tx, sale(merchantId)));
    await db.tx((tx) => recordRefund(tx, { requestId: 'order', paymentId, amountMinor: 3_000n, reason: 'requested', at: at(1) }));
    assert.deepEqual(await vendor(db, merchantId), { available: 9_010n - 300n, pending: 0n, reserve: 625n });
  });

  test('nothing is released while balances are held after termination for cause', async () => {
    const merchantId = await createMerchant(db);
    const { paymentId } = await db.tx((tx) => recordCapture(tx, sale(merchantId)));
    await db.tx((tx) => recordSettlement(tx, {
      acquirer: 'test_acquirer', batchRef: 'held', currency: 'USD', receivableMinor: 3_000n, cashCurrency: 'USD', cashMinor: 3_000n, paymentIds: [paymentId], settledAt: at(2),
    }));
    await db.pool.query("UPDATE merchants SET status = 'terminated', balances_held_until = $2 WHERE id = $1", [merchantId, at(120)]);
    await releaseDueBalances(db.pool, at(119));
    assert.equal(await db.tx((tx) => releasePending(tx, paymentId, at(119))), null);
    assert.equal(await db.tx((tx) => releaseReserve(tx, paymentId, at(119))), null);
    assert.deepEqual(await vendor(db, merchantId), { available: 0n, pending: 2_200n, reserve: 125n });
    await releaseDueBalances(db.pool, at(120));
    assert.deepEqual(await vendor(db, merchantId), { available: 2_325n, pending: 0n, reserve: 0n });
  });

  test('a refund the acquirer cannot complete is reversed once', async () => {
    const merchantId = await createMerchant(db);
    const { paymentId } = await db.tx((tx) => recordCapture(tx, sale(merchantId)));
    const { refundId } = await db.tx((tx) => recordRefund(tx, { requestId: 'fails', paymentId, amountMinor: 1_500n, reason: 'requested', at: at(1) }));
    assert.deepEqual(await vendor(db, merchantId), { available: 0n, pending: 950n, reserve: 125n });
    assert.ok(await db.tx((tx) => resolveRefund(tx, { refundId, outcome: 'failed', at: at(2) })));
    assert.equal(await db.tx((tx) => resolveRefund(tx, { refundId, outcome: 'failed', at: at(2) })), null);
    assert.deepEqual(await vendor(db, merchantId), { available: 1_250n, pending: 950n, reserve: 125n });
  });

  test('two refunds racing for the same payment cannot exceed it', async () => {
    const merchantId = await createMerchant(db);
    const { paymentId } = await db.tx((tx) => recordCapture(tx, sale(merchantId)));
    const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) =>
      db.tx((tx) => recordRefund(tx, { requestId: `race-${i}`, paymentId, amountMinor: 1_000n, reason: 'requested', at: at(1) }))));
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 3);
  });

  test('a lost chargeback costs the vendor the sale plus $15', async () => {
    const merchantId = await createMerchant(db);
    const { paymentId } = await db.tx((tx) => recordCapture(tx, sale(merchantId)));
    const before = await balances(db);
    const { chargebackId } = await db.tx((tx) => recordChargeback(tx, {
      paymentId, acquirer: 'test_acquirer', acquirerDisputeId: 'd1', network: 'visa', reasonCode: '10.4', amountMinor: 3_000n, receivedAt: at(5),
    }));
    assert.deepEqual(await vendor(db, merchantId), { available: -1_675n, pending: 0n, reserve: 0n });
    await assert.rejects(db.tx((tx) => resolveChargebackTax(tx, { chargebackId, relief: true, at: at(6) })), /only after a loss/);
    await db.tx((tx) => resolveChargeback(tx, { chargebackId, outcome: 'lost', at: at(40) }));
    assert.equal((await balances(db))['tax_recoverable'], 500n);
    await db.tx((tx) => resolveChargebackTax(tx, { chargebackId, relief: false, at: at(50) }));
    const after = await balances(db);
    assert.equal(after['tax_recoverable'], undefined);
    assert.equal(after['dispute_loss'], 500n);
    assert.equal(after['chargeback_fee_revenue'], 1_500n);
    assert.equal(before['tax_payable'], after['tax_payable']);
  });

  test('a won chargeback returns the sale but not the fee', async () => {
    const merchantId = await createMerchant(db);
    const { paymentId } = await db.tx((tx) => recordCapture(tx, sale(merchantId)));
    const { chargebackId } = await db.tx((tx) => recordChargeback(tx, {
      paymentId, acquirer: 'test_acquirer', acquirerDisputeId: 'd2', network: 'visa', reasonCode: '13.1', amountMinor: 3_000n, receivedAt: at(5),
    }));
    await db.tx((tx) => resolveChargeback(tx, { chargebackId, outcome: 'won', at: at(40) }));
    assert.equal(await db.tx((tx) => resolveChargeback(tx, { chargebackId, outcome: 'won', at: at(41) })), null);
    assert.equal((await vendor(db, merchantId)).available, 3_000n - 500n - 175n - 1_500n);
    await assert.rejects(db.tx((tx) => resolveChargeback(tx, { chargebackId, outcome: 'lost', at: at(42) })), /already won/);
  });

  test('a chargeback after a full refund is still recorded, without reversing tax twice', async () => {
    const merchantId = await createMerchant(db);
    const { paymentId } = await db.tx((tx) => recordCapture(tx, sale(merchantId)));
    await db.tx((tx) => recordRefund(tx, { requestId: 'before-dispute', paymentId, amountMinor: 3_000n, reason: 'requested', at: at(1) }));
    await db.tx((tx) => recordChargeback(tx, {
      paymentId, acquirer: 'test_acquirer', acquirerDisputeId: 'd3', network: 'mastercard', reasonCode: '4853', amountMinor: 3_000n, receivedAt: at(5),
    }));
    const { rows } = await db.pool.query("SELECT tax_minor, net_settle_minor FROM chargebacks WHERE acquirer_dispute_id = 'd3'");
    assert.deepEqual(rows[0], { tax_minor: 0n, net_settle_minor: 3_000n });
    assert.equal((await vendor(db, merchantId)).available, -175n - 3_000n - 1_500n);
  });

  test('a sale smaller than its fee leaves the vendor owing the difference', async () => {
    const merchantId = await createMerchant(db);
    await db.tx((tx) => recordCapture(tx, sale(merchantId, { grossMinor: 30n, taxMinor: 0n })));
    assert.deepEqual(await vendor(db, merchantId), { available: -11n, pending: 0n, reserve: 0n }); // fee 1.35 -> 1 + 40
  });

  test('the monthly ratio view counts chargebacks received against sales captured in that month', async () => {
    const merchantId = await createMerchant(db);
    for (let i = 0; i < 4; i++) {
      const { paymentId } = await db.tx((tx) => recordCapture(tx, sale(merchantId)));
      if (i === 0) {
        await db.tx((tx) => recordChargeback(tx, {
          paymentId, acquirer: 'test_acquirer', acquirerDisputeId: 'd4', network: 'visa', reasonCode: '10.4', amountMinor: 3_000n, receivedAt: at(5),
        }));
      }
    }
    const { rows } = await db.pool.query('SELECT chargebacks, transactions, ratio_bps::int AS bps FROM merchant_chargeback_ratio WHERE merchant_id = $1', [merchantId]);
    assert.deepEqual(rows, [{ chargebacks: 1n, transactions: 4n, bps: 2_500 }]);
  });

  test('the books balance after everything above', () => assertBooksBalance(db));
});

describe('idempotency and concurrency', () => {
  const db = useDatabase();

  test('twenty deliveries of one capture post once', async () => {
    const merchantId = await createMerchant(db);
    const input = sale(merchantId);
    const results = await Promise.all(Array.from({ length: 20 }, () => db.tx((tx) => recordCapture(tx, input))));
    assert.equal(results.filter((r) => !r.replayed).length, 1);
    assert.equal(new Set(results.map((r) => r.transactionId)).size, 1);
    assert.equal((await vendor(db, merchantId)).pending, 2_200n);
    await assert.rejects(db.tx((tx) => recordCapture(tx, { ...input, grossMinor: 3_001n })), IdempotencyConflictError);
  });

  test('150 parallel captures on shared platform accounts do not deadlock or lose updates', async () => {
    const merchantId = await createMerchant(db);
    await Promise.all(Array.from({ length: 150 }, () => db.tx((tx) => recordCapture(tx, sale(merchantId)))));
    assert.deepEqual(await vendor(db, merchantId), { available: 0n, pending: 330_000n, reserve: 18_750n });
  });

  test('a payment cannot be settled twice', async () => {
    const merchantId = await createMerchant(db);
    const { paymentId } = await db.tx((tx) => recordCapture(tx, sale(merchantId)));
    const settle = (batchRef: string) => db.tx((tx) => recordSettlement(tx, {
      acquirer: 'test_acquirer', batchRef, currency: 'USD', receivableMinor: 3_000n, cashCurrency: 'USD', cashMinor: 3_000n, paymentIds: [paymentId], settledAt: at(2),
    }));
    await settle('b1');
    assert.equal((await settle('b1')).replayed, true);
    await assert.rejects(settle('b2'), /already settled/);
    const released = await Promise.all(Array.from({ length: 8 }, () => db.tx((tx) => releasePending(tx, paymentId, at(9)))));
    assert.equal(released.filter(Boolean).length, 1);
  });

  test('the books balance after everything above', () => assertBooksBalance(db));
});

describe('payouts', () => {
  const db = useDatabase();
  const payout = (merchantId: string, requestId: string, extra: { amountMinor?: bigint; midRate?: string; now?: Date } = {}) =>
    db.tx((tx) => createPayout(tx, { requestId, merchantId, midRate: '26000', provider: 'test_provider', now: at(10), ...extra }));

  test('are refused until KYB, tax form, beneficiary and minimum are in order', async () => {
    for (const [override, message] of [
      [{ kyb_status: 'pending' }, /KYB is pending/], [{ tax_form_status: 'missing' }, /tax form is missing/],
      [{ status: 'suspended' }, /merchant is suspended/], [{ payout_beneficiary_ref: null }, /no payout beneficiary/],
      [{ payouts_blocked_reason: 'under review' }, /under review/],
    ] as const) {
      const merchantId = await createMerchant(db, override);
      await fund(db, merchantId, 20_000n);
      await assert.rejects(payout(merchantId, randomUUID()), message);
    }
    const small = await createMerchant(db);
    await fund(db, small, 5_000n);
    await assert.rejects(payout(small, 'small'), /below the minimum 5000/);
  });

  test('two requests racing for one balance pay it once', async () => {
    const merchantId = await createMerchant(db);
    await fund(db, merchantId, 20_000n); // available 18,060
    const results = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => payout(merchantId, `race-${i}`, { amountMinor: 10_000n })));
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal((await vendor(db, merchantId)).available, 8_060n);
  });

  test('a retry with a newer rate returns the first payout', async () => {
    const merchantId = await createMerchant(db);
    await fund(db, merchantId, 20_000n);
    const first = await payout(merchantId, 'retry');
    const second = await payout(merchantId, 'retry', { midRate: '26100' });
    assert.deepEqual([second.payoutId, second.replayed], [first.payoutId, true]);
  });

  test('a rejected payout gives back everything, including the spread', async () => {
    const merchantId = await createMerchant(db);
    await fund(db, merchantId, 20_000n);
    const { payoutId } = await payout(merchantId, 'rejected');
    assert.equal((await vendor(db, merchantId)).available, 0n);
    await db.tx((tx) => failPayout(tx, { payoutId, reason: 'invalid account', at: at(11) }));
    assert.equal(await db.tx((tx) => failPayout(tx, { payoutId, reason: 'invalid account', at: at(11) })), null);
    assert.equal((await vendor(db, merchantId)).available, 18_060n);
    await assert.rejects(db.tx((tx) => confirmPayout(tx, { payoutId, sourceCostMinor: 1n, providerFeeMinor: 0n, at: at(12) })), /cannot confirm from failed/);
  });

  test('a payout returned by the bank makes the vendor whole', async () => {
    const merchantId = await createMerchant(db);
    await fund(db, merchantId, 20_000n);
    const { payoutId } = await payout(merchantId, 'returned');
    await db.tx((tx) => markPayoutSubmitted(tx, payoutId, 'prov_ret', at(10)));
    await db.tx((tx) => confirmPayout(tx, { payoutId, sourceCostMinor: 17_879n, providerFeeMinor: 0n, at: at(11) }));
    await db.tx((tx) => returnPayout(tx, { payoutId, returnedSourceMinor: 17_600n, reason: 'account closed', at: at(13) }));
    assert.equal((await vendor(db, merchantId)).available, 18_060n);
  });

  test('the 0.8% spread applies after US$10,000 paid in the prior calendar month', async () => {
    const merchantId = await createMerchant(db);
    await fund(db, merchantId, 5_000_000n);
    const january = await payout(merchantId, 'jan', { amountMinor: 1_000_000n, now: new Date('2027-01-31T23:00:00Z') });
    await db.tx((tx) => markPayoutSubmitted(tx, january.payoutId, 'prov_jan', at(27)));
    await db.tx((tx) => confirmPayout(tx, { payoutId: january.payoutId, sourceCostMinor: 990_000n, providerFeeMinor: 0n, at: new Date('2027-01-31T23:59:59Z') }));
    await payout(merchantId, 'jan-2', { amountMinor: 100_000n, now: new Date('2027-01-31T23:59:59Z') });
    await payout(merchantId, 'feb', { amountMinor: 100_000n, now: new Date('2027-02-01T00:00:00Z') });
    await payout(merchantId, 'mar', { amountMinor: 100_000n, now: new Date('2027-03-01T00:00:00Z') });
    const { rows } = await db.pool.query('SELECT spread_bps, spread_minor FROM payouts WHERE merchant_id = $1 ORDER BY created_at', [merchantId]);
    assert.deepEqual(rows.map((r) => [r.spread_bps, r.spread_minor]), [[100, 10_000n], [100, 1_000n], [80, 800n], [100, 1_000n]]);
  });

  test('a USD payout has no spread and no conversion', async () => {
    const merchantId = await createMerchant(db, { payout_currency: 'USD', country: 'SG' });
    await fund(db, merchantId, 20_000n);
    const { payoutId } = await db.tx((tx) => createPayout(tx, { requestId: 'usd', merchantId, provider: 'test_provider', now: at(10) }));
    await db.tx((tx) => markPayoutSubmitted(tx, payoutId, 'prov_usd', at(10)));
    await db.tx((tx) => confirmPayout(tx, { payoutId, sourceCostMinor: 18_060n, providerFeeMinor: 25n, at: at(11) }));
    const { rows } = await db.pool.query('SELECT spread_bps, target_minor FROM payouts WHERE id = $1', [payoutId]);
    assert.deepEqual(rows[0], { spread_bps: 0, target_minor: 18_060n });
  });

  test('the books balance after everything above', () => assertBooksBalance(db));
});
