/**
 * Decides how each subscription moves. Two stages, because the LS API shows only the processor, card
 * brand and last four digits: whether a card was issued in India or sits behind a wallet is known
 * only once the card export has reached the vault.
 */
import type { SubscriptionAttrs } from './ls-types.ts';

export type Route = 'auto' | 'reauth' | 'hold' | 'none';
export interface Classification { route: Route; reasons: string[] }

export function classifySubscription(
  a: Pick<SubscriptionAttrs, 'status' | 'payment_processor' | 'card_brand' | 'card_last_four' | 'pause' | 'renews_at' | 'trial_ends_at'>,
  ctx: { usageBased: boolean; undeliverable: boolean; blockingIssues: readonly string[] },
): Classification {
  if (a.status === 'expired') return { route: 'none', reasons: ['expired'] };
  if (a.status === 'cancelled') return { route: 'none', reasons: ['cancelled_in_source'] };

  const hold: string[] = [...ctx.blockingIssues];
  if (a.status === 'unpaid') hold.push('unpaid_balance');
  if (a.status === 'past_due') hold.push('past_due_recover_in_source_first');
  if (a.status === 'paused' && !a.pause?.resumes_at) hold.push('paused_without_resume_date');
  // Usage is billed in arrears at renewal; cancelling early could lose or double the last period.
  if (ctx.usageBased) hold.push('usage_based_needs_manual_close');
  if (ctx.undeliverable) hold.push('buyer_cannot_be_notified');
  if (!a.renews_at && !a.trial_ends_at) hold.push('no_renewal_date');
  if (hold.length > 0) return { route: 'hold', reasons: hold };

  const processor = a.payment_processor?.toLowerCase() ?? '';
  if (processor === 'paypal') return { route: 'reauth', reasons: ['paypal'] };
  if (processor !== '' && processor !== 'stripe') return { route: 'reauth', reasons: [`unsupported_processor_${processor}`] };
  if (!a.card_brand || !/^\d{4}$/.test(a.card_last_four ?? '')) return { route: 'reauth', reasons: ['no_card_on_file_or_non_card_method'] };
  return { route: 'auto', reasons: ['card'] };
}

export interface CardFacts {
  brand: string; expMonth: number; expYear: number; issuerCountry: string | null;
  wallet: 'apple_pay' | 'google_pay' | 'link' | null; networkTransactionId: string | null;
}
/** Second stage, run for each card that matched a subscription. */
export function classifyCard(card: CardFacts, chargeOn: Date): Classification {
  if (card.wallet) return { route: 'reauth', reasons: [`wallet_${card.wallet}`] };
  if (card.issuerCountry === 'IN') return { route: 'reauth', reasons: ['india_issued_card'] };
  if (card.issuerCountry === null) return { route: 'hold', reasons: ['issuer_country_unknown'] };
  const firstInvalid = Date.UTC(card.expYear, card.expMonth, 1); // cards work through the end of the expiry month
  if (firstInvalid <= chargeOn.getTime()) return { route: 'reauth', reasons: ['card_expired_before_first_charge'] };
  const reasons = ['card'];
  if (!card.networkTransactionId) reasons.push('no_network_transaction_id');
  return { route: 'auto', reasons };
}
