/**
 * Moves one subscription's billing from Lemon Squeezy to Mochi.
 *
 * Invariants
 *  1. Mochi never charges before the end of the period the buyer has already paid LS for.
 *  2. Mochi never charges while LS could still renew: the LS cancel must be confirmed, or LS must have stopped.
 *  3. One period, one live charge: enforced by a unique index and a trigger in the database.
 *  4. Access in Mochi is extended before the LS cancel is sent, so the buyer is never cut off in between.
 *  5. When the state of LS is unknown, the engine waits. Waiting costs days of cash flow; guessing costs a double charge.
 *
 * ready -> cancelling_source -> armed -> charging -> completed
 * Side exits: buyer_cancelled, opted_out, rolled_back, blocked, payment_failed -> (armed | lapsed), refund_required -> armed
 */
import type { Pool, PoolClient } from 'pg';
import {
  BUYER_NOTICE_MS, CANCEL_LEAD_MS, DAY_MS, HOUR_MS, LS_BILLING_CERTAINLY_OVER, LS_LAST_RELIABLE_BILLING,
} from './dates.ts';
import { LsApiError, LsUnavailableError, type LsClient } from './ls-client.ts';
import { subscriptionAttrs, type LsResource } from './ls-types.ts';
import type { IntervalUnit } from './mappers.ts';

export type CutoverState =
  | 'pending' | 'awaiting_reauth' | 'ready' | 'cancelling_source' | 'armed' | 'charging' | 'completed' | 'payment_failed'
  | 'refund_required' | 'rolled_back' | 'buyer_cancelled' | 'opted_out' | 'lapsed' | 'blocked' | 'not_applicable';

export interface CutoverRow {
  id: string; merchant_id: string; job_id: string; subscription_id: string; source_subscription_id: string;
  route: 'auto' | 'reauth' | 'hold' | 'none'; state: CutoverState; block_reason: string | null; cohort: number | null;
  source_paid_through: Date | null; notice_sent_at: Date | null; source_cancel_sent_at: Date | null;
  source_cancel_confirmed_at: Date | null; source_checked_at: Date | null; not_before: Date | null; charge_attempts: number; version: number;
  released_cohort: number;
}

export interface ChargeRequest {
  idempotencyKey: string; merchantId: string; subscriptionId: string; amount: bigint; currency: string; vaultToken: string;
  /** Links this merchant-initiated charge to the buyer's original consented payment. Null if the export lacked it. */
  networkTransactionId: string | null;
  initiatedBy: 'merchant'; reason: 'recurring';
}
export type ChargeResult =
  | { status: 'succeeded'; ref: string; networkTransactionId: string | null }
  | { status: 'declined'; code: string; retryable: boolean }
  /** Outcome not known yet. The same idempotency key will be sent again. */
  | { status: 'unknown' };

/** Implemented over the acquirer. Both calls must be idempotent on the key; ledger posting happens behind them. */
export interface PaymentExecutor {
  charge(req: ChargeRequest): Promise<ChargeResult>;
  refund(req: { idempotencyKey: string; ref: string; amount: bigint; currency: string; reason: 'duplicate' }): Promise<'succeeded' | 'unknown'>;
}
/** Adds tax to the recurring subtotal. Supplied by the tax module. */
export type TotalQuoter = (input: { subscriptionId: string; subtotal: bigint; currency: string; taxInclusive: boolean }) => Promise<bigint>;

export interface CutoverDeps {
  pool: Pool; client: LsClient; payments: PaymentExecutor; quoteTotal: TotalQuoter; workerId: string; now?: () => Date; leaseMs?: number;
}

/** Extra access after the paid period so a slow first charge does not lock anyone out. */
export const ACCESS_BUFFER_MS = 3 * DAY_MS;
export const PAYMENT_GRACE_MS = 14 * DAY_MS;
/** Access kept after the paid period for a buyer who still has to add a payment method. */
export const REAUTH_GRACE_MS = 7 * DAY_MS;
const RETRY_AFTER_DAYS = [3, 4, 5] as const; // soft declines: attempts 2, 3 and 4, all inside the grace period
export const MAX_CHARGE_ATTEMPTS = RETRY_AFTER_DAYS.length + 1;

export interface SourceSnapshot {
  status: 'on_trial' | 'active' | 'paused' | 'past_due' | 'unpaid' | 'cancelled' | 'expired';
  /** End of what the buyer has paid LS for (or of the trial). */
  paidThrough: Date | null;
  updatedAt: Date;
  priceId: string | null; quantity: number | null;
}
export function snapshot(r: LsResource): SourceSnapshot {
  const a = subscriptionAttrs.parse(r.attributes);
  const dates = a.status === 'cancelled' || a.status === 'expired'
    ? [a.ends_at ?? a.renews_at]
    : [a.renews_at, a.trial_ends_at, a.pause?.resumes_at ?? null];
  const ms = dates.filter((d): d is string => d !== null).map((d) => Date.parse(d));
  return {
    status: a.status, paidThrough: ms.length ? new Date(Math.max(...ms)) : null, updatedAt: new Date(a.updated_at),
    priceId: a.first_subscription_item?.price_id ?? null, quantity: a.first_subscription_item?.quantity ?? null,
  };
}

/** What to do with a ready subscription, given what LS says right now. Pure, so every case can be tested. */
export type StartDecision =
  | { do: 'cancel_source'; paidThrough: Date }
  | { do: 'wait'; until: Date; why: string }
  | { do: 'stop'; state: 'buyer_cancelled'; why: string }
  | { do: 'block'; why: string };

export function decideStart(
  s: SourceSnapshot, c: { route: 'auto' | 'reauth'; noticeSentAt: Date | null }, now: Date,
): StartDecision {
  if (s.status === 'cancelled' || s.status === 'expired') return { do: 'stop', state: 'buyer_cancelled', why: `source_${s.status}` };
  if (s.status === 'past_due' || s.status === 'unpaid') {
    // LS is still retrying the overdue payment. Two collectors at once is how double charges happen.
    return now < LS_BILLING_CERTAINLY_OVER
      ? { do: 'wait', until: new Date(now.getTime() + 12 * HOUR_MS), why: `source_${s.status}` }
      : { do: 'block', why: `source_${s.status}_at_shutdown` };
  }
  if (!s.paidThrough) return { do: 'block', why: 'no_paid_through_date' };
  if (c.route === 'auto') {
    if (!c.noticeSentAt) return { do: 'wait', until: new Date(now.getTime() + 6 * HOUR_MS), why: 'buyer_not_notified' };
    const earliest = new Date(c.noticeSentAt.getTime() + BUYER_NOTICE_MS);
    if (now < earliest) return { do: 'wait', until: earliest, why: 'notice_period' };
  }
  const renewal = s.paidThrough.getTime();
  const lsMayBill = renewal < LS_BILLING_CERTAINLY_OVER.getTime() && now < LS_BILLING_CERTAINLY_OVER;
  if (lsMayBill && now.getTime() >= renewal - CANCEL_LEAD_MS) {
    // Too close: let LS renew, then cancel at the start of the new period.
    return { do: 'wait', until: new Date(Math.max(renewal + 6 * HOUR_MS, now.getTime() + HOUR_MS)), why: 'renewal_in_flight' };
  }
  return { do: 'cancel_source', paidThrough: s.paidThrough };
}

/** Last check before money moves. `s` is null when LS cannot be reached. */
export type ChargeDecision = { do: 'charge' } | { do: 'wait'; until: Date; why: string; paidThrough?: Date } | { do: 'block'; why: string };

export function decideCharge(s: SourceSnapshot | null, c: { paidThrough: Date; cancelConfirmed: boolean }, now: Date): ChargeDecision {
  if (now < c.paidThrough) return { do: 'wait', until: c.paidThrough, why: 'already_paid_in_source' };
  if (!s) {
    if (now < LS_BILLING_CERTAINLY_OVER) return { do: 'wait', until: new Date(now.getTime() + HOUR_MS), why: 'source_unreachable' };
    // LS is gone. A confirmed cancel, or a paid-through date LS could never have billed past, is proof enough.
    if (c.cancelConfirmed || c.paidThrough >= LS_BILLING_CERTAINLY_OVER) return { do: 'charge' };
    return { do: 'block', why: 'source_state_unverifiable' };
  }
  if (s.status !== 'cancelled' && s.status !== 'expired') {
    if (now >= LS_BILLING_CERTAINLY_OVER && s.paidThrough && s.paidThrough <= now) return { do: 'charge' };
    return { do: 'block', why: 'resumed_in_source' };
  }
  if (s.paidThrough && s.paidThrough > now) return { do: 'wait', until: s.paidThrough, why: 'source_period_extended', paidThrough: s.paidThrough };
  return { do: 'charge' };
}

export function addInterval(from: Date, unit: IntervalUnit, count: number, anchorDay: number | null): Date {
  if (unit === 'day' || unit === 'week') return new Date(from.getTime() + count * (unit === 'week' ? 7 : 1) * DAY_MS);
  const months = from.getUTCMonth() + count * (unit === 'year' ? 12 : 1);
  const year = from.getUTCFullYear() + Math.floor(months / 12);
  const month = months % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(anchorDay ?? from.getUTCDate(), lastDay);
  return new Date(Date.UTC(year, month, day, from.getUTCHours(), from.getUTCMinutes(), from.getUTCSeconds(), from.getUTCMilliseconds()));
}

interface Change {
  state?: CutoverState; reason: string; detail?: Record<string, unknown>;
  set?: Partial<Record<'block_reason' | 'source_paid_through' | 'source_cancel_sent_at' | 'source_cancel_confirmed_at' | 'source_checked_at' | 'not_before' | 'charge_attempts' | 'route', unknown>>;
  subscription?: Record<string, unknown>;
  /** Tells the seller's app about entitlement changes, through the outbox. */
  publish?: string;
}

export class CutoverBusyError extends Error {
  constructor() { super('This cutover is being processed'); this.name = 'CutoverBusyError'; }
}

export class CutoverEngine {
  private readonly now: () => Date;
  private readonly leaseMs: number;
  constructor(private readonly deps: CutoverDeps) {
    this.now = deps.now ?? (() => new Date());
    this.leaseMs = deps.leaseMs ?? 5 * 60_000;
  }

  async isKilled(merchantId: string): Promise<boolean> {
    const { rowCount } = await this.deps.pool.query(
      'SELECT 1 FROM migration_kill_switches WHERE released_at IS NULL AND (merchant_id IS NULL OR merchant_id = $1) LIMIT 1', [merchantId]);
    return (rowCount ?? 0) > 0;
  }

  /** Processes due rows, soonest renewal first. Returns how many were stepped. */
  async tick(limit = 50): Promise<number> {
    let done = 0;
    while (done < limit) {
      const { rows } = await this.deps.pool.query<{ id: string }>(
        `SELECT c.id FROM subscription_cutovers c JOIN migration_jobs j ON j.id = c.job_id
          WHERE (c.state IN ('cancelling_source','armed','charging','payment_failed','refund_required')
                 OR (c.state = 'completed' AND c.not_before IS NOT NULL)
                 OR (c.state = 'opted_out' AND c.source_cancel_confirmed_at IS NULL)
                 OR (c.state = 'awaiting_reauth' AND c.source_paid_through + $2 * interval '1 millisecond' <= $1)
                 OR (c.state = 'ready' AND c.cohort <= j.released_cohort))
            AND (c.not_before IS NULL OR c.not_before <= $1) AND (c.lease_expires_at IS NULL OR c.lease_expires_at <= $1)
            AND NOT EXISTS (SELECT 1 FROM migration_kill_switches k WHERE k.released_at IS NULL AND (k.merchant_id IS NULL OR k.merchant_id = c.merchant_id))
          ORDER BY c.source_paid_through, c.id LIMIT 1`, [this.now(), REAUTH_GRACE_MS]);
      if (!rows[0]) return done;
      await this.step(rows[0].id);
      done += 1;
    }
    return done;
  }

  /** Advances one cutover as far as it can go now. */
  async step(id: string): Promise<CutoverState> {
    let row = await this.claim(id);
    try {
      for (let i = 0; i < 8; i += 1) { // bounded: a step chain is at most a handful of transitions
        if (await this.isKilled(row.merchant_id)) return row.state;
        const before = `${row.state}:${row.version}`;
        const next = await this.advance(row);
        if (!next) return (await this.load(id)).state;
        row = await this.load(id);
        if (`${row.state}:${row.version}` === before) return row.state;
      }
      return row.state;
    } finally {
      await this.release(id);
    }
  }

  /** Returns true when the next transition may follow at once. */
  private async advance(c: CutoverRow): Promise<boolean> {
    switch (c.state) {
      case 'ready': return c.cohort !== null && c.cohort <= c.released_cohort ? this.start(c) : false;
      case 'cancelling_source': return this.cancelSource(c);
      case 'armed': return this.arm(c);
      case 'charging': return this.charge(c);
      case 'payment_failed': return this.retry(c);
      case 'refund_required': return this.refund(c);
      case 'completed': return this.verifyAfterCharge(c);
      case 'opted_out': return this.finishOptOut(c);
      case 'awaiting_reauth': return this.lapseReauth(c);
      default: return false;
    }
  }

  private async fetchSource(c: CutoverRow): Promise<SourceSnapshot | null> {
    try {
      return snapshot(await this.deps.client.get('subscriptions', c.source_subscription_id));
    } catch (err) {
      if (err instanceof LsUnavailableError) return null;
      // After the shutdown the API may answer 401, 404 or 410 for everything; before it, those are real faults.
      if (err instanceof LsApiError && this.now() >= LS_BILLING_CERTAINLY_OVER) return null;
      throw err;
    }
  }

  private async start(c: CutoverRow): Promise<boolean> {
    const now = this.now();
    const s = await this.fetchSource(c);
    if (!s) {
      if (now >= LS_BILLING_CERTAINLY_OVER) {
        if (c.source_paid_through && c.source_paid_through >= LS_BILLING_CERTAINLY_OVER) {
          return this.write(c, { state: 'armed', reason: 'source_stopped', set: { not_before: c.source_paid_through }, subscription: { status: 'active' } });
        }
        return this.write(c, { state: 'blocked', reason: 'source_state_unverifiable', set: { block_reason: 'engine:source_state_unverifiable' } });
      }
      await this.write(c, { reason: 'source_unreachable', set: { not_before: new Date(now.getTime() + HOUR_MS) } });
      return false;
    }
    const d = decideStart(s, { route: c.route === 'reauth' ? 'reauth' : 'auto', noticeSentAt: c.notice_sent_at }, now);
    if (d.do === 'stop') {
      return this.write(c, {
        state: d.state, reason: d.why, set: { source_checked_at: now }, publish: 'ended',
        subscription: { status: 'cancelled', access_until: s.paidThrough, billing_enabled: false },
      });
    }
    if (d.do === 'block') return this.write(c, { state: 'blocked', reason: d.why, set: { block_reason: `engine:${d.why}` } });
    if (d.do === 'wait') {
      await this.write(c, {
        reason: d.why, set: { not_before: d.until, source_checked_at: now, ...(s.paidThrough ? { source_paid_through: s.paidThrough } : {}) },
        subscription: s.paidThrough ? { current_period_end: s.paidThrough } : {},
      });
      return false;
    }
    if (await this.isStale(c, s)) return this.write(c, { state: 'blocked', reason: 'plan_changed', set: { block_reason: 'plan_changed_run_delta' } });
    // Access first, then the intent, then the cancel. A crash after this commit resumes in cancelSource().
    return this.write(c, {
      state: 'cancelling_source', reason: 'access_extended', detail: { paidThrough: d.paidThrough.toISOString() }, publish: 'moved',
      set: { source_paid_through: d.paidThrough, source_cancel_sent_at: null, source_checked_at: now, not_before: null },
      subscription: {
        status: s.status === 'on_trial' ? 'trialing' : s.status === 'paused' ? 'paused' : 'active',
        access_until: new Date(d.paidThrough.getTime() + ACCESS_BUFFER_MS), current_period_end: d.paidThrough,
      },
    });
  }

  /** The buyer changed plan or seats in LS after the import: the imported price is no longer right. */
  private async isStale(c: CutoverRow, s: SourceSnapshot): Promise<boolean> {
    if (s.priceId === null) return false;
    const { rows } = await this.deps.pool.query<{ source_id: string; quantity: number }>(
      `SELECT i.source_id, s.quantity FROM subscriptions s JOIN migration_items i ON i.target_id = s.price_id AND i.resource_type = 'prices' AND i.job_id = $2
        WHERE s.id = $1`, [c.subscription_id, c.job_id]);
    return !rows[0] || rows[0].source_id !== s.priceId || rows[0].quantity !== s.quantity;
  }

  private async cancelSource(c: CutoverRow): Promise<boolean> {
    const now = this.now();
    let s = await this.fetchSource(c);
    if (s && (s.status === 'cancelled' || s.status === 'expired') && c.source_cancel_sent_at === null) {
      // Ended before Mochi ever asked for it: this is the buyer's own cancellation, and it is final.
      return this.write(c, {
        state: 'buyer_cancelled', reason: `source_${s.status}`, publish: 'ended', subscription: { status: 'cancelled', access_until: s.paidThrough, billing_enabled: false },
      });
    }
    if (s && s.status !== 'cancelled' && s.status !== 'expired') {
      if (await this.isKilled(c.merchant_id)) return false;
      if (c.source_cancel_sent_at === null) await this.write(c, { reason: 'cancel_sent', set: { source_cancel_sent_at: now } });
      try {
        s = snapshot(await this.deps.client.cancelSubscription(c.source_subscription_id));
      } catch (err) {
        if (err instanceof LsUnavailableError) s = null; // may or may not have worked: the next pass reads the state again
        else if (err instanceof LsApiError && ![401, 403].includes(err.status)) {
          await this.write(c, { reason: 'source_refused_cancel', detail: { status: err.status }, set: { not_before: new Date(now.getTime() + 12 * HOUR_MS) } });
          return false; // e.g. PayPal: buyer or seller cancels by hand; this row waits and never charges meanwhile
        } else throw err;
      }
    }
    if (!s) {
      if (now >= LS_BILLING_CERTAINLY_OVER) {
        const safe = c.source_paid_through! >= LS_BILLING_CERTAINLY_OVER;
        return this.write(c, safe
          ? { state: 'armed', reason: 'source_stopped', set: { not_before: c.source_paid_through } }
          : { state: 'blocked', reason: 'source_state_unverifiable', set: { block_reason: 'engine:source_state_unverifiable' } });
      }
      await this.write(c, { reason: 'source_unreachable', set: { not_before: new Date(now.getTime() + 10 * 60_000) } });
      return false;
    }
    if (s.status !== 'cancelled' && s.status !== 'expired') {
      await this.write(c, { reason: 'cancel_not_effective', set: { not_before: new Date(now.getTime() + HOUR_MS) } });
      return false;
    }
    // If LS renewed while the cancel was on its way, ends_at has moved: follow it.
    const paidThrough = new Date(Math.max(c.source_paid_through!.getTime(), s.paidThrough?.getTime() ?? 0));
    return this.write(c, {
      state: 'armed', reason: 'source_cancel_confirmed', detail: { paidThrough: paidThrough.toISOString() },
      set: { source_paid_through: paidThrough, source_cancel_confirmed_at: now, source_checked_at: now, not_before: paidThrough },
      subscription: { current_period_end: paidThrough, access_until: new Date(paidThrough.getTime() + ACCESS_BUFFER_MS) },
    });
  }

  private async arm(c: CutoverRow): Promise<boolean> {
    const now = this.now();
    const paidThrough = c.source_paid_through!;
    if (now < paidThrough) {
      if (c.not_before?.getTime() !== paidThrough.getTime()) await this.write(c, { reason: 'waiting_for_paid_through', set: { not_before: paidThrough } });
      return false;
    }
    const pendingEvents = await this.deps.pool.query(
      `SELECT 1 FROM source_webhook_events WHERE job_id = $1 AND source_subscription_id = $2 AND processed_at IS NULL
          AND ($3 OR event_name = 'subscription_payment_success') LIMIT 1`,
      [c.job_id, c.source_subscription_id, now < LS_BILLING_CERTAINLY_OVER]);
    if (pendingEvents.rowCount && now >= LS_BILLING_CERTAINLY_OVER) {
      return this.write(c, { state: 'blocked', reason: 'unexplained_source_payment', set: { block_reason: 'engine:unexplained_source_payment' } });
    }
    if (pendingEvents.rowCount) {
      await this.write(c, { reason: 'source_events_pending', set: { not_before: new Date(now.getTime() + 60_000) } });
      return false;
    }
    const s = await this.fetchSource(c);
    const d = decideCharge(s, { paidThrough, cancelConfirmed: c.source_cancel_confirmed_at !== null }, now);
    if (d.do === 'block') return this.write(c, { state: 'blocked', reason: d.why, set: { block_reason: `engine:${d.why}` } });
    if (d.do === 'wait') {
      const pt = d.paidThrough;
      await this.write(c, {
        reason: d.why, set: { not_before: d.until, ...(pt ? { source_paid_through: pt } : {}) },
        subscription: {
          access_until: new Date((pt ?? d.until).getTime() + ACCESS_BUFFER_MS), ...(pt ? { current_period_end: pt } : {}),
        },
      });
      return false;
    }
    return this.write(c, { state: 'charging', reason: 'charge_authorised', set: { source_checked_at: now, not_before: null } });
  }

  private async charge(c: CutoverRow): Promise<boolean> {
    const { pool, payments } = this.deps;
    const now = this.now();
    const period = c.source_paid_through!;
    const sub = (await pool.query<{
      recurring_subtotal: string | null; tax_inclusive: boolean | null; vault_token: string | null; network_transaction_id: string | null;
      currency: string; interval_unit: IntervalUnit; interval_count: number; billing_anchor_day: number | null;
    }>(`SELECT s.recurring_subtotal::text, s.tax_inclusive, s.vault_token, s.network_transaction_id, p.currency, p.interval_unit, p.interval_count, s.billing_anchor_day
          FROM subscriptions s JOIN prices p ON p.id = s.price_id WHERE s.id = $1`, [c.subscription_id])).rows[0]!;
    if (sub.recurring_subtotal === null || sub.vault_token === null) {
      return this.write(c, { state: 'blocked', reason: 'not_chargeable', set: { block_reason: 'engine:amount_or_card_missing' } });
    }
    let ch = (await pool.query<{ id: string; idempotency_key: string; status: string; amount: string }>(
      `SELECT id, idempotency_key, status, amount::text FROM cutover_charges WHERE cutover_id = $1 AND period_start = $2 AND status IN ('pending','succeeded')`,
      [c.id, period])).rows[0];
    if (!ch) {
      const total = await this.deps.quoteTotal({
        subscriptionId: c.subscription_id, subtotal: BigInt(sub.recurring_subtotal), currency: sub.currency, taxInclusive: sub.tax_inclusive ?? false,
      });
      const attempt = (await pool.query<{ n: number }>(
        'SELECT COALESCE(max(attempt), 0)::int + 1 AS n FROM cutover_charges WHERE cutover_id = $1 AND period_start = $2', [c.id, period])).rows[0]!.n;
      // Written before the acquirer is called, so a crash can only repeat the same key, never make a new charge.
      ch = (await pool.query<{ id: string; idempotency_key: string; status: string; amount: string }>(
        `INSERT INTO cutover_charges (cutover_id, period_start, attempt, idempotency_key, status, amount, currency, created_at)
         VALUES ($1,$2,$3,$4,'pending',$5,$6,$7) RETURNING id, idempotency_key, status, amount::text`,
        [c.id, period, attempt, `cutover:${c.id}:${period.toISOString()}:${attempt}`, total.toString(), sub.currency, now])).rows[0]!;
    }
    let result: ChargeResult;
    if (BigInt(ch.amount) === 0n) result = { status: 'succeeded', ref: 'zero-amount', networkTransactionId: null }; // 100% off forever
    else {
      if (await this.isKilled(c.merchant_id)) return false;
      try {
        result = await payments.charge({
          idempotencyKey: ch.idempotency_key, merchantId: c.merchant_id, subscriptionId: c.subscription_id, amount: BigInt(ch.amount),
          currency: sub.currency, vaultToken: sub.vault_token, networkTransactionId: sub.network_transaction_id, initiatedBy: 'merchant', reason: 'recurring',
        });
      } catch {
        result = { status: 'unknown' };
      }
    }
    if (result.status === 'unknown') {
      await this.write(c, { reason: 'charge_outcome_unknown', set: { not_before: new Date(now.getTime() + 10 * 60_000) }, subscription: { access_until: new Date(now.getTime() + ACCESS_BUFFER_MS) } });
      return false;
    }
    if (result.status === 'succeeded') {
      const next = addInterval(period, sub.interval_unit, sub.interval_count, sub.billing_anchor_day);
      const { ref, networkTransactionId } = result;
      return this.write(c, {
        state: 'completed', reason: 'first_charge_succeeded', detail: { ref }, publish: 'renewed',
        set: { charge_attempts: 0, not_before: new Date(now.getTime() + 2 * DAY_MS) },
        subscription: {
          status: 'active', billing_enabled: true, next_charge_at: next, current_period_end: next, access_until: new Date(next.getTime() + ACCESS_BUFFER_MS),
          trial_ends_at: null, pause_mode: null, pause_resumes_at: null,
          ...(networkTransactionId ? { network_transaction_id: networkTransactionId } : {}),
        },
      }, (tx) => tx.query("UPDATE cutover_charges SET status = 'succeeded', provider_ref = $2 WHERE id = $1", [ch.id, ref]));
    }
    const { code, retryable } = result;
    const attempts = c.charge_attempts + 1;
    const wait = RETRY_AFTER_DAYS[attempts - 1];
    const nextTry = retryable && wait !== undefined ? new Date(now.getTime() + wait * DAY_MS) : new Date(period.getTime() + PAYMENT_GRACE_MS);
    await this.write(c, {
      state: 'payment_failed', reason: 'charge_declined', detail: { code, attempt: attempts, retryable }, publish: 'payment_failed',
      set: { charge_attempts: attempts, not_before: nextTry },
      subscription: { status: 'past_due', access_until: new Date(period.getTime() + PAYMENT_GRACE_MS) },
    }, (tx) => tx.query("UPDATE cutover_charges SET status = 'declined', decline_code = $2 WHERE id = $1", [ch.id, code]));
    return false;
  }

  private async retry(c: CutoverRow): Promise<boolean> {
    const now = this.now();
    if (c.not_before && now < c.not_before) return false;
    const period = c.source_paid_through!;
    const last = (await this.deps.pool.query<{ retryable: boolean | null }>(
      "SELECT (detail->>'retryable')::boolean AS retryable FROM cutover_events WHERE cutover_id = $1 AND reason IN ('charge_declined','new_payment_method') ORDER BY id DESC LIMIT 1", [c.id])).rows[0];
    const exhausted = c.charge_attempts >= MAX_CHARGE_ATTEMPTS || last?.retryable === false;
    if (exhausted || now.getTime() >= period.getTime() + PAYMENT_GRACE_MS) {
      return this.write(c, { state: 'lapsed', reason: 'payment_not_recovered', publish: 'ended', subscription: { status: 'expired', access_until: now, billing_enabled: false } });
    }
    return this.write(c, { state: 'armed', reason: 'retry_due', set: { not_before: null } });
  }

  /**
   * Two days after the first charge, then weekly, then every six hours from 31 March: has LS billed this
   * period as well? Webhooks can be lost, and once LS is gone the question can no longer be asked.
   */
  private async verifyAfterCharge(c: CutoverRow): Promise<boolean> {
    const now = this.now();
    if (!c.not_before || now < c.not_before) return false;
    const s = await this.fetchSource(c);
    if (s && overlaps(s, c.source_paid_through!)) return this.flagDuplicate(c, s);
    if (now >= LS_BILLING_CERTAINLY_OVER) {
      // Without an answer from LS on its last day, finance compares this charge with the records downloaded from LS.
      const answered = s !== null || (c.source_checked_at !== null && c.source_checked_at >= LS_LAST_RELIABLE_BILLING);
      await this.write(c, { reason: answered ? 'verified_single_billing' : 'source_gone_check_records', set: { not_before: null } });
      return false;
    }
    const next = !s || now >= LS_LAST_RELIABLE_BILLING ? now.getTime() + 6 * HOUR_MS : Math.min(now.getTime() + 7 * DAY_MS, LS_LAST_RELIABLE_BILLING.getTime());
    await this.write(c, { reason: s ? 'verified_single_billing' : 'source_unreachable', set: { not_before: new Date(next), ...(s ? { source_checked_at: now } : {}) } });
    return false;
  }

  private flagDuplicate(c: CutoverRow, s: SourceSnapshot): Promise<boolean> {
    return this.write(c, {
      state: 'refund_required', reason: 'source_also_billed', detail: { sourcePaidThrough: s.paidThrough!.toISOString(), sourceStatus: s.status },
      set: { not_before: null }, subscription: { billing_enabled: false, next_charge_at: null },
    });
  }

  private async refund(c: CutoverRow): Promise<boolean> {
    const { pool, payments } = this.deps;
    const period = c.source_paid_through!;
    const ch = (await pool.query<{ id: string; idempotency_key: string; provider_ref: string; amount: string; currency: string }>(
      `UPDATE cutover_charges SET status = 'refund_pending' WHERE cutover_id = $1 AND period_start = $2 AND status IN ('succeeded','refund_pending')
       RETURNING id, idempotency_key, provider_ref, amount::text, currency`, [c.id, period])).rows[0];
    if (ch && BigInt(ch.amount) > 0n) {
      let outcome: 'succeeded' | 'unknown';
      try {
        outcome = await payments.refund({ idempotencyKey: `${ch.idempotency_key}:refund`, ref: ch.provider_ref, amount: BigInt(ch.amount), currency: ch.currency, reason: 'duplicate' });
      } catch { outcome = 'unknown'; }
      if (outcome === 'unknown') {
        await this.write(c, { reason: 'refund_outcome_unknown', set: { not_before: new Date(this.now().getTime() + 10 * 60_000) } });
        return false;
      }
    }
    const s = await this.fetchSource(c);
    if (!s?.paidThrough) {
      await this.write(c, { reason: 'source_unreachable', set: { not_before: new Date(this.now().getTime() + HOUR_MS) } });
      return false;
    }
    const stillLive = s.status !== 'cancelled' && s.status !== 'expired';
    return this.write(c, {
      // If LS is live again the source must be cancelled afresh; otherwise wait for the later date.
      state: stillLive ? 'cancelling_source' : 'armed', reason: 'duplicate_refunded', publish: 'moved',
      set: { source_paid_through: s.paidThrough, charge_attempts: 0, not_before: stillLive ? null : s.paidThrough },
      subscription: { current_period_end: s.paidThrough, access_until: new Date(s.paidThrough.getTime() + ACCESS_BUFFER_MS) },
    }, (tx) => (ch ? tx.query("UPDATE cutover_charges SET status = 'refunded' WHERE id = $1", [ch.id]) : Promise.resolve()));
  }

  /** Called by the webhook processor: LS says something changed, so look at LS, not at the event. */
  async onSourceChanged(id: string): Promise<CutoverState> {
    const c = await this.claim(id);
    try {
      const s = await this.fetchSource(c);
      if (!s) throw new LsUnavailableError('subscription refresh', null); // event stays queued
      const ended = s.status === 'cancelled' || s.status === 'expired';
      switch (c.state) {
        case 'pending': case 'awaiting_reauth': case 'ready': case 'blocked':
          if (c.block_reason?.startsWith('engine:')) break; // held for an operator
          if (ended) {
            await this.write(c, { state: 'buyer_cancelled', reason: `source_${s.status}`, publish: 'ended', subscription: { status: 'cancelled', access_until: s.paidThrough } });
          } else if (s.paidThrough && s.paidThrough.getTime() !== c.source_paid_through?.getTime()) {
            await this.write(c, { reason: 'source_period_changed', set: { source_paid_through: s.paidThrough }, subscription: { current_period_end: s.paidThrough, access_until: new Date(s.paidThrough.getTime() + REAUTH_GRACE_MS) } });
          }
          break;
        case 'armed':
          if (!ended) await this.write(c, { state: 'blocked', reason: 'resumed_in_source', set: { block_reason: 'engine:resumed_in_source' } });
          else if (s.paidThrough && s.paidThrough > c.source_paid_through!) {
            // A renewal that was already in flight when the cancel arrived.
            await this.write(c, {
              reason: 'late_source_renewal', detail: { from: c.source_paid_through!.toISOString(), to: s.paidThrough.toISOString() },
              set: { source_paid_through: s.paidThrough, not_before: s.paidThrough },
              subscription: { current_period_end: s.paidThrough, access_until: new Date(s.paidThrough.getTime() + ACCESS_BUFFER_MS) },
            });
          }
          break;
        case 'charging': throw new CutoverBusyError(); // outcome pending: decide once the charge is settled
        case 'completed': if (overlaps(s, c.source_paid_through!)) await this.flagDuplicate(c, s); break;
        case 'payment_failed':
          if (overlaps(s, c.source_paid_through!)) {
            await this.write(c, {
              state: ended ? 'armed' : 'blocked', reason: 'late_source_renewal',
              set: { source_paid_through: s.paidThrough, not_before: s.paidThrough, charge_attempts: 0, ...(ended ? {} : { block_reason: 'engine:resumed_in_source' }) },
              subscription: { status: 'active', current_period_end: s.paidThrough, access_until: new Date(s.paidThrough!.getTime() + ACCESS_BUFFER_MS) },
            });
          }
          break;
        default: break;
      }
      return (await this.load(id)).state;
    } finally {
      await this.release(id);
    }
  }

  /** Hands billing back to LS. Possible only while LS still accepts it and will still bill the renewal. */
  async rollback(id: string, reason: string): Promise<void> {
    const c = await this.claim(id);
    try {
      const now = this.now();
      if (c.state !== 'armed' && c.state !== 'cancelling_source') throw new Error(`cannot roll back from ${c.state}`);
      if (now.getTime() >= c.source_paid_through!.getTime() - HOUR_MS) throw new Error('too late: the paid period is ending');
      if (c.source_paid_through! >= LS_LAST_RELIABLE_BILLING) throw new Error('LS will not bill this renewal: rolling back would lose the subscriber');
      // Off before on: with Mochi disarmed first, a crash in between leaves no biller, never two.
      await this.write(c, { state: 'blocked', reason: `rollback_started: ${reason}`, set: { block_reason: 'engine:rollback_in_progress' } });
      const s = snapshot(await this.deps.client.resumeSubscription(c.source_subscription_id));
      if (s.status === 'cancelled' || s.status === 'expired') throw new Error('LS did not resume the subscription');
      await this.write(await this.load(id), {
        state: 'rolled_back', reason, publish: 'rolled_back',
        set: { block_reason: null, source_cancel_sent_at: null, source_cancel_confirmed_at: null }, subscription: { status: 'imported' },
      });
    } finally {
      await this.release(id);
    }
  }

  /**
   * For a cutover held because LS could no longer be asked. A person has checked the downloaded LS records
   * and confirms that LS did not bill past `source_paid_through`. The usual checks before a charge still run.
   */
  async confirmSourceStopped(id: string, by: string, note: string): Promise<void> {
    const c = await this.claim(id);
    try {
      if (c.block_reason !== 'engine:source_state_unverifiable') throw new Error('not held for an unverifiable source');
      if (this.now() < LS_BILLING_CERTAINLY_OVER) throw new Error('LS may still bill');
      await this.write(c, {
        state: 'armed', reason: 'source_checked_by_operator', detail: { by, note },
        set: { source_cancel_confirmed_at: this.now(), not_before: c.source_paid_through }, subscription: { status: 'active' },
      });
    } finally {
      await this.release(id);
    }
  }

  /** The buyer declines the move: the subscription ends with the period already paid, as LS does for its own migration. */
  async optOut(id: string): Promise<void> {
    const c = await this.claim(id);
    try {
      if (!['pending', 'awaiting_reauth', 'ready', 'cancelling_source', 'armed', 'blocked'].includes(c.state)) throw new Error(`cannot opt out from ${c.state}`);
      // Recorded first: whatever happens to the LS call, Mochi will not charge.
      await this.write(c, { state: 'opted_out', reason: 'buyer_opted_out', publish: 'ended', set: { not_before: null }, subscription: { status: 'cancelled', access_until: c.source_paid_through } });
      await this.finishOptOut(c);
    } finally {
      await this.release(id);
    }
  }

  /** Keeps trying until LS confirms, so a buyer who opted out is not renewed there either. */
  private async finishOptOut(c: CutoverRow): Promise<boolean> {
    const now = this.now();
    if (c.source_cancel_confirmed_at !== null) return false;
    if (now < LS_BILLING_CERTAINLY_OVER) {
      let ended = false;
      try {
        const s = await this.fetchSource(c);
        const after = s && s.status !== 'cancelled' && s.status !== 'expired' ? snapshot(await this.deps.client.cancelSubscription(c.source_subscription_id)) : s;
        ended = after?.status === 'cancelled' || after?.status === 'expired';
      } catch (err) {
        if (!(err instanceof LsUnavailableError || err instanceof LsApiError)) throw err;
      }
      if (!ended) {
        await this.write(c, { state: 'opted_out', reason: 'source_cancel_pending', set: { not_before: new Date(now.getTime() + HOUR_MS) } });
        return false;
      }
    }
    await this.write(c, { state: 'opted_out', reason: 'source_cancel_confirmed', set: { source_cancel_confirmed_at: now, not_before: null } });
    return false;
  }

  /** The paid period and the grace are over and no payment method was added. */
  private async lapseReauth(c: CutoverRow): Promise<boolean> {
    const now = this.now();
    if (!c.source_paid_through || now.getTime() < c.source_paid_through.getTime() + REAUTH_GRACE_MS) return false;
    const s = await this.fetchSource(c);
    if (!s && now < LS_BILLING_CERTAINLY_OVER) {
      await this.write(c, { reason: 'source_unreachable', set: { not_before: new Date(now.getTime() + 6 * HOUR_MS) } });
      return false;
    }
    if (s?.paidThrough && s.paidThrough > c.source_paid_through) {
      await this.write(c, {
        reason: 'source_period_changed', set: { source_paid_through: s.paidThrough, not_before: null },
        subscription: { current_period_end: s.paidThrough, access_until: new Date(s.paidThrough.getTime() + REAUTH_GRACE_MS) },
      });
      return false;
    }
    if (s && (s.status === 'past_due' || s.status === 'unpaid') && now < LS_BILLING_CERTAINLY_OVER) {
      await this.write(c, { reason: `source_${s.status}`, set: { not_before: new Date(now.getTime() + 12 * HOUR_MS) } });
      return false; // LS is still collecting
    }
    return this.write(c, { state: 'lapsed', reason: 'not_reauthorised', publish: 'ended', subscription: { status: 'expired', access_until: now } });
  }

  // ---------------------------------------------------------------- persistence
  private async claim(id: string): Promise<CutoverRow> {
    const now = this.now();
    const { rowCount } = await this.deps.pool.query(
      `UPDATE subscription_cutovers SET lease_owner = $2, lease_expires_at = $3 WHERE id = $1 AND (lease_expires_at IS NULL OR lease_expires_at <= $4)`,
      [id, this.deps.workerId, new Date(now.getTime() + this.leaseMs), now]);
    if (rowCount !== 1) throw new CutoverBusyError();
    return this.load(id);
  }
  private async release(id: string): Promise<void> {
    await this.deps.pool.query('UPDATE subscription_cutovers SET lease_owner = NULL, lease_expires_at = NULL WHERE id = $1 AND lease_owner = $2', [id, this.deps.workerId]);
  }
  private async load(id: string): Promise<CutoverRow> {
    const { rows } = await this.deps.pool.query<CutoverRow>(
      'SELECT c.*, j.released_cohort FROM subscription_cutovers c JOIN migration_jobs j ON j.id = c.job_id WHERE c.id = $1', [id]);
    if (!rows[0]) throw new Error('unknown cutover');
    return rows[0];
  }

  /** Compare-and-set on version: a worker that lost its lease cannot overwrite newer state. */
  private async write(c: CutoverRow, change: Change, also?: (tx: PoolClient) => Promise<unknown>): Promise<boolean> {
    const tx = await this.deps.pool.connect();
    try {
      await tx.query('BEGIN');
      const set: Record<string, unknown> = { ...(change.set ?? {}) };
      if (change.state) {
        set.state = change.state;
        if (change.state !== 'blocked' && !('block_reason' in set)) set.block_reason = null;
      }
      const cols = Object.keys(set);
      const res = await tx.query(
        `UPDATE subscription_cutovers SET version = version + 1, updated_at = now()${cols.map((k, i) => `, ${k} = $${i + 3}`).join('')} WHERE id = $1 AND version = $2`,
        [c.id, c.version, ...Object.values(set)]);
      if (res.rowCount !== 1) throw new CutoverBusyError();
      const sub = Object.entries(change.subscription ?? {});
      if (sub.length) {
        await tx.query(`UPDATE subscriptions SET ${sub.map(([k], i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [c.subscription_id, ...sub.map(([, v]) => v)]);
      }
      await also?.(tx);
      await tx.query('INSERT INTO cutover_events (cutover_id, from_state, to_state, reason, detail, occurred_at) VALUES ($1,$2,$3,$4,$5,$6)',
        [c.id, c.state, change.state ?? c.state, change.reason, JSON.stringify(change.detail ?? {}), this.now()]);
      if (change.publish) {
        await tx.query(
          `INSERT INTO outbox (topic, merchant_id, payload)
           SELECT 'subscription.' || $2, s.merchant_id, jsonb_build_object('subscriptionId', s.id, 'lemonSqueezySubscriptionId', $3::text,
                  'status', s.status, 'accessUntil', s.access_until) FROM subscriptions s WHERE s.id = $1`,
          [c.subscription_id, change.publish, c.source_subscription_id]);
      }
      await tx.query('COMMIT');
      c.version += 1;
      if (change.state) c.state = change.state;
      return true;
    } catch (err) {
      await tx.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      tx.release();
    }
  }
}

/** LS covers time beyond the start of the period Mochi charged for. An hour's tolerance absorbs clock detail. */
function overlaps(s: SourceSnapshot, periodStart: Date): boolean {
  return s.paidThrough !== null && s.paidThrough.getTime() > periodStart.getTime() + HOUR_MS;
}

// ------------------------------------------------------------------ operator controls
export async function engageKillSwitch(pool: Pool, by: string, reason: string, merchantId: string | null = null): Promise<void> {
  await pool.query('INSERT INTO migration_kill_switches (merchant_id, reason, engaged_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [merchantId, reason, by]);
}
export async function releaseKillSwitch(pool: Pool, by: string, merchantId: string | null = null): Promise<void> {
  await pool.query('UPDATE migration_kill_switches SET released_at = now(), released_by = $1 WHERE released_at IS NULL AND merchant_id IS NOT DISTINCT FROM $2', [by, merchantId]);
}

/** Cohort 1 is a canary of up to 25, cohort 2 the next 10%, cohort 3 everyone else; soonest renewals first in each. */
export async function assignCohorts(pool: Pool, jobId: string, canary = 25): Promise<Record<number, number>> {
  const { rows } = await pool.query<{ cohort: number; n: number }>(
    `WITH ranked AS (
       SELECT id, row_number() OVER (ORDER BY source_paid_through, id) AS rn, count(*) OVER () AS total
         FROM subscription_cutovers WHERE job_id = $1 AND state IN ('pending','awaiting_reauth','ready') AND cohort IS NULL),
     placed AS (UPDATE subscription_cutovers c SET cohort = CASE WHEN rn <= LEAST($2, GREATEST(1, ceil(total * 0.01))) THEN 1
                                                                  WHEN rn <= ceil(total * 0.11) THEN 2 ELSE 3 END
                  FROM ranked r WHERE r.id = c.id RETURNING c.cohort)
     SELECT cohort, count(*)::int AS n FROM placed GROUP BY 1`, [jobId, canary]);
  return Object.fromEntries(rows.map((r) => [r.cohort, r.n]));
}
export async function releaseCohort(pool: Pool, jobId: string, cohort: number): Promise<void> {
  await pool.query('UPDATE migration_jobs SET released_cohort = GREATEST(released_cohort, $2) WHERE id = $1', [jobId, cohort]);
}
/** Called when the buyer notice (sequence A) has been accepted by the mail provider. */
export async function markNoticeSent(pool: Pool, cutoverId: string, at: Date): Promise<void> {
  await pool.query('UPDATE subscription_cutovers SET notice_sent_at = $2, not_before = NULL WHERE id = $1 AND notice_sent_at IS NULL', [cutoverId, at]);
}
