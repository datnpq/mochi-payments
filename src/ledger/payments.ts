import type pg from 'pg';
import { one, withTx, type Tx } from '../db/pool.ts';
import { bps, convert, type Currency } from './money.ts';
import { credit, debit, findReplay, hashRequest, LedgerError, postTransaction, type AccountRef, type Line } from './post.ts';
import { addDays, TERMS } from './terms.ts';

export interface Posted { transactionId: string; replayed: boolean }

/** A debit for a positive amount and a credit for a negative one. */
export function signedDebit(account: AccountRef, amount: bigint): Line {
  return amount >= 0n ? debit(account, amount) : credit(account, -amount);
}

export interface CaptureInput {
  merchantId: string;
  acquirer: string;
  acquirerPaymentId: string;
  /** Presentment currency: what the buyer saw and paid. */
  currency: Currency;
  /** Total charged to the buyer, tax included. */
  grossMinor: bigint;
  taxMinor: bigint;
  taxTransactionRef?: string;
  /** Major units of the merchant's settlement currency per unit of `currency`. Required when they differ. */
  fxRate?: string;
  capturedAt: Date;
}

export interface CaptureResult extends Posted {
  paymentId: string;
}

/**
 * Posts a captured sale. Mochi is the seller, so the whole amount is receivable and the vendor's
 * share is a liability. The Mochi Fee applies to the total including tax; the reserve applies to
 * the sale net of tax.
 */
export async function recordCapture(tx: Tx, input: CaptureInput): Promise<CaptureResult> {
  const key = `capture:${input.acquirer}:${input.acquirerPaymentId}`;
  const requestHash = hashRequest(input);
  const replay = await findReplay(tx, key, requestHash);
  if (replay) return { transactionId: replay.id, paymentId: replay.payment_id!, replayed: true };

  if (input.grossMinor <= 0n || input.taxMinor < 0n || input.taxMinor >= input.grossMinor) {
    throw new LedgerError('capture: gross must be positive and larger than tax');
  }
  const merchant = one((await tx.query<{
    fee_bps: number; fee_fixed_minor: bigint; reserve_bps: number; reserve_days: number; settlement_currency: Currency;
  }>('SELECT fee_bps, fee_fixed_minor, reserve_bps, reserve_days, settlement_currency FROM merchants WHERE id = $1',
    [input.merchantId])).rows, 'merchant');

  const settle = merchant.settlement_currency;
  const sameCurrency = settle === input.currency;
  if (sameCurrency !== (input.fxRate === undefined)) {
    throw new LedgerError('capture: fxRate is required if and only if presentment and settlement currencies differ');
  }
  const net = input.grossMinor - input.taxMinor;
  const toSettle = (amount: bigint) =>
    input.fxRate === undefined ? amount : convert(amount, input.currency, settle, input.fxRate);
  const grossSettle = toSettle(input.grossMinor);
  const netSettle = toSettle(net);
  const fee = bps(grossSettle, merchant.fee_bps) + merchant.fee_fixed_minor;

  // On very small sales the fee can exceed the vendor's share: no reserve, and the excess is owed from available.
  const afterFee = netSettle - fee;
  const wantedReserve = bps(netSettle, merchant.reserve_bps);
  const reserve = afterFee <= 0n ? 0n : wantedReserve < afterFee ? wantedReserve : afterFee;
  const pending = afterFee > 0n ? afterFee - reserve : 0n;
  const owed = afterFee < 0n ? -afterFee : 0n;

  const paymentId = one((await tx.query<{ id: string }>(
    `INSERT INTO payments (merchant_id, acquirer, acquirer_payment_id, currency, gross_minor, tax_minor, tax_transaction_ref,
        settlement_currency, fx_rate, gross_settle_minor, net_settle_minor, fee_minor, reserve_minor, pending_minor,
        pending_remaining_minor, captured_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::bigint,$14::bigint,$15) RETURNING id`,
    [input.merchantId, input.acquirer, input.acquirerPaymentId, input.currency, input.grossMinor, input.taxMinor,
      input.taxTransactionRef ?? null, settle, input.fxRate ?? null, grossSettle, netSettle, fee, reserve, pending,
      input.capturedAt])).rows, 'payment').id;

  if (reserve > 0n) {
    await tx.query(
      `INSERT INTO reserve_holds (payment_id, merchant_id, currency, amount_minor, remaining_minor, reserve_bps, reserve_days)
       VALUES ($1, $2, $3, $4::bigint, $4::bigint, $5, $6)`,
      [paymentId, input.merchantId, settle, reserve, merchant.reserve_bps, merchant.reserve_days]);
  }

  const vendor = { merchantId: input.merchantId, currency: settle };
  const transactionId = await postTransaction(tx, {
    type: 'capture', idempotencyKey: key, requestHash, merchantId: input.merchantId, paymentId,
    externalRef: input.acquirerPaymentId, effectiveAt: input.capturedAt,
    lines: [
      debit({ type: 'acquirer_receivable', currency: input.currency }, input.grossMinor),
      credit({ type: 'tax_payable', currency: input.currency }, input.taxMinor),
      ...(sameCurrency ? [] : [
        credit({ type: 'fx_clearing', currency: input.currency }, net),
        debit({ type: 'fx_clearing', currency: settle }, netSettle),
      ]),
      debit({ type: 'available', ...vendor }, owed),
      credit({ type: 'platform_revenue', currency: settle }, fee),
      credit({ type: 'rolling_reserve', ...vendor }, reserve),
      credit({ type: 'pending', ...vendor }, pending),
    ],
  });
  return { transactionId, paymentId, replayed: false };
}

/** Acquirer, interchange and scheme fees as itemised in the acquirer's report. A negative amount is a rebate. */
export async function recordAcquirerCost(tx: Tx, input: {
  acquirer: string; reportLineRef: string; currency: Currency; costMinor: bigint; at: Date; paymentId?: string;
}): Promise<Posted> {
  const key = `acquirer_cost:${input.acquirer}:${input.reportLineRef}`;
  const requestHash = hashRequest(input);
  const replay = await findReplay(tx, key, requestHash);
  if (replay) return { transactionId: replay.id, replayed: true };
  const transactionId = await postTransaction(tx, {
    type: 'acquirer_cost', idempotencyKey: key, requestHash, effectiveAt: input.at, externalRef: input.reportLineRef,
    ...(input.paymentId === undefined ? {} : { paymentId: input.paymentId }),
    lines: [
      signedDebit({ type: 'processing_cost', currency: input.currency }, input.costMinor),
      signedDebit({ type: 'acquirer_receivable', currency: input.currency }, -input.costMinor),
    ],
  });
  return { transactionId, replayed: false };
}

export interface SettlementInput {
  acquirer: string;
  batchRef: string;
  /** Receivable cleared by this batch. Negative when refunds and chargebacks exceed sales. */
  currency: Currency;
  receivableMinor: bigint;
  /** What reached the bank account. Differs from the receivable only when the acquirer converted it. */
  cashCurrency: Currency;
  cashMinor: bigint;
  /** Payments included in the batch; starts their 7-day pending period and their reserve period. */
  paymentIds: string[];
  settledAt: Date;
}

export async function recordSettlement(tx: Tx, input: SettlementInput): Promise<Posted> {
  const key = `settlement:${input.acquirer}:${input.batchRef}`;
  const requestHash = hashRequest(input);
  const replay = await findReplay(tx, key, requestHash);
  if (replay) return { transactionId: replay.id, replayed: true };

  const converted = input.cashCurrency !== input.currency;
  if (!converted && input.cashMinor !== input.receivableMinor) {
    throw new LedgerError('settlement: cash differs from the receivable; post acquirer costs first');
  }
  const { rowCount } = await tx.query(
    `UPDATE payments SET settled_at = $2, available_at = $3
      WHERE id IN (SELECT id FROM payments WHERE id = ANY($1::uuid[]) AND acquirer = $4 AND settled_at IS NULL
                    ORDER BY id FOR NO KEY UPDATE)`,
    [input.paymentIds, input.settledAt, addDays(input.settledAt, TERMS.pendingDays), input.acquirer]);
  if (rowCount !== new Set(input.paymentIds).size) {
    throw new LedgerError('settlement: a payment in the batch is unknown or already settled');
  }
  await tx.query(
    `UPDATE reserve_holds SET release_at = $2::timestamptz + make_interval(days => reserve_days) WHERE payment_id = ANY($1::uuid[])`,
    [input.paymentIds, input.settledAt]);
  const transactionId = await postTransaction(tx, {
    type: 'acquirer_settlement', idempotencyKey: key, requestHash, externalRef: input.batchRef, effectiveAt: input.settledAt,
    lines: [
      signedDebit({ type: 'acquirer_receivable', currency: input.currency }, -input.receivableMinor),
      ...(converted ? [
        signedDebit({ type: 'fx_clearing', currency: input.currency }, input.receivableMinor),
        signedDebit({ type: 'fx_clearing', currency: input.cashCurrency }, -input.cashMinor),
      ] : []),
      signedDebit({ type: 'cash_operating', currency: input.cashCurrency }, input.cashMinor),
    ],
  });
  return { transactionId, replayed: false };
}

/** Moves a payment's remaining pending balance to available. Returns null when it is not due or already done. */
export async function releasePending(tx: Tx, paymentId: string, now: Date): Promise<Posted | null> {
  const payment = one((await tx.query<{
    merchant_id: string; settlement_currency: Currency; pending_remaining_minor: bigint;
    available_at: Date | null; released_at: Date | null; balances_held_until: Date | null;
  }>(`SELECT p.merchant_id, p.settlement_currency, p.pending_remaining_minor, p.available_at, p.released_at, m.balances_held_until
        FROM payments p JOIN merchants m ON m.id = p.merchant_id WHERE p.id = $1 FOR NO KEY UPDATE OF p`, [paymentId])).rows, 'payment');
  if (payment.released_at || !payment.available_at || payment.available_at > now) return null;
  if (payment.balances_held_until && payment.balances_held_until > now) return null;

  await tx.query('UPDATE payments SET released_at = $2, pending_remaining_minor = 0 WHERE id = $1', [paymentId, now]);
  const amount = payment.pending_remaining_minor;
  if (amount === 0n) return null;
  const vendor = { merchantId: payment.merchant_id, currency: payment.settlement_currency };
  const transactionId = await postTransaction(tx, {
    type: 'pending_release', idempotencyKey: `pending_release:${paymentId}`, requestHash: hashRequest({ paymentId }),
    merchantId: payment.merchant_id, paymentId, effectiveAt: now,
    lines: [debit({ type: 'pending', ...vendor }, amount), credit({ type: 'available', ...vendor }, amount)],
  });
  return { transactionId, replayed: false };
}

/** Releases what is left of a rolling reserve hold. Returns null when it is not due or already closed. */
export async function releaseReserve(tx: Tx, paymentId: string, now: Date): Promise<Posted | null> {
  // The payment row is always locked before its hold; refunds and chargebacks use the same order.
  await tx.query('SELECT 1 FROM payments WHERE id = $1 FOR NO KEY UPDATE', [paymentId]);
  const { rows } = await tx.query<{ id: string; merchant_id: string; currency: Currency; remaining_minor: bigint }>(
    `SELECT h.id, h.merchant_id, h.currency, h.remaining_minor
       FROM reserve_holds h JOIN merchants m ON m.id = h.merchant_id
      WHERE h.payment_id = $1 AND h.status = 'held' AND h.release_at <= $2
        AND (m.balances_held_until IS NULL OR m.balances_held_until <= $2) FOR NO KEY UPDATE OF h`, [paymentId, now]);
  const hold = rows[0];
  if (!hold) return null;
  await tx.query("UPDATE reserve_holds SET status = 'released', remaining_minor = 0, released_at = $2 WHERE id = $1", [hold.id, now]);
  const vendor = { merchantId: hold.merchant_id, currency: hold.currency };
  const transactionId = await postTransaction(tx, {
    type: 'reserve_release', idempotencyKey: `reserve_release:${hold.id}`, requestHash: hashRequest({ hold: hold.id }),
    merchantId: hold.merchant_id, paymentId, effectiveAt: now,
    lines: [
      debit({ type: 'rolling_reserve', ...vendor }, hold.remaining_minor),
      credit({ type: 'available', ...vendor }, hold.remaining_minor),
    ],
  });
  return { transactionId, replayed: false };
}

/** Scheduled job. One transaction per payment, so a failure affects only that payment. Safe to run in parallel. */
export async function releaseDueBalances(pool: pg.Pool, now: Date, limit = 500): Promise<{ pending: number; reserves: number }> {
  const due = async (sql: string) => (await pool.query<{ id: string }>(sql, [now, limit])).rows;
  let pending = 0;
  let reserves = 0;
  for (const { id } of await due(`SELECT p.id FROM payments p JOIN merchants m ON m.id = p.merchant_id
      WHERE p.released_at IS NULL AND p.available_at <= $1 AND (m.balances_held_until IS NULL OR m.balances_held_until <= $1)
      ORDER BY p.available_at LIMIT $2`)) {
    if (await withTx(pool, (tx) => releasePending(tx, id, now))) pending++;
  }
  for (const { id } of await due(`SELECT h.payment_id AS id FROM reserve_holds h JOIN merchants m ON m.id = h.merchant_id
      WHERE h.status = 'held' AND h.release_at <= $1 AND (m.balances_held_until IS NULL OR m.balances_held_until <= $1)
      ORDER BY h.release_at LIMIT $2`)) {
    if (await withTx(pool, (tx) => releaseReserve(tx, id, now))) reserves++;
  }
  return { pending, reserves };
}
