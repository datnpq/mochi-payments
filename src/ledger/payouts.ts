import { one, type Tx } from '../db/pool.ts';
import { bps, convert, type Currency } from './money.ts';
import { signedDebit, type Posted } from './payments.ts';
import { credit, debit, findReplay, hashRequest, LedgerError, postTransaction } from './post.ts';
import { fxSpreadBps, TERMS } from './terms.ts';

export class PayoutBlockedError extends Error {
  override name = 'PayoutBlockedError';
}

/** US dollars paid out to a vendor in the UTC calendar month before `now`. */
export async function priorMonthPayoutVolume(tx: Tx, merchantId: string, now: Date): Promise<bigint> {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const { rows } = await tx.query<{ total: string }>(
    `SELECT coalesce(sum(source_minor), 0)::text AS total FROM payouts
      WHERE merchant_id = $1 AND status = 'paid' AND source_currency = 'USD' AND paid_at >= $2 AND paid_at < $3`,
    [merchantId, from, to]);
  return BigInt(rows[0]?.total ?? 0);
}

export interface PayoutResult extends Posted { payoutId: string }

/**
 * Creates a payout and moves the money out of the vendor's available balance in one step, so it
 * cannot be paid twice. The provider is called afterwards with the payout id as idempotency key.
 */
export async function createPayout(tx: Tx, input: {
  requestId: string;
  merchantId: string;
  /** Defaults to the whole available balance. */
  amountMinor?: bigint;
  /** Mid-market rate, payout-currency units per US dollar. Omit when the payout currency is USD. */
  midRate?: string;
  rateSource?: string;
  purposeCode?: string;
  provider: string;
  now: Date;
}): Promise<PayoutResult> {
  const key = `payout:${input.requestId}`;
  // Rate and time are excluded: a retry with a fresher quote must return the first payout.
  const requestHash = hashRequest({ merchantId: input.merchantId, amountMinor: input.amountMinor, provider: input.provider });
  const replay = await findReplay(tx, key, requestHash);
  if (replay) return { transactionId: replay.id, payoutId: replay.payout_id!, replayed: true };

  const merchant = one((await tx.query<{
    status: string; kyb_status: string; tax_form_status: string; payouts_blocked_reason: string | null;
    settlement_currency: Currency; payout_currency: Currency; payout_beneficiary_ref: string | null;
  }>(`SELECT status, kyb_status, tax_form_status, payouts_blocked_reason, settlement_currency, payout_currency, payout_beneficiary_ref
        FROM merchants WHERE id = $1 FOR SHARE`, [input.merchantId])).rows, 'merchant');
  if (merchant.status !== 'active') throw new PayoutBlockedError(`merchant is ${merchant.status}`);
  if (merchant.kyb_status !== 'approved') throw new PayoutBlockedError(`KYB is ${merchant.kyb_status}`);
  if (merchant.tax_form_status !== 'valid') throw new PayoutBlockedError(`tax form is ${merchant.tax_form_status}`);
  if (merchant.payout_beneficiary_ref === null) throw new PayoutBlockedError('no payout beneficiary');
  if (merchant.payouts_blocked_reason !== null) throw new PayoutBlockedError(merchant.payouts_blocked_reason);

  const { settlement_currency: source, payout_currency: target } = merchant;
  const available = { type: 'available', merchantId: input.merchantId, currency: source } as const;
  const { rows } = await tx.query<{ balance_minor: bigint }>(
    `SELECT balance_minor FROM accounts WHERE merchant_id = $1 AND type = 'available' AND currency = $2 FOR NO KEY UPDATE`,
    [input.merchantId, source]);
  const balance = rows[0]?.balance_minor ?? 0n;
  const amount = input.amountMinor ?? balance;
  if (amount < TERMS.minPayoutUsdMinor) throw new PayoutBlockedError(`amount ${amount} is below the minimum ${TERMS.minPayoutUsdMinor}`);
  if (amount > balance) throw new PayoutBlockedError(`amount ${amount} exceeds the available balance ${balance}`);

  const converts = source !== target;
  if (converts && input.midRate === undefined) throw new LedgerError('payout: midRate is required');
  const spreadBps = converts ? fxSpreadBps(await priorMonthPayoutVolume(tx, input.merchantId, input.now)) : 0;
  const spread = bps(amount, spreadBps);
  const converted = amount - spread;
  const targetMinor = converts ? convert(converted, source, target, input.midRate!) : amount;

  const payoutId = one((await tx.query<{ id: string }>(
    `INSERT INTO payouts (merchant_id, source_currency, source_minor, spread_bps, spread_minor, mid_rate, rate_source,
                          target_currency, target_minor, provider, purpose_code, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [input.merchantId, source, amount, spreadBps, spread, converts ? input.midRate : null, converts ? input.rateSource ?? null : null,
      target, targetMinor, input.provider, input.purposeCode ?? null, input.now])).rows, 'payout').id;

  const transactionId = await postTransaction(tx, {
    type: 'payout', idempotencyKey: key, requestHash, merchantId: input.merchantId, payoutId, effectiveAt: input.now,
    lines: [
      debit(available, amount),
      credit({ type: 'fx_revenue', currency: source }, spread),
      ...(converts ? [
        credit({ type: 'fx_clearing', currency: source }, converted),
        debit({ type: 'fx_clearing', currency: target }, targetMinor),
      ] : []),
      credit({ type: 'payout_in_transit', currency: target }, targetMinor),
    ],
  });
  return { transactionId, payoutId, replayed: false };
}

interface PayoutRow {
  merchant_id: string; status: string; provider_payout_id: string | null; source_currency: Currency; source_minor: bigint;
  spread_minor: bigint; target_currency: Currency; target_minor: bigint;
}

async function lockPayout(tx: Tx, payoutId: string): Promise<PayoutRow> {
  return one((await tx.query<PayoutRow>(
    `SELECT merchant_id, status, provider_payout_id, source_currency, source_minor, spread_minor, target_currency, target_minor
       FROM payouts WHERE id = $1 FOR NO KEY UPDATE`, [payoutId])).rows, 'payout');
}

/** Records the provider's reference. No money moves in the ledger. */
export async function markPayoutSubmitted(tx: Tx, payoutId: string, providerPayoutId: string, at: Date): Promise<void> {
  const payout = await lockPayout(tx, payoutId);
  if (payout.provider_payout_id === providerPayoutId) return;
  if (payout.status !== 'created') throw new LedgerError(`payout: cannot submit from ${payout.status}`);
  await tx.query("UPDATE payouts SET status = 'submitted', provider_payout_id = $2, submitted_at = $3 WHERE id = $1",
    [payoutId, providerPayoutId, at]);
}

/** The provider confirmed the credit. `sourceCostMinor` is what it took from the prefunded balance, before its fee. */
export async function confirmPayout(tx: Tx, input: {
  payoutId: string; sourceCostMinor: bigint; providerFeeMinor: bigint; at: Date;
}): Promise<Posted | null> {
  const payout = await lockPayout(tx, input.payoutId);
  if (payout.status === 'paid') return null;
  if (payout.status !== 'submitted') throw new LedgerError(`payout: cannot confirm from ${payout.status}`);
  await tx.query("UPDATE payouts SET status = 'paid', paid_at = $2 WHERE id = $1", [input.payoutId, input.at]);

  const { source_currency: source, target_currency: target } = payout;
  const booked = payout.source_minor - payout.spread_minor;
  const converts = source !== target;
  const transactionId = await postTransaction(tx, {
    type: 'payout_paid', idempotencyKey: `payout_paid:${input.payoutId}`, requestHash: hashRequest(input),
    merchantId: payout.merchant_id, payoutId: input.payoutId, effectiveAt: input.at,
    lines: [
      debit({ type: 'payout_in_transit', currency: target }, payout.target_minor),
      ...(converts ? [
        credit({ type: 'fx_clearing', currency: target }, payout.target_minor),
        debit({ type: 'fx_clearing', currency: source }, booked),
      ] : []),
      signedDebit({ type: 'fx_gain_loss', currency: source }, input.sourceCostMinor - booked),
      debit({ type: 'processing_cost', currency: source }, input.providerFeeMinor),
      credit({ type: 'cash_payout_provider', currency: source }, input.sourceCostMinor + input.providerFeeMinor),
    ],
  });
  return { transactionId, replayed: false };
}

/** The provider rejected the payout before paying it. Everything, including the spread, returns to the vendor. */
export async function failPayout(tx: Tx, input: { payoutId: string; reason: string; at: Date }): Promise<Posted | null> {
  const payout = await lockPayout(tx, input.payoutId);
  if (payout.status === 'failed') return null;
  if (payout.status !== 'created' && payout.status !== 'submitted') throw new LedgerError(`payout: cannot fail from ${payout.status}`);
  await tx.query("UPDATE payouts SET status = 'failed', failure_reason = $2 WHERE id = $1", [input.payoutId, input.reason]);

  const { source_currency: source, target_currency: target } = payout;
  const transactionId = await postTransaction(tx, {
    type: 'payout_failed', idempotencyKey: `payout_failed:${input.payoutId}`, requestHash: hashRequest({ id: input.payoutId }),
    merchantId: payout.merchant_id, payoutId: input.payoutId, effectiveAt: input.at,
    lines: [
      debit({ type: 'payout_in_transit', currency: target }, payout.target_minor),
      ...(source === target ? [] : [
        credit({ type: 'fx_clearing', currency: target }, payout.target_minor),
        debit({ type: 'fx_clearing', currency: source }, payout.source_minor - payout.spread_minor),
      ]),
      debit({ type: 'fx_revenue', currency: source }, payout.spread_minor),
      credit({ type: 'available', merchantId: payout.merchant_id, currency: source }, payout.source_minor),
    ],
  });
  return { transactionId, replayed: false };
}

/** The beneficiary bank returned a payout that had been paid. The vendor is made whole; Mochi absorbs the conversion loss. */
export async function returnPayout(tx: Tx, input: {
  payoutId: string; returnedSourceMinor: bigint; reason: string; at: Date;
}): Promise<Posted | null> {
  const payout = await lockPayout(tx, input.payoutId);
  if (payout.status === 'returned') return null;
  if (payout.status !== 'paid') throw new LedgerError(`payout: cannot return from ${payout.status}`);
  await tx.query("UPDATE payouts SET status = 'returned', failure_reason = $2 WHERE id = $1", [input.payoutId, input.reason]);
  const source = payout.source_currency;
  const transactionId = await postTransaction(tx, {
    type: 'payout_returned', idempotencyKey: `payout_returned:${input.payoutId}`, requestHash: hashRequest(input),
    merchantId: payout.merchant_id, payoutId: input.payoutId, effectiveAt: input.at,
    lines: [
      debit({ type: 'cash_payout_provider', currency: source }, input.returnedSourceMinor),
      debit({ type: 'fx_revenue', currency: source }, payout.spread_minor),
      signedDebit({ type: 'fx_gain_loss', currency: source }, payout.source_minor - payout.spread_minor - input.returnedSourceMinor),
      credit({ type: 'available', merchantId: payout.merchant_id, currency: source }, payout.source_minor),
    ],
  });
  return { transactionId, replayed: false };
}
