import { createHash } from 'node:crypto';
import { one, type Tx } from '../db/pool.ts';
import type { Currency } from './money.ts';

export type MerchantAccount = 'available' | 'pending' | 'rolling_reserve';
export type PlatformAccount =
  | 'tax_payable' | 'payout_in_transit' | 'acquirer_receivable' | 'cash_operating' | 'cash_payout_provider'
  | 'tax_recoverable' | 'platform_revenue' | 'fx_revenue' | 'chargeback_fee_revenue' | 'fx_gain_loss'
  | 'processing_cost' | 'dispute_loss' | 'fx_clearing';

export type AccountRef =
  | { type: MerchantAccount; merchantId: string; currency: Currency }
  | { type: PlatformAccount; currency: Currency };

export interface Line { account: AccountRef; direction: 'debit' | 'credit'; amount: bigint }

export const debit = (account: AccountRef, amount: bigint): Line => ({ account, direction: 'debit', amount });
export const credit = (account: AccountRef, amount: bigint): Line => ({ account, direction: 'credit', amount });

export type TransactionType =
  | 'capture' | 'acquirer_cost' | 'acquirer_settlement' | 'pending_release' | 'reserve_release'
  | 'refund' | 'refund_failed' | 'chargeback' | 'chargeback_won' | 'chargeback_tax_resolved'
  | 'payout' | 'payout_paid' | 'payout_failed' | 'payout_returned'
  | 'treasury_transfer' | 'tax_remittance' | 'fx_result' | 'adjustment';

export interface TransactionInput {
  type: TransactionType;
  idempotencyKey: string;
  requestHash: string;
  effectiveAt: Date;
  lines: Line[];
  merchantId?: string;
  paymentId?: string;
  refundId?: string;
  chargebackId?: string;
  payoutId?: string;
  externalRef?: string;
  description?: string;
  metadata?: Record<string, unknown>;
}

export class IdempotencyConflictError extends Error {
  override name = 'IdempotencyConflictError';
  constructor(key: string) {
    super(`Idempotency key ${key} was already used with different data`);
  }
}

export class LedgerError extends Error {
  override name = 'LedgerError';
}

/** SHA-256 of a value with sorted keys, so equal requests hash equally. */
export function hashRequest(value: unknown): string {
  const canonical = (v: unknown): unknown => {
    if (typeof v === 'bigint') return `${v}n`;
    if (v instanceof Date) return v.toISOString();
    if (Array.isArray(v)) return v.map(canonical);
    if (v !== null && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, canonical(x)]));
    }
    return v;
  };
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}

export interface StoredTransaction {
  id: string;
  type: TransactionType;
  payment_id: string | null;
  refund_id: string | null;
  chargeback_id: string | null;
  payout_id: string | null;
}

/**
 * Serialises callers that use the same key and returns the committed transaction on a replay.
 * Every recipe calls this first, before reading any balance.
 */
export async function findReplay(tx: Tx, key: string, requestHash: string): Promise<StoredTransaction | null> {
  await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [key]);
  const { rows } = await tx.query<StoredTransaction & { request_hash: string }>(
    `SELECT id, type, payment_id, refund_id, chargeback_id, payout_id, request_hash
       FROM transactions WHERE idempotency_key = $1`, [key]);
  const found = rows[0];
  if (!found) return null;
  if (found.request_hash !== requestHash) throw new IdempotencyConflictError(key);
  return found;
}

async function resolveAccounts(tx: Tx, refs: AccountRef[]): Promise<Map<string, string>> {
  const unique = new Map(refs.map((ref) => [accountKey(ref), ref]));
  const list = [...unique.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, ref]) => ref);
  const params = [
    list.map((ref) => ref.type),
    list.map((ref) => ('merchantId' in ref ? ref.merchantId : null)),
    list.map((ref) => ref.currency),
  ];
  const find = async () => (await tx.query<{ id: string; type: string; merchant_id: string | null; currency: string }>(
    `SELECT a.id, a.type, a.merchant_id, a.currency
       FROM unnest($1::text[], $2::uuid[], $3::text[]) AS r (type, merchant_id, currency)
       JOIN accounts a ON a.type = r.type AND a.currency = r.currency
                      AND a.merchant_id IS NOT DISTINCT FROM r.merchant_id`, params)).rows;
  let rows = await find();
  if (rows.length < list.length) {
    await tx.query(
      `INSERT INTO accounts (type, merchant_id, currency, normal_side, allow_negative)
       SELECT r.type, r.merchant_id, r.currency, 'debit', false   -- the insert trigger sets both flags
         FROM unnest($1::text[], $2::uuid[], $3::text[]) AS r (type, merchant_id, currency)
       ON CONFLICT DO NOTHING`, params);
    rows = await find();
  }
  return new Map(rows.map((r) => [`${r.type}:${r.merchant_id ?? ''}:${r.currency}`, r.id]));
}

function accountKey(ref: AccountRef): string {
  return `${ref.type}:${'merchantId' in ref ? ref.merchantId : ''}:${ref.currency}`;
}

/** Writes one balanced transaction, its lines and an outbox event. Callers run findReplay first. */
export async function postTransaction(tx: Tx, input: TransactionInput): Promise<string> {
  const lines = input.lines.filter((line) => line.amount !== 0n);
  const totals = new Map<string, bigint>();
  for (const line of lines) {
    if (line.amount < 0n) throw new LedgerError(`${input.type}: negative amount on ${line.account.type}`);
    const signed = line.direction === 'debit' ? line.amount : -line.amount;
    totals.set(line.account.currency, (totals.get(line.account.currency) ?? 0n) + signed);
  }
  for (const [currency, difference] of totals) {
    if (difference !== 0n) throw new LedgerError(`${input.type}: debits minus credits is ${difference} ${currency}`);
  }
  if (lines.length < 2) throw new LedgerError(`${input.type}: nothing to post`);

  const accounts = await resolveAccounts(tx, lines.map((line) => line.account));
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO transactions (type, idempotency_key, request_hash, merchant_id, payment_id, refund_id,
                               chargeback_id, payout_id, external_ref, description, metadata, effective_at,
                               posted_at, created_xid)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now(), pg_current_xact_id()) RETURNING id`,
    [input.type, input.idempotencyKey, input.requestHash, input.merchantId ?? null, input.paymentId ?? null,
      input.refundId ?? null, input.chargebackId ?? null, input.payoutId ?? null, input.externalRef ?? null,
      input.description ?? '', JSON.stringify(input.metadata ?? {}), input.effectiveAt]);
  const id = one(rows, 'transaction').id;

  await tx.query(
    `INSERT INTO ledger_entries (transaction_id, account_id, currency, direction, amount_minor)
     SELECT $1, l.account_id, l.currency, l.direction, l.amount
       FROM unnest($2::uuid[], $3::text[], $4::entry_direction[], $5::bigint[]) AS l (account_id, currency, direction, amount)`,
    [id, lines.map((l) => accounts.get(accountKey(l.account))), lines.map((l) => l.account.currency),
      lines.map((l) => l.direction), lines.map((l) => l.amount.toString())]);

  await emit(tx, `ledger.${input.type}`, input.merchantId ?? null, {
    transactionId: id, paymentId: input.paymentId, refundId: input.refundId,
    chargebackId: input.chargebackId, payoutId: input.payoutId,
  });
  return id;
}

/** Transactional outbox: the event exists if and only if the surrounding transaction commits. */
export async function emit(tx: Tx, topic: string, merchantId: string | null, payload: Record<string, unknown>): Promise<void> {
  await tx.query('INSERT INTO outbox (topic, merchant_id, payload) VALUES ($1, $2, $3)',
    [topic, merchantId, JSON.stringify(payload)]);
}

/** Balance in the account's normal direction. An account that was never used is zero. */
export async function getBalance(tx: Pick<Tx, 'query'>, account: AccountRef): Promise<bigint> {
  const { rows } = await tx.query<{ balance: string }>(
    `SELECT balance_minor::text AS balance FROM accounts
      WHERE type = $1 AND currency = $2 AND merchant_id IS NOT DISTINCT FROM $3`,
    [account.type, account.currency, 'merchantId' in account ? account.merchantId : null]);
  return BigInt(rows[0]?.balance ?? 0);
}
