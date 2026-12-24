import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { credits, perMillionTokens, type Usage } from '../../src/billing/credits.ts';
import {
  chargeUsage, expireHolds, failCreditRefund, getOrCreateWallet, grantPromotional, placeHold, recordTopUpChargeback, refundUnconsumed,
  releaseHold, resolveTopUpChargeback, setModelPrice, settleHold, topUp,
} from '../../src/billing/wallet.ts';
import { recordRefund } from '../../src/ledger/reversals.ts';
import { getBalance, IdempotencyConflictError } from '../../src/ledger/post.ts';
import { addDays } from '../../src/ledger/terms.ts';
import { assertBooksBalance, createMerchant, sale, T0, useDatabase, type TestDb } from '../ledger/helpers.ts';

let merchantId: string;
const db = useDatabase({ max: 40, seed: seedPrices });
const MODEL = 'model-a'; // 1 credit per million input tokens, 10 per million output


async function seedPrices(db: TestDb): Promise<void> {
  merchantId = await createMerchant(db);
  const price = { inputPico: perMillionTokens('1'), cachedInputPico: perMillionTokens('0.1'), cacheWritePico: perMillionTokens('1.25'), outputPico: perMillionTokens('10'), requestPico: 0n };
  await db.tx((tx) => setModelPrice(tx, merchantId, MODEL, price, addDays(T0, -1)));
}

const newWallet = () => db.tx((tx) => getOrCreateWallet(tx, merchantId, randomUUID()));
const buy = (walletId: string, amount: string, overrides = {}) =>
  db.tx((tx) => topUp(tx, { walletId, creditsPico: credits(amount), capture: sale(merchantId, overrides) }));
const use = (walletId: string, usage: Usage, idempotencyKey: string = randomUUID(), now = T0) =>
  db.tx((tx) => chargeUsage(tx, { walletId, idempotencyKey, model: MODEL, usage, now }));
const state = async (walletId: string) => {
  const { rows } = await db.pool.query('SELECT balance_pico, held_pico, frozen_reason FROM ai_credit_wallets WHERE id = $1', [walletId]);
  return { balance: BigInt(rows[0].balance_pico), held: BigInt(rows[0].held_pico), frozen: rows[0].frozen_reason as string | null };
};
const lots = async (walletId: string) => (await db.pool.query('SELECT remaining_pico FROM ai_credit_lots WHERE wallet_id = $1 ORDER BY id', [walletId]))
  .rows.map((r) => BigInt(r.remaining_pico));

describe('top-up', () => {
  test('posts an ordinary sale and grants the credits together', async () => {
    const vendor = await createMerchant(db);
    const walletId = await db.tx((tx) => getOrCreateWallet(tx, vendor, randomUUID()));
    const capture = sale(vendor);
    const [a, b] = await Promise.all([0, 1].map(() => db.tx((tx) => topUp(tx, { walletId, creditsPico: credits('25'), capture }))));
    assert.equal(a!.lotId, b!.lotId);
    assert.deepEqual([a!.replayed, b!.replayed].sort(), [false, true]);
    assert.equal((await state(walletId)).balance, credits('25'));
    assert.equal(await getBalance(db.pool, { type: 'pending', merchantId: vendor, currency: 'USD' }), 2_200n);
  });

  test('refuses a payment that belongs to another vendor', async () => {
    const other = await createMerchant(db);
    const walletId = await newWallet();
    await assert.rejects(db.tx((tx) => topUp(tx, { walletId, creditsPico: credits('1'), capture: sale(other) })), /another vendor/);
  });
});

describe('deduction', () => {
  test('200 parallel calls against credit for 100 spend exactly 100', async () => {
    const walletId = await newWallet();
    await buy(walletId, '60');
    await buy(walletId, '40');
    const results = await Promise.all(Array.from({ length: 200 }, () => use(walletId, { inputTokens: 1_000_000 })));
    assert.equal(results.filter((r) => r.status === 'charged').length, 100);
    assert.equal(results.filter((r) => r.status === 'insufficient').length, 100);
    assert.deepEqual(await state(walletId), { balance: 0n, held: 0n, frozen: null });
    assert.deepEqual(await lots(walletId), [0n, 0n]);
    const { rows } = await db.pool.query(
      'SELECT sum(d.amount_pico) AS drawn FROM ai_credit_lot_draws d JOIN ai_credit_lots l ON l.id = d.lot_id WHERE l.wallet_id = $1', [walletId]);
    assert.equal(BigInt(rows[0].drawn), credits('100'));
  });

  test('50 deliveries of the same usage event charge once', async () => {
    const walletId = await newWallet();
    await buy(walletId, '10');
    const results = await Promise.all(Array.from({ length: 50 }, () => use(walletId, { inputTokens: 1_000_000 }, 'same')));
    assert.equal(results.filter((r) => r.status === 'charged' && !r.replayed).length, 1);
    assert.equal((await state(walletId)).balance, credits('9'));
    await assert.rejects(use(walletId, { inputTokens: 2 }, 'same'), IdempotencyConflictError);
  });

  test('uses the oldest lot first and splits a call across lots', async () => {
    const walletId = await newWallet();
    for (const amount of ['1', '2', '3']) await buy(walletId, amount);
    await use(walletId, { inputTokens: 1_500_000, outputTokens: 100_000 }); // 2.5 credits
    assert.deepEqual(await lots(walletId), [0n, credits('0.5'), credits('3')]);
  });

  test('uses promotional credits before purchased ones', async () => {
    const walletId = await newWallet();
    await buy(walletId, '5');
    await db.tx((tx) => grantPromotional(tx, walletId, credits('2')));
    await use(walletId, { inputTokens: 3_000_000 });
    assert.deepEqual(await lots(walletId), [credits('4'), 0n]);
  });

  test('keeps fractions of a credit exactly', async () => {
    const walletId = await newWallet();
    await buy(walletId, '1');
    for (let i = 0; i < 3; i++) await use(walletId, { cachedInputTokens: 1 });
    assert.equal((await state(walletId)).balance, credits('0.9999997'));
  });

  test('uses the price in force at the time of the call', async () => {
    const walletId = await newWallet();
    await buy(walletId, '10');
    const price = { inputPico: perMillionTokens('2'), cachedInputPico: 0n, cacheWritePico: 0n, outputPico: 0n, requestPico: 0n };
    await db.tx((tx) => setModelPrice(tx, merchantId, MODEL, price, addDays(T0, 100)));
    const before = await use(walletId, { inputTokens: 1_000_000 });
    const after = await use(walletId, { inputTokens: 1_000_000 }, randomUUID(), addDays(T0, 101));
    assert.deepEqual([before, after].map((r) => r.status === 'charged' && r.costPico), [credits('1'), credits('2')]);
  });

  test('the database refuses a negative wallet and a balance that differs from its lots', async () => {
    const walletId = await newWallet();
    await buy(walletId, '1');
    await assert.rejects(db.pool.query('UPDATE ai_credit_wallets SET balance_pico = -1 WHERE id = $1', [walletId]), /violates check/);
    await assert.rejects(db.pool.query('UPDATE ai_credit_wallets SET balance_pico = balance_pico + 1 WHERE id = $1', [walletId]), /differs from its lots/);
    await assert.rejects(db.pool.query('DELETE FROM ai_usage_events'), /immutable/);
  });
});

describe('streaming holds', () => {
  const hold = (walletId: string, outputTokens: number, idempotencyKey: string = randomUUID()) => db.tx((tx) =>
    placeHold(tx, { walletId, idempotencyKey, model: MODEL, maxUsage: { outputTokens }, ttlSeconds: 600, now: T0 }));
  const held = async (walletId: string, outputTokens: number) => {
    const h = await hold(walletId, outputTokens);
    assert.equal(h.status, 'held');
    return h.status === 'held' ? h.holdId : '';
  };

  test('charge the actual tokens and free the rest', async () => {
    const walletId = await newWallet();
    await buy(walletId, '10');
    const holdId = await held(walletId, 800_000); // 8 credits
    assert.equal((await use(walletId, { inputTokens: 3_000_000 })).status, 'insufficient');
    const settled = await Promise.all(Array.from({ length: 5 }, () => db.tx((tx) => settleHold(tx, { holdId, usage: { outputTokens: 120_000 }, now: T0 }))));
    assert.equal(settled.filter((r) => !r.replayed).length, 1);
    assert.deepEqual(await state(walletId), { balance: credits('8.8'), held: 0n, frozen: null });
  });

  test('parallel holds never promise more than the balance', async () => {
    const walletId = await newWallet();
    await buy(walletId, '10');
    const results = await Promise.all(Array.from({ length: 50 }, () => hold(walletId, 100_000)));
    assert.equal(results.filter((r) => r.status === 'held').length, 10);
    assert.deepEqual(await state(walletId), { balance: credits('10'), held: credits('10'), frozen: null });
  });

  test('usage above the hold takes the free balance and records the shortfall', async () => {
    const walletId = await newWallet();
    await buy(walletId, '3');
    const holdId = await held(walletId, 200_000);
    const result = await db.tx((tx) => settleHold(tx, { holdId, usage: { outputTokens: 500_000 }, now: T0 }));
    assert.deepEqual([result.chargedPico, result.shortfallPico], [credits('3'), credits('2')]);
    assert.equal((await state(walletId)).balance, 0n);
  });

  test('expired holds are freed, and a late settlement is still charged', async () => {
    const walletId = await newWallet();
    await buy(walletId, '10');
    const holdId = await held(walletId, 500_000);
    assert.equal(await expireHolds(db.pool, new Date(T0.getTime() + 599_000)), 0);
    assert.ok(await expireHolds(db.pool, new Date(T0.getTime() + 600_000)) >= 1); // other tests leave holds too
    assert.equal((await state(walletId)).held, 0n);
    await db.tx((tx) => settleHold(tx, { holdId, usage: { outputTokens: 100_000 }, now: addDays(T0, 1) }));
    assert.equal((await state(walletId)).balance, credits('9'));
  });

  test('a released hold cannot be released again', async () => {
    const walletId = await newWallet();
    await buy(walletId, '10');
    const holdId = await held(walletId, 500_000);
    assert.equal(await db.tx((tx) => releaseHold(tx, holdId, T0)), true);
    assert.equal(await db.tx((tx) => releaseHold(tx, holdId, T0)), false);
    assert.deepEqual(await state(walletId), { balance: credits('10'), held: 0n, frozen: null });
  });
});

describe('refund of unconsumed credits', () => {
  const refund = (lotId: bigint, requestId: string, now: Date, legalEntitlement = false) =>
    db.tx((tx) => refundUnconsumed(tx, { lotId, requestId, reason: 'requested', now, legalEntitlement }));

  test('returns the unused share within 14 days, once', async () => {
    const walletId = await newWallet();
    const { lotId } = await buy(walletId, '10');
    await use(walletId, { inputTokens: 4_000_000 });
    const first = await refund(lotId, 'u1', addDays(T0, 14));
    assert.deepEqual(first.status === 'refunded' && [first.amountMinor, first.creditsPico], [1_800n, credits('6')]);
    const again = await refund(lotId, 'u1', addDays(T0, 14));
    assert.deepEqual(again, { ...first, replayed: true });
    assert.deepEqual(await refund(lotId, 'u2', addDays(T0, 14)), { status: 'not_refundable', reason: 'fully_consumed' });
    assert.equal((await state(walletId)).balance, 0n);
  });

  test('is closed after 14 days unless the law gives more, and never covers promotional credits', async () => {
    const walletId = await newWallet();
    const { lotId } = await buy(walletId, '10');
    const late = new Date(addDays(T0, 14).getTime() + 1);
    assert.deepEqual(await refund(lotId, 'l1', late), { status: 'not_refundable', reason: 'window_closed' });
    assert.equal((await refund(lotId, 'l1', late, true)).status, 'refunded');
    const gift = await db.tx((tx) => grantPromotional(tx, walletId, credits('1')));
    assert.deepEqual(await refund(gift, 'g1', T0), { status: 'not_refundable', reason: 'promotional' });
  });

  test('leaves credits held by a running call alone', async () => {
    const walletId = await newWallet();
    const { lotId } = await buy(walletId, '10');
    await db.tx((tx) => placeHold(tx, { walletId, idempotencyKey: 'h', model: MODEL, maxUsage: { inputTokens: 4_000_000 }, ttlSeconds: 60, now: T0 }));
    const result = await refund(lotId, 'h1', T0);
    assert.equal(result.status === 'refunded' && result.creditsPico, credits('6'));
    assert.deepEqual(await state(walletId), { balance: credits('4'), held: credits('4'), frozen: null });
  });

  test('gives the credits back when the acquirer refund fails', async () => {
    const walletId = await newWallet();
    const { lotId } = await buy(walletId, '10');
    const result = await refund(lotId, 'f1', T0);
    assert.ok(result.status === 'refunded');
    assert.equal(await db.tx((tx) => failCreditRefund(tx, result.refundId, T0)), true);
    assert.equal(await db.tx((tx) => failCreditRefund(tx, result.refundId, T0)), false);
    assert.equal((await state(walletId)).balance, credits('10'));
  });

  test('never exceeds what is left of the payment', async () => {
    const walletId = await newWallet();
    const { lotId, paymentId } = await buy(walletId, '10');
    await db.tx((tx) => recordRefund(tx, { requestId: 'goodwill', paymentId, amountMinor: 2_500n, reason: 'goodwill', at: T0 }));
    const result = await refund(lotId, 'c1', T0);
    assert.equal(result.status === 'refunded' && result.amountMinor, 500n);
  });
});

test('a chargeback on a purchase revokes unused credits and freezes the wallet; a win restores both', async () => {
  const walletId = await newWallet();
  const { paymentId } = await buy(walletId, '10');
  await use(walletId, { inputTokens: 3_000_000 });
  const { chargebackId, revokedPico } = await db.tx((tx) => recordTopUpChargeback(tx, {
    paymentId, acquirer: 'test_acquirer', acquirerDisputeId: 'cb-credits', network: 'visa', reasonCode: '10.4', amountMinor: 3_000n, receivedAt: addDays(T0, 3),
  }));
  assert.equal(revokedPico, credits('7'));
  assert.deepEqual(await state(walletId), { balance: 0n, held: 0n, frozen: 'chargeback' });
  assert.deepEqual(await use(walletId, { inputTokens: 1 }), { status: 'frozen', reason: 'chargeback' });
  await db.tx((tx) => resolveTopUpChargeback(tx, { chargebackId, outcome: 'won', at: addDays(T0, 30) }));
  assert.deepEqual(await state(walletId), { balance: credits('7'), held: 0n, frozen: null });
});

test('the books balance after everything above', () => assertBooksBalance(db));
