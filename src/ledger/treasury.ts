import type { Tx } from '../db/pool.ts';
import type { Currency } from './money.ts';
import { signedDebit, type Posted } from './payments.ts';
import { credit, debit, findReplay, hashRequest, LedgerError, postTransaction, type Line, type TransactionType } from './post.ts';

async function post(tx: Tx, type: TransactionType, ref: string, at: Date, request: unknown, lines: Line[]): Promise<Posted> {
  const key = `${type}:${ref}`;
  const requestHash = hashRequest(request);
  const replay = await findReplay(tx, key, requestHash);
  if (replay) return { transactionId: replay.id, replayed: true };
  const transactionId = await postTransaction(tx, { type, idempotencyKey: key, requestHash, externalRef: ref, effectiveAt: at, lines });
  return { transactionId, replayed: false };
}

/** Moves cash from the operating account to the payout provider. */
export function fundPayoutProvider(tx: Tx, input: { ref: string; currency: Currency; amountMinor: bigint; at: Date }): Promise<Posted> {
  return post(tx, 'treasury_transfer', input.ref, input.at, input, [
    debit({ type: 'cash_payout_provider', currency: input.currency }, input.amountMinor),
    credit({ type: 'cash_operating', currency: input.currency }, input.amountMinor),
  ]);
}

/** Pays a tax authority in the currency of the tax, from cash held in the same or another currency. */
export function remitTax(tx: Tx, input: {
  ref: string; currency: Currency; taxMinor: bigint; cashCurrency: Currency; cashMinor: bigint; at: Date;
}): Promise<Posted> {
  const converted = input.currency !== input.cashCurrency;
  if (!converted && input.cashMinor !== input.taxMinor) throw new LedgerError('tax: cash must equal tax in the same currency');
  return post(tx, 'tax_remittance', input.ref, input.at, input, [
    debit({ type: 'tax_payable', currency: input.currency }, input.taxMinor),
    ...(converted ? [
      credit({ type: 'fx_clearing', currency: input.currency }, input.taxMinor),
      debit({ type: 'fx_clearing', currency: input.cashCurrency }, input.cashMinor),
    ] : []),
    credit({ type: 'cash_operating', currency: input.cashCurrency }, input.cashMinor),
  ]);
}

/** Realises an FX result against fx_clearing once the other currency leg is flat. Positive is a gain. */
export function recordFxResult(tx: Tx, input: { ref: string; currency: Currency; gainMinor: bigint; at: Date }): Promise<Posted> {
  return post(tx, 'fx_result', input.ref, input.at, input, [
    signedDebit({ type: 'fx_clearing', currency: input.currency }, input.gainMinor),
    signedDebit({ type: 'fx_gain_loss', currency: input.currency }, -input.gainMinor),
  ]);
}
