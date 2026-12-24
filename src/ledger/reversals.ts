import { one, type Tx } from '../db/pool.ts';
import { mulDiv, type Currency } from './money.ts';
import type { Posted } from './payments.ts';
import { credit, debit, findReplay, getBalance, hashRequest, LedgerError, postTransaction, type Line } from './post.ts';
import { TERMS } from './terms.ts';

interface PaymentRow {
  id: string;
  merchant_id: string;
  currency: Currency;
  gross_minor: bigint;
  tax_minor: bigint;
  settlement_currency: Currency;
  gross_settle_minor: bigint;
  net_settle_minor: bigint;
  pending_remaining_minor: bigint;
  reversed_gross_minor: bigint;
  reversed_tax_minor: bigint;
  reversed_net_settle_minor: bigint;
}

/** How one refund or chargeback splits: buyer currency (tax, net) and vendor currency (netSettle). */
export interface Split { gross: bigint; tax: bigint; net: bigint; netSettle: bigint }

const min = (a: bigint, b: bigint) => (a < b ? a : b);
const max = (a: bigint, b: bigint) => (a > b ? a : b);

/**
 * Shares are computed on the cumulative reversed amount, so any series of partial refunds ends
 * at exactly the original tax and net. An amount beyond the sale (a chargeback after a refund)
 * is charged to the vendor in full, because the tax has already been reversed.
 */
export function splitReversal(p: Omit<PaymentRow, 'id' | 'merchant_id' | 'pending_remaining_minor'>, gross: bigint): Split {
  const after = p.reversed_gross_minor + gross;
  const within = min(after, p.gross_minor);
  const tax = min(gross, max(0n, mulDiv(p.tax_minor, within, p.gross_minor) - p.reversed_tax_minor));
  const net = gross - tax;
  if (p.currency === p.settlement_currency) return { gross, tax, net, netSettle: net };

  const excess = after - max(p.gross_minor, p.reversed_gross_minor);
  const covered = p.reversed_gross_minor >= p.gross_minor
    ? 0n
    : max(0n, mulDiv(p.net_settle_minor, within, p.gross_minor) - p.reversed_net_settle_minor);
  return {
    gross, tax, net,
    netSettle: covered + (excess > 0n ? mulDiv(excess, p.gross_settle_minor, p.gross_minor) : 0n),
  };
}

async function lockPayment(tx: Tx, paymentId: string): Promise<PaymentRow> {
  return one((await tx.query<PaymentRow>(
    `SELECT id, merchant_id, currency, gross_minor, tax_minor, settlement_currency, gross_settle_minor, net_settle_minor,
            pending_remaining_minor, reversed_gross_minor, reversed_tax_minor, reversed_net_settle_minor
       FROM payments WHERE id = $1 FOR NO KEY UPDATE`, [paymentId])).rows, 'payment');
}

/**
 * Takes the vendor's share in the contractual order: sums otherwise payable first (this payment's
 * pending balance, then available), then this payment's reserve. The rest becomes a debt in available.
 */
async function debitVendor(tx: Tx, p: PaymentRow, amount: bigint): Promise<Line[]> {
  const vendor = { merchantId: p.merchant_id, currency: p.settlement_currency };
  const fromPending = min(p.pending_remaining_minor, amount);
  if (fromPending > 0n) {
    await tx.query('UPDATE payments SET pending_remaining_minor = pending_remaining_minor - $2 WHERE id = $1', [p.id, fromPending]);
  }
  // Read without a lock: a concurrent change affects only how the debit is split, never the total owed.
  const payable = min(amount - fromPending, max(0n, await getBalance(tx, { type: 'available', ...vendor })));
  const hold = (await tx.query<{ id: string; remaining_minor: bigint }>(
    "SELECT id, remaining_minor FROM reserve_holds WHERE payment_id = $1 AND status = 'held' FOR NO KEY UPDATE", [p.id])).rows[0];
  const fromReserve = min(hold?.remaining_minor ?? 0n, amount - fromPending - payable);
  if (hold && fromReserve > 0n) {
    await tx.query(
      `UPDATE reserve_holds SET remaining_minor = remaining_minor - $2::bigint,
              status = CASE WHEN remaining_minor = $2::bigint THEN 'consumed'::reserve_hold_status ELSE status END
        WHERE id = $1`, [hold.id, fromReserve]);
  }
  return [
    debit({ type: 'pending', ...vendor }, fromPending),
    debit({ type: 'available', ...vendor }, amount - fromPending - fromReserve),
    debit({ type: 'rolling_reserve', ...vendor }, fromReserve),
  ];
}

async function addReversed(tx: Tx, paymentId: string, split: Pick<Split, 'gross' | 'tax' | 'netSettle'>, sign: 1n | -1n): Promise<void> {
  await tx.query(
    `UPDATE payments SET
        reversed_gross_minor = reversed_gross_minor + $2::bigint,
        reversed_tax_minor = reversed_tax_minor + $3::bigint,
        reversed_net_settle_minor = reversed_net_settle_minor + $4::bigint,
        status = CASE WHEN reversed_gross_minor + $2::bigint = 0 THEN 'captured'
                      WHEN reversed_gross_minor + $2::bigint >= gross_minor THEN 'reversed'
                      ELSE 'partially_reversed' END::payment_status
      WHERE id = $1`, [paymentId, sign * split.gross, sign * split.tax, sign * split.netSettle]);
}

/** Lines that carry the vendor's share between buyer and vendor currency; empty when they are equal. */
function clearing(p: Pick<PaymentRow, 'currency' | 'settlement_currency'>, net: bigint, netSettle: bigint, moneyOut: boolean): Line[] {
  if (p.currency === p.settlement_currency) return [];
  const buyer = { type: 'fx_clearing', currency: p.currency } as const;
  const vendor = { type: 'fx_clearing', currency: p.settlement_currency } as const;
  return moneyOut ? [debit(buyer, net), credit(vendor, netSettle)] : [credit(buyer, net), debit(vendor, netSettle)];
}

export interface RefundResult extends Posted { refundId: string }

/**
 * Posts a full or partial refund when it is submitted to the acquirer. The Mochi Fee is not
 * returned. `requestId` is chosen by the caller and is also the acquirer's idempotency key.
 */
export async function recordRefund(tx: Tx, input: {
  requestId: string; paymentId: string; amountMinor: bigint; reason: string; at: Date; metadata?: Record<string, string>;
}): Promise<RefundResult> {
  const key = `refund:${input.requestId}`;
  const requestHash = hashRequest(input);
  const replay = await findReplay(tx, key, requestHash);
  if (replay) return { transactionId: replay.id, refundId: replay.refund_id!, replayed: true };

  const p = await lockPayment(tx, input.paymentId);
  if (input.amountMinor <= 0n || input.amountMinor > p.gross_minor - p.reversed_gross_minor) {
    throw new LedgerError(`refund: ${input.amountMinor} exceeds the refundable amount ${max(0n, p.gross_minor - p.reversed_gross_minor)}`);
  }
  const split = splitReversal(p, input.amountMinor);
  const refundId = one((await tx.query<{ id: string }>(
    `INSERT INTO refunds (payment_id, merchant_id, reason, currency, gross_minor, tax_minor, net_settle_minor)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [p.id, p.merchant_id, input.reason, p.currency, split.gross, split.tax, split.netSettle])).rows, 'refund').id;
  const vendorLines = await debitVendor(tx, p, split.netSettle);
  await addReversed(tx, p.id, split, 1n);

  const transactionId = await postTransaction(tx, {
    type: 'refund', idempotencyKey: key, requestHash, merchantId: p.merchant_id, paymentId: p.id, refundId, effectiveAt: input.at,
    metadata: input.metadata ?? {},
    lines: [
      ...vendorLines,
      debit({ type: 'tax_payable', currency: p.currency }, split.tax),
      ...clearing(p, split.net, split.netSettle, true),
      credit({ type: 'acquirer_receivable', currency: p.currency }, split.gross),
    ],
  });
  return { transactionId, refundId, replayed: false };
}

/** Final acquirer result for a refund. A failure restores the balances; the vendor's share returns to available. */
export async function resolveRefund(tx: Tx, input: {
  refundId: string; outcome: 'succeeded' | 'failed'; acquirerRefundId?: string; at: Date;
}): Promise<Posted | null> {
  const { payment_id } = one((await tx.query<{ payment_id: string }>('SELECT payment_id FROM refunds WHERE id = $1',
    [input.refundId])).rows, 'refund');
  const p = await lockPayment(tx, payment_id);
  const refund = one((await tx.query<{ status: string; gross_minor: bigint; tax_minor: bigint; net_settle_minor: bigint }>(
    'SELECT status, gross_minor, tax_minor, net_settle_minor FROM refunds WHERE id = $1 FOR NO KEY UPDATE', [input.refundId])).rows, 'refund');
  if (refund.status === input.outcome) return null;
  if (refund.status === 'failed') throw new LedgerError('refund: already failed');
  // Acquirers can report a failure after an earlier success, so succeeded -> failed is allowed.
  await tx.query('UPDATE refunds SET status = $2, acquirer_refund_id = coalesce($3, acquirer_refund_id) WHERE id = $1',
    [input.refundId, input.outcome, input.acquirerRefundId ?? null]);
  if (input.outcome === 'succeeded') return null;

  const split = { gross: refund.gross_minor, tax: refund.tax_minor, netSettle: refund.net_settle_minor };
  await addReversed(tx, p.id, split, -1n);
  const transactionId = await postTransaction(tx, {
    type: 'refund_failed', idempotencyKey: `refund_failed:${input.refundId}`, requestHash: hashRequest({ refundId: input.refundId }),
    merchantId: p.merchant_id, paymentId: p.id, refundId: input.refundId, effectiveAt: input.at,
    lines: [
      debit({ type: 'acquirer_receivable', currency: p.currency }, split.gross),
      credit({ type: 'tax_payable', currency: p.currency }, split.tax),
      ...clearing(p, split.gross - split.tax, split.netSettle, false),
      credit({ type: 'available', merchantId: p.merchant_id, currency: p.settlement_currency }, split.netSettle),
    ],
  });
  return { transactionId, replayed: false };
}

export interface ChargebackResult extends Posted { chargebackId: string }

/**
 * Posts a chargeback when the acquirer debits it, plus the US$15 fee, which is kept whatever the
 * outcome. The tax part waits in tax_recoverable: relief depends on the jurisdiction.
 */
export async function recordChargeback(tx: Tx, input: {
  paymentId: string; acquirer: string; acquirerDisputeId: string; network: string; reasonCode: string;
  amountMinor: bigint; receivedAt: Date; evidenceDueAt?: Date;
}): Promise<ChargebackResult> {
  const key = `chargeback:${input.acquirer}:${input.acquirerDisputeId}`;
  const requestHash = hashRequest(input);
  const replay = await findReplay(tx, key, requestHash);
  if (replay) return { transactionId: replay.id, chargebackId: replay.chargeback_id!, replayed: true };
  if (input.amountMinor <= 0n) throw new LedgerError('chargeback: amount must be positive');

  const p = await lockPayment(tx, input.paymentId);
  const split = splitReversal(p, input.amountMinor);
  const fee = TERMS.chargebackFeeUsdMinor; // settlement currency is USD, enforced by the merchants table
  const chargebackId = one((await tx.query<{ id: string }>(
    `INSERT INTO chargebacks (payment_id, merchant_id, acquirer, acquirer_dispute_id, network, reason_code, currency,
                              gross_minor, tax_minor, net_settle_minor, fee_minor, received_at, evidence_due_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
    [p.id, p.merchant_id, input.acquirer, input.acquirerDisputeId, input.network, input.reasonCode, p.currency,
      split.gross, split.tax, split.netSettle, fee, input.receivedAt, input.evidenceDueAt ?? null])).rows, 'chargeback').id;
  const vendorLines = await debitVendor(tx, p, split.netSettle);
  await addReversed(tx, p.id, split, 1n);

  const transactionId = await postTransaction(tx, {
    type: 'chargeback', idempotencyKey: key, requestHash, merchantId: p.merchant_id, paymentId: p.id, chargebackId,
    externalRef: input.acquirerDisputeId, effectiveAt: input.receivedAt,
    lines: [
      ...vendorLines,
      debit({ type: 'tax_recoverable', currency: p.currency }, split.tax),
      ...clearing(p, split.net, split.netSettle, true),
      credit({ type: 'acquirer_receivable', currency: p.currency }, split.gross),
      debit({ type: 'available', merchantId: p.merchant_id, currency: p.settlement_currency }, fee),
      credit({ type: 'chargeback_fee_revenue', currency: p.settlement_currency }, fee),
    ],
  });
  return { transactionId, chargebackId, replayed: false };
}

interface ChargebackRow {
  payment_id: string; merchant_id: string; status: string; currency: Currency;
  gross_minor: bigint; tax_minor: bigint; net_settle_minor: bigint; tax_resolved: boolean;
}

async function lockChargeback(tx: Tx, id: string): Promise<{ p: PaymentRow; c: ChargebackRow }> {
  const sql = 'SELECT payment_id, merchant_id, status, currency, gross_minor, tax_minor, net_settle_minor, tax_resolved FROM chargebacks WHERE id = $1';
  const p = await lockPayment(tx, one((await tx.query<ChargebackRow>(sql, [id])).rows, 'chargeback').payment_id);
  return { p, c: one((await tx.query<ChargebackRow>(`${sql} FOR NO KEY UPDATE`, [id])).rows, 'chargeback') };
}

/** Closes a dispute. A win returns the sale amount; the fee stays charged. A loss needs no money posting. */
export async function resolveChargeback(tx: Tx, input: { chargebackId: string; outcome: 'won' | 'lost'; at: Date }): Promise<Posted | null> {
  const { p, c } = await lockChargeback(tx, input.chargebackId);
  if (c.status === input.outcome) return null;
  if (c.status === 'won' || c.status === 'lost') throw new LedgerError(`chargeback: already ${c.status}`);
  await tx.query('UPDATE chargebacks SET status = $2::chargeback_status, closed_at = $3, tax_resolved = $4 WHERE id = $1',
    [input.chargebackId, input.outcome, input.at, input.outcome === 'won' || c.tax_minor === 0n]);
  if (input.outcome === 'lost') return null;

  await addReversed(tx, p.id, { gross: c.gross_minor, tax: c.tax_minor, netSettle: c.net_settle_minor }, -1n);
  const transactionId = await postTransaction(tx, {
    type: 'chargeback_won', idempotencyKey: `chargeback_won:${input.chargebackId}`, requestHash: hashRequest({ id: input.chargebackId }),
    merchantId: p.merchant_id, paymentId: p.id, chargebackId: input.chargebackId, effectiveAt: input.at,
    lines: [
      debit({ type: 'acquirer_receivable', currency: p.currency }, c.gross_minor),
      credit({ type: 'tax_recoverable', currency: p.currency }, c.tax_minor),
      ...clearing(p, c.gross_minor - c.tax_minor, c.net_settle_minor, false),
      credit({ type: 'available', merchantId: p.merchant_id, currency: p.settlement_currency }, c.net_settle_minor),
    ],
  });
  return { transactionId, replayed: false };
}

/** After a loss: tax relief either reduces the tax owed or, if denied, becomes a cost to Mochi. */
export async function resolveChargebackTax(tx: Tx, input: { chargebackId: string; relief: boolean; at: Date }): Promise<Posted | null> {
  const { p, c } = await lockChargeback(tx, input.chargebackId);
  if (c.status !== 'lost') throw new LedgerError('chargeback: tax is resolved only after a loss');
  if (c.tax_resolved) return null;
  await tx.query('UPDATE chargebacks SET tax_resolved = true WHERE id = $1', [input.chargebackId]);
  const transactionId = await postTransaction(tx, {
    type: 'chargeback_tax_resolved', idempotencyKey: `chargeback_tax:${input.chargebackId}`, requestHash: hashRequest(input),
    merchantId: p.merchant_id, paymentId: p.id, chargebackId: input.chargebackId, effectiveAt: input.at,
    lines: [
      debit({ type: input.relief ? 'tax_payable' : 'dispute_loss', currency: c.currency }, c.tax_minor),
      credit({ type: 'tax_recoverable', currency: c.currency }, c.tax_minor),
    ],
  });
  return { transactionId, replayed: false };
}
