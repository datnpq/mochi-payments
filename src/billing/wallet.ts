import type pg from 'pg';
import { one, withTx, type Tx } from '../db/pool.ts';
import { mulDiv } from '../ledger/money.ts';
import { recordCapture, type CaptureInput } from '../ledger/payments.ts';
import { hashRequest, IdempotencyConflictError, LedgerError } from '../ledger/post.ts';
import { recordChargeback, recordRefund, resolveChargeback, resolveRefund, type ChargebackResult } from '../ledger/reversals.ts';
import { addDays } from '../ledger/terms.ts';
import { normalizeUsage, usageCost, type ModelPrice, type Usage } from './credits.ts';
import { requestRechargeIfLow } from './recharge.ts';

export const CREDIT_REFUND_DAYS = 14;

/**
 * Locking rule: every function that changes a wallet, its lots or its holds locks the wallet row
 * first. The lock is taken in its own statement on purpose. Folding everything into one CTE would
 * read lots with the snapshot taken before the wait and could spend the same lot twice.
 */
export interface LockedWallet {
  id: string;
  merchantId: string;
  balance: bigint;
  held: bigint;
  available: bigint;
  frozenReason: string | null;
}

export async function lockWallet(tx: Tx, walletId: string): Promise<LockedWallet> {
  const row = one((await tx.query<{ merchant_id: string; balance_pico: string; held_pico: string; frozen_reason: string | null }>(
    'SELECT merchant_id, balance_pico, held_pico, frozen_reason FROM ai_credit_wallets WHERE id = $1 FOR NO KEY UPDATE',
    [walletId])).rows, 'wallet');
  const balance = BigInt(row.balance_pico);
  const held = BigInt(row.held_pico);
  return { id: walletId, merchantId: row.merchant_id, balance, held, available: balance - held, frozenReason: row.frozen_reason };
}

/** One wallet per vendor, customer and credit type. There is no transfer between wallets. */
export async function getOrCreateWallet(tx: Tx, merchantId: string, customerId: string, creditType = 'default'): Promise<string> {
  await tx.query('INSERT INTO ai_credit_wallets (merchant_id, customer_id, credit_type) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
    [merchantId, customerId, creditType]);
  return one((await tx.query<{ id: string }>(
    'SELECT id FROM ai_credit_wallets WHERE merchant_id = $1 AND customer_id = $2 AND credit_type = $3',
    [merchantId, customerId, creditType])).rows, 'wallet').id;
}

/** Adds a price version. Published prices are never edited; calls use the version in force when they start. */
export async function setModelPrice(tx: Tx, merchantId: string, model: string, price: ModelPrice, effectiveFrom: Date): Promise<void> {
  await tx.query(
    `INSERT INTO ai_model_prices (merchant_id, model, effective_from, input_pico, cached_input_pico, cache_write_pico, output_pico, request_pico)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [merchantId, model, effectiveFrom, price.inputPico, price.cachedInputPico, price.cacheWritePico, price.outputPico, price.requestPico]);
}

interface PriceRow { id: string; input_pico: string; cached_input_pico: string; cache_write_pico: string; output_pico: string; request_pico: string }
const PRICE_COLUMNS = 'id, input_pico, cached_input_pico, cache_write_pico, output_pico, request_pico';
const toPrice = (row: PriceRow): ModelPrice => ({
  inputPico: BigInt(row.input_pico), cachedInputPico: BigInt(row.cached_input_pico), cacheWritePico: BigInt(row.cache_write_pico),
  outputPico: BigInt(row.output_pico), requestPico: BigInt(row.request_pico),
});

async function currentPrice(tx: Tx, merchantId: string, model: string, at: Date): Promise<{ id: string; price: ModelPrice }> {
  const row = one((await tx.query<PriceRow>(
    `SELECT ${PRICE_COLUMNS} FROM ai_model_prices
      WHERE merchant_id = $1 AND model = $2 AND effective_from <= $3 ORDER BY effective_from DESC LIMIT 1`,
    [merchantId, model, at])).rows, `price for model ${model}`);
  return { id: row.id, price: toPrice(row) };
}

// --- Credits in -----------------------------------------------------------------------------

export interface TopUpResult { paymentId: string; lotId: bigint; replayed: boolean }

/**
 * Records the sale of a credit pack and grants its credits in one database transaction: Mochi
 * sells the pack as reseller, so this is an ordinary capture with tax, fee and reserve.
 */
export async function topUp(tx: Tx, input: {
  walletId: string; creditsPico: bigint; source?: 'purchase' | 'auto_recharge'; capture: CaptureInput;
}): Promise<TopUpResult> {
  const wallet = await lockWallet(tx, input.walletId);
  if (wallet.merchantId !== input.capture.merchantId) throw new LedgerError('top-up: credits belong to another vendor');
  const capture = await recordCapture(tx, input.capture);
  if (capture.replayed) {
    const lot = one((await tx.query<{ id: bigint; wallet_id: string; granted_pico: string }>(
      'SELECT id, wallet_id, granted_pico FROM ai_credit_lots WHERE payment_id = $1', [capture.paymentId])).rows, 'credit lot');
    if (lot.wallet_id !== input.walletId || BigInt(lot.granted_pico) !== input.creditsPico) {
      throw new IdempotencyConflictError(input.capture.acquirerPaymentId);
    }
    return { paymentId: capture.paymentId, lotId: lot.id, replayed: true };
  }
  const lotId = await addLot(tx, input.walletId, input.source ?? 'purchase', input.creditsPico, capture.paymentId,
    addDays(input.capture.capturedAt, CREDIT_REFUND_DAYS));
  return { paymentId: capture.paymentId, lotId, replayed: false };
}

/** Free credits. They have no payment and can never be refunded. */
export async function grantPromotional(tx: Tx, walletId: string, creditsPico: bigint): Promise<bigint> {
  await lockWallet(tx, walletId);
  return addLot(tx, walletId, 'promotional', creditsPico, null, null);
}

async function addLot(tx: Tx, walletId: string, source: string, amount: bigint, paymentId: string | null, refundableUntil: Date | null): Promise<bigint> {
  const lot = one((await tx.query<{ id: bigint }>(
    `INSERT INTO ai_credit_lots (wallet_id, source, payment_id, granted_pico, remaining_pico, refundable_until)
     VALUES ($1, $2, $3, $4::numeric, $4::numeric, $5) RETURNING id`, [walletId, source, paymentId, amount, refundableUntil])).rows, 'credit lot');
  await tx.query('UPDATE ai_credit_wallets SET balance_pico = balance_pico + $2 WHERE id = $1', [walletId, amount]);
  return lot.id;
}

// --- Credits out ----------------------------------------------------------------------------

export type UsageResult =
  | { status: 'charged'; eventId: string; costPico: bigint; chargedPico: bigint; shortfallPico: bigint; replayed: boolean }
  | { status: 'insufficient'; costPico: bigint; availablePico: bigint }
  | { status: 'frozen'; reason: string };

/** Promotional lots first, then the oldest purchase, as the Buyer Terms promise. The caller holds the wallet lock and has checked that the balance covers `amount`. */
async function drawLots(tx: Tx, walletId: string, eventId: string, amount: bigint): Promise<void> {
  if (amount === 0n) return;
  await tx.query(
    `WITH open AS (
       SELECT id, remaining_pico,
              coalesce(sum(remaining_pico) OVER (ORDER BY (source <> 'promotional'), id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before
         FROM ai_credit_lots WHERE wallet_id = $1 AND remaining_pico > 0),
     take AS (
       SELECT id, least(remaining_pico, $3::numeric - before) AS amount FROM open WHERE before < $3::numeric),
     drawn AS (
       UPDATE ai_credit_lots l SET remaining_pico = l.remaining_pico - t.amount, consumed_pico = l.consumed_pico + t.amount
         FROM take t WHERE l.id = t.id)
     INSERT INTO ai_credit_lot_draws (usage_event_id, lot_id, amount_pico) SELECT $2, id, amount FROM take`,
    [walletId, eventId, amount]);
}

async function insertUsage(tx: Tx, e: {
  walletId: string; key: string; requestHash: string; holdId: string | null; model: string; priceId: string;
  usage: Usage; cost: bigint; charged: bigint;
}): Promise<string> {
  const u = normalizeUsage(e.usage);
  return one((await tx.query<{ id: string }>(
    `INSERT INTO ai_usage_events (wallet_id, idempotency_key, request_hash, hold_id, model, price_id, input_tokens,
        cached_input_tokens, cache_write_tokens, output_tokens, cost_pico, charged_pico, shortfall_pico)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
    [e.walletId, e.key, e.requestHash, e.holdId, e.model, e.priceId, u.inputTokens, u.cachedInputTokens, u.cacheWriteTokens,
      u.outputTokens, e.cost, e.charged, e.cost - e.charged])).rows, 'usage event').id;
}

async function findUsage(tx: Tx, walletId: string, key: string, requestHash: string): Promise<UsageResult | null> {
  const row = (await tx.query<{ id: string; request_hash: string; cost_pico: string; charged_pico: string; shortfall_pico: string }>(
    'SELECT id, request_hash, cost_pico, charged_pico, shortfall_pico FROM ai_usage_events WHERE wallet_id = $1 AND idempotency_key = $2',
    [walletId, key])).rows[0];
  if (!row) return null;
  if (row.request_hash !== requestHash) throw new IdempotencyConflictError(key);
  return {
    status: 'charged', eventId: row.id, costPico: BigInt(row.cost_pico), chargedPico: BigInt(row.charged_pico),
    shortfallPico: BigInt(row.shortfall_pico), replayed: true,
  };
}

/**
 * Charges a finished call. All or nothing: if the wallet cannot cover it, nothing is deducted.
 * "insufficient" is a result and not an exception, so that the auto-recharge request commits.
 */
export async function chargeUsage(tx: Tx, input: {
  walletId: string; idempotencyKey: string; model: string; usage: Usage; now: Date;
}): Promise<UsageResult> {
  const requestHash = hashRequest({ model: input.model, usage: normalizeUsage(input.usage) });
  const wallet = await lockWallet(tx, input.walletId);
  const replay = await findUsage(tx, wallet.id, input.idempotencyKey, requestHash);
  if (replay) return replay;
  if (wallet.frozenReason !== null) return { status: 'frozen', reason: wallet.frozenReason };

  const { id: priceId, price } = await currentPrice(tx, wallet.merchantId, input.model, input.now);
  const cost = usageCost(input.usage, price);
  if (cost > wallet.available) {
    await requestRechargeIfLow(tx, wallet.id, wallet.available, input.now, cost);
    return { status: 'insufficient', costPico: cost, availablePico: wallet.available };
  }
  const eventId = await insertUsage(tx, {
    walletId: wallet.id, key: input.idempotencyKey, requestHash, holdId: null, model: input.model, priceId,
    usage: input.usage, cost, charged: cost,
  });
  await drawLots(tx, wallet.id, eventId, cost);
  await tx.query('UPDATE ai_credit_wallets SET balance_pico = balance_pico - $2 WHERE id = $1', [wallet.id, cost]);
  await requestRechargeIfLow(tx, wallet.id, wallet.available - cost, input.now);
  return { status: 'charged', eventId, costPico: cost, chargedPico: cost, shortfallPico: 0n, replayed: false };
}

export type HoldResult =
  | { status: 'held'; holdId: string; amountPico: bigint; replayed: boolean }
  | { status: 'insufficient'; costPico: bigint; availablePico: bigint }
  | { status: 'frozen'; reason: string };

/**
 * Reserves the worst-case cost before a streamed call: full input plus the maximum output tokens.
 * Send the same maximum to the model API, otherwise the final cost can exceed the hold.
 */
export async function placeHold(tx: Tx, input: {
  walletId: string; idempotencyKey: string; model: string; maxUsage: Usage; ttlSeconds: number; now: Date;
}): Promise<HoldResult> {
  const requestHash = hashRequest({ model: input.model, usage: normalizeUsage(input.maxUsage) });
  const wallet = await lockWallet(tx, input.walletId);
  const existing = (await tx.query<{ id: string; request_hash: string; amount_pico: string }>(
    'SELECT id, request_hash, amount_pico FROM ai_credit_holds WHERE wallet_id = $1 AND idempotency_key = $2',
    [wallet.id, input.idempotencyKey])).rows[0];
  if (existing) {
    if (existing.request_hash !== requestHash) throw new IdempotencyConflictError(input.idempotencyKey);
    return { status: 'held', holdId: existing.id, amountPico: BigInt(existing.amount_pico), replayed: true };
  }
  if (wallet.frozenReason !== null) return { status: 'frozen', reason: wallet.frozenReason };

  const { id: priceId, price } = await currentPrice(tx, wallet.merchantId, input.model, input.now);
  const amount = usageCost(input.maxUsage, price);
  if (amount > wallet.available) {
    await requestRechargeIfLow(tx, wallet.id, wallet.available, input.now, amount);
    return { status: 'insufficient', costPico: amount, availablePico: wallet.available };
  }
  const holdId = one((await tx.query<{ id: string }>(
    `INSERT INTO ai_credit_holds (wallet_id, idempotency_key, request_hash, model, price_id, amount_pico, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [wallet.id, input.idempotencyKey, requestHash, input.model, priceId, amount,
      new Date(input.now.getTime() + input.ttlSeconds * 1000)])).rows, 'hold').id;
  await tx.query('UPDATE ai_credit_wallets SET held_pico = held_pico + $2 WHERE id = $1', [wallet.id, amount]);
  return { status: 'held', holdId, amountPico: amount, replayed: false };
}

async function lockHold(tx: Tx, holdId: string) {
  const { wallet_id } = one((await tx.query<{ wallet_id: string }>('SELECT wallet_id FROM ai_credit_holds WHERE id = $1', [holdId])).rows, 'hold');
  const wallet = await lockWallet(tx, wallet_id);
  const hold = one((await tx.query<{ status: string; model: string; price_id: string; amount_pico: string }>(
    'SELECT status, model, price_id, amount_pico FROM ai_credit_holds WHERE id = $1', [holdId])).rows, 'hold');
  return { wallet, hold: { ...hold, amount: BigInt(hold.amount_pico) } };
}

/**
 * Charges the actual usage of a streamed call and frees the rest of the hold. The model cost has
 * already been incurred, so this never refuses: it also works after the hold expired, and any part
 * the wallet cannot cover is recorded as a shortfall instead of a negative balance.
 */
export async function settleHold(tx: Tx, input: { holdId: string; usage: Usage; now: Date }): Promise<UsageResult & { status: 'charged' }> {
  const { wallet, hold } = await lockHold(tx, input.holdId);
  const key = `hold:${input.holdId}`;
  const requestHash = hashRequest({ usage: normalizeUsage(input.usage) });
  const replay = await findUsage(tx, wallet.id, key, requestHash);
  if (replay?.status === 'charged') return replay;

  const price = toPrice(one((await tx.query<PriceRow>(`SELECT ${PRICE_COLUMNS} FROM ai_model_prices WHERE id = $1`, [hold.price_id])).rows, 'price'));
  const freed = hold.status === 'active' ? hold.amount : 0n;
  const spendable = wallet.available + freed;
  const cost = usageCost(input.usage, price);
  const charged = cost < spendable ? cost : spendable;

  const eventId = await insertUsage(tx, {
    walletId: wallet.id, key, requestHash, holdId: input.holdId, model: hold.model, priceId: hold.price_id, usage: input.usage, cost, charged,
  });
  await drawLots(tx, wallet.id, eventId, charged);
  await tx.query('UPDATE ai_credit_wallets SET balance_pico = balance_pico - $2, held_pico = held_pico - $3 WHERE id = $1', [wallet.id, charged, freed]);
  await tx.query("UPDATE ai_credit_holds SET status = 'settled', closed_at = $2 WHERE id = $1", [input.holdId, input.now]);
  await requestRechargeIfLow(tx, wallet.id, spendable - charged, input.now);
  return { status: 'charged', eventId, costPico: cost, chargedPico: charged, shortfallPico: cost - charged, replayed: false };
}

/** Frees a hold without charging: the call failed before it used any tokens, or the hold expired. */
export async function releaseHold(tx: Tx, holdId: string, now: Date, status: 'released' | 'expired' = 'released'): Promise<boolean> {
  const { wallet, hold } = await lockHold(tx, holdId);
  if (hold.status !== 'active') return false;
  await tx.query('UPDATE ai_credit_wallets SET held_pico = held_pico - $2 WHERE id = $1', [wallet.id, hold.amount]);
  await tx.query('UPDATE ai_credit_holds SET status = $2::credit_hold_status, closed_at = $3 WHERE id = $1', [holdId, status, now]);
  return true;
}

/** Scheduled job for holds whose caller crashed. */
export async function expireHolds(pool: pg.Pool, now: Date, limit = 500): Promise<number> {
  const { rows } = await pool.query<{ id: string }>(
    "SELECT id FROM ai_credit_holds WHERE status = 'active' AND expires_at <= $1 ORDER BY expires_at LIMIT $2", [now, limit]);
  let expired = 0;
  for (const { id } of rows) if (await withTx(pool, (tx) => releaseHold(tx, id, now, 'expired'))) expired++;
  return expired;
}

// --- Refunds and chargebacks ----------------------------------------------------------------

interface LotRow { id: bigint; wallet_id: string; payment_id: string | null; granted: bigint; remaining: bigint; refunded: bigint; refundable_until: Date | null }

async function lockLot(tx: Tx, column: 'id' | 'payment_id', value: bigint | string): Promise<{ wallet: LockedWallet; lot: LotRow } | null> {
  const found = (await tx.query<{ wallet_id: string }>(`SELECT wallet_id FROM ai_credit_lots WHERE ${column} = $1`, [value])).rows[0];
  if (!found) return null;
  const wallet = await lockWallet(tx, found.wallet_id);
  const row = one((await tx.query<Omit<LotRow, 'granted' | 'remaining' | 'refunded'> & { granted_pico: string; remaining_pico: string; refunded_pico: string }>(
    `SELECT id, wallet_id, payment_id, granted_pico, remaining_pico, refunded_pico, refundable_until FROM ai_credit_lots WHERE ${column} = $1`,
    [value])).rows, 'credit lot');
  return { wallet, lot: { ...row, granted: BigInt(row.granted_pico), remaining: BigInt(row.remaining_pico), refunded: BigInt(row.refunded_pico) } };
}

export type CreditRefundResult =
  | { status: 'refunded'; refundId: string; amountMinor: bigint; creditsPico: bigint; replayed: boolean }
  | { status: 'not_refundable'; reason: 'promotional' | 'window_closed' | 'fully_consumed' };

/**
 * Refunds the unconsumed part of one purchase in proportion to its price. `legalEntitlement`
 * skips the 14-day window when mandatory consumer law gives the buyer more; consumed credits are
 * then handled as an ordinary refund by support.
 */
export async function refundUnconsumed(tx: Tx, input: {
  lotId: bigint; requestId: string; reason: string; now: Date; legalEntitlement?: boolean;
}): Promise<CreditRefundResult> {
  const locked = await lockLot(tx, 'id', input.lotId);
  if (!locked) throw new Error('credit lot not found');
  const { wallet, lot } = locked;

  // The amount depends on the current balance, so a replay is answered from the stored refund.
  const previous = (await tx.query<{ id: string; gross_minor: bigint; payment_id: string; credits: string }>(
    `SELECT r.id, r.gross_minor, r.payment_id, t.metadata->>'creditsPico' AS credits
       FROM transactions t JOIN refunds r ON r.id = t.refund_id
      WHERE t.idempotency_key = $1`, [`refund:${input.requestId}`])).rows[0];
  if (previous) {
    if (previous.payment_id !== lot.payment_id) throw new IdempotencyConflictError(input.requestId);
    return { status: 'refunded', refundId: previous.id, amountMinor: previous.gross_minor, creditsPico: BigInt(previous.credits), replayed: true };
  }
  if (lot.payment_id === null || lot.refundable_until === null) return { status: 'not_refundable', reason: 'promotional' };
  if (input.now > lot.refundable_until && !input.legalEntitlement) return { status: 'not_refundable', reason: 'window_closed' };

  const refundable = lot.remaining < wallet.available ? lot.remaining : wallet.available; // credits in a running call stay held
  const payment = one((await tx.query<{ gross_minor: bigint; reversed_gross_minor: bigint }>(
    'SELECT gross_minor, reversed_gross_minor FROM payments WHERE id = $1 FOR NO KEY UPDATE', [lot.payment_id])).rows, 'payment');
  const share = mulDiv(payment.gross_minor, lot.refunded + refundable, lot.granted) - mulDiv(payment.gross_minor, lot.refunded, lot.granted);
  const left = payment.gross_minor - payment.reversed_gross_minor;
  const amount = share < left ? share : left;
  if (amount <= 0n) return { status: 'not_refundable', reason: 'fully_consumed' };

  await tx.query('UPDATE ai_credit_lots SET remaining_pico = remaining_pico - $2, refunded_pico = refunded_pico + $2 WHERE id = $1', [lot.id, refundable]);
  await tx.query('UPDATE ai_credit_wallets SET balance_pico = balance_pico - $2 WHERE id = $1', [wallet.id, refundable]);
  const refund = await recordRefund(tx, {
    requestId: input.requestId, paymentId: lot.payment_id, amountMinor: amount, reason: input.reason, at: input.now,
    metadata: { lotId: lot.id.toString(), creditsPico: refundable.toString() },
  });
  return { status: 'refunded', refundId: refund.refundId, amountMinor: amount, creditsPico: refundable, replayed: false };
}

/** The acquirer could not refund the buyer: the money postings are reversed and the credits come back. */
export async function failCreditRefund(tx: Tx, refundId: string, at: Date): Promise<boolean> {
  const info = one((await tx.query<{ payment_id: string; credits: string }>(
    "SELECT payment_id, metadata->>'creditsPico' AS credits FROM transactions WHERE refund_id = $1 AND type = 'refund'", [refundId])).rows, 'refund');
  const locked = await lockLot(tx, 'payment_id', info.payment_id);
  if (!locked) throw new Error('payment is not a credit purchase');
  if (!await resolveRefund(tx, { refundId, outcome: 'failed', at })) return false;
  const restored = BigInt(info.credits);
  await tx.query('UPDATE ai_credit_lots SET remaining_pico = remaining_pico + $2, refunded_pico = refunded_pico - $2 WHERE id = $1', [locked.lot.id, restored]);
  await tx.query('UPDATE ai_credit_wallets SET balance_pico = balance_pico + $2 WHERE id = $1', [locked.wallet.id, restored]);
  return true;
}

/** A chargeback on a credit purchase: the unused credits are revoked and the wallet is frozen for review. */
export async function recordTopUpChargeback(tx: Tx, input: Parameters<typeof recordChargeback>[1]): Promise<ChargebackResult & { revokedPico: bigint }> {
  const locked = await lockLot(tx, 'payment_id', input.paymentId);
  if (!locked) throw new Error('payment is not a credit purchase');
  const result = await recordChargeback(tx, input);
  if (result.replayed) return { ...result, revokedPico: 0n };
  const { wallet, lot } = locked;
  const revoked = lot.remaining < wallet.available ? lot.remaining : wallet.available;
  await tx.query('UPDATE ai_credit_lots SET remaining_pico = remaining_pico - $2, revoked_pico = revoked_pico + $2 WHERE id = $1', [lot.id, revoked]);
  await tx.query("UPDATE ai_credit_wallets SET balance_pico = balance_pico - $2, frozen_reason = 'chargeback' WHERE id = $1", [wallet.id, revoked]);
  return { ...result, revokedPico: revoked };
}

/** A win gives the revoked credits back and unfreezes the wallet. After a loss the wallet stays frozen for a manual decision. */
export async function resolveTopUpChargeback(tx: Tx, input: Parameters<typeof resolveChargeback>[1]): Promise<void> {
  const { payment_id } = one((await tx.query<{ payment_id: string }>('SELECT payment_id FROM chargebacks WHERE id = $1', [input.chargebackId])).rows, 'chargeback');
  const locked = await lockLot(tx, 'payment_id', payment_id);
  if (!locked) throw new Error('payment is not a credit purchase');
  if (!await resolveChargeback(tx, input)) return;
  const { revoked } = one((await tx.query<{ revoked: string }>('SELECT revoked_pico AS revoked FROM ai_credit_lots WHERE id = $1', [locked.lot.id])).rows, 'credit lot');
  await tx.query('UPDATE ai_credit_lots SET remaining_pico = remaining_pico + revoked_pico, revoked_pico = 0 WHERE id = $1', [locked.lot.id]);
  await tx.query('UPDATE ai_credit_wallets SET balance_pico = balance_pico + $2, frozen_reason = NULL WHERE id = $1', [locked.wallet.id, revoked]);
}
