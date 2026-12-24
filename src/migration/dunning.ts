/**
 * Subscriber email scheduling for the migration: notices, re-authorisation reminders, failed payments.
 * Copy: docs/migration/subscriber-emails.md. Every message is re-checked against the live state at send time.
 */
import type { Pool } from 'pg';
import { markNoticeSent, PAYMENT_GRACE_MS, REAUTH_GRACE_MS } from './cutover.ts';
import { DAY_MS, HOUR_MS, LS_CANCEL_FREEZE, LS_LAST_RELIABLE_BILLING } from './dates.ts';
import { sha256 } from './secrets.ts';

export type Template =
  | 'card_move_notice' | 'card_move_reminder'
  | 'reauth_t30' | 'reauth_t14' | 'reauth_t7' | 'reauth_t3' | 'reauth_t1' | 'reauth_expired' | 'reauth_grace'
  | 'payment_failed' | 'payment_retry' | 'payment_last_call' | 'move_complete';
type Kind = 'notice' | 'reminder' | 'final_notice' | 'payment' | 'confirmation';

const KIND: Record<Template, Kind> = {
  card_move_notice: 'notice', card_move_reminder: 'notice',
  reauth_t30: 'notice', reauth_t14: 'reminder', reauth_t7: 'reminder', reauth_t3: 'reminder', reauth_t1: 'final_notice',
  reauth_expired: 'final_notice', reauth_grace: 'final_notice',
  payment_failed: 'payment', payment_retry: 'payment', payment_last_call: 'payment', move_complete: 'confirmation',
};
/** A message is only sent while the subscription is still in one of these states. */
const VALID_STATES: Record<string, readonly string[]> = {
  card: ['ready', 'cancelling_source', 'armed'], reauth: ['awaiting_reauth'], payment: ['payment_failed'], move: ['completed'],
};
const MIN_GAP_MS = 20 * HOUR_MS;
const SEND_FROM_HOUR = 9;
const SEND_UNTIL_HOUR = 20;
const MAX_ATTEMPTS = 5;

export interface Step { template: Template; at: Date }

/**
 * The date the re-authorisation sequence counts down to. A subscription LS will still renew is asked to
 * finish by the internal freeze; one that renews only after LS stops counts down to its own renewal.
 */
export function reauthDeadline(paidThrough: Date): Date {
  return paidThrough >= LS_LAST_RELIABLE_BILLING ? paidThrough : LS_CANCEL_FREEZE;
}

const REAUTH_STEPS: readonly [Template, number][] = [
  ['reauth_t30', 30], ['reauth_t14', 14], ['reauth_t7', 7], ['reauth_t3', 3], ['reauth_t1', 1],
];

/** Late enrolment sends the first email now and drops the steps that have passed or follow within two days. */
export function planReauth(deadline: Date, accessEnds: Date, now: Date): Step[] {
  const steps: Step[] = [];
  const at = (days: number): number => deadline.getTime() - days * DAY_MS;
  if (now < deadline) {
    const first = Math.max(at(30), now.getTime());
    steps.push({ template: 'reauth_t30', at: new Date(first) });
    for (const [template, days] of REAUTH_STEPS.slice(1)) {
      if (at(days) >= first + 2 * DAY_MS) steps.push({ template, at: new Date(at(days)) });
    }
  }
  // These two follow the buyer's actual access, which can outlast the deadline.
  const graceEnds = accessEnds.getTime() + REAUTH_GRACE_MS;
  if (accessEnds.getTime() >= now.getTime()) steps.push({ template: 'reauth_expired', at: accessEnds });
  if (graceEnds - 2 * DAY_MS >= now.getTime()) steps.push({ template: 'reauth_grace', at: new Date(graceEnds - 2 * DAY_MS) });
  return steps;
}

export function planCardNotice(firstCharge: Date, now: Date): Step[] {
  const steps: Step[] = [{ template: 'card_move_notice', at: now }];
  const reminder = firstCharge.getTime() - 3 * DAY_MS;
  if (reminder >= now.getTime() + 5 * DAY_MS) steps.push({ template: 'card_move_reminder', at: new Date(reminder) });
  return steps;
}
export function planPaymentFailed(failedAt: Date, graceEnds: Date): Step[] {
  return [
    { template: 'payment_failed', at: failedAt },
    { template: 'payment_retry', at: new Date(failedAt.getTime() + 5 * DAY_MS) },
    { template: 'payment_last_call', at: new Date(graceEnds.getTime() - 2 * DAY_MS) },
  ];
}

/** Countries with one main zone; others use the most populous one. Unknown countries use the seller's zone. */
const COUNTRY_ZONE: Record<string, string> = {
  VN: 'Asia/Ho_Chi_Minh', TH: 'Asia/Bangkok', ID: 'Asia/Jakarta', IN: 'Asia/Kolkata', PH: 'Asia/Manila', MY: 'Asia/Kuala_Lumpur',
  SG: 'Asia/Singapore', HK: 'Asia/Hong_Kong', TW: 'Asia/Taipei', JP: 'Asia/Tokyo', KR: 'Asia/Seoul', CN: 'Asia/Shanghai',
  AU: 'Australia/Sydney', NZ: 'Pacific/Auckland', AE: 'Asia/Dubai', GB: 'Europe/London', IE: 'Europe/Dublin', DE: 'Europe/Berlin',
  FR: 'Europe/Paris', NL: 'Europe/Amsterdam', ES: 'Europe/Madrid', IT: 'Europe/Rome', PL: 'Europe/Warsaw', SE: 'Europe/Stockholm',
  US: 'America/Chicago', CA: 'America/Toronto', BR: 'America/Sao_Paulo', MX: 'America/Mexico_City',
};
export function resolveTimeZone(explicit: string | null, country: string | null, fallback = 'UTC'): string {
  for (const tz of [explicit, country ? COUNTRY_ZONE[country] : null, fallback]) {
    if (!tz) continue;
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } catch { /* try the next one */ }
  }
  return 'UTC';
}
function localMinutes(at: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(at);
  const n = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  return n('hour') * 60 + n('minute');
}
/** Moves a time into 09:00-20:00 local: forward, or back to the previous evening when `latest` would be missed. */
export function intoSendWindow(at: Date, tz: string, latest?: Date): Date {
  const m = localMinutes(at, tz);
  const from = SEND_FROM_HOUR * 60;
  const until = SEND_UNTIL_HOUR * 60;
  if (m >= from && m < until) return at;
  const forward = new Date(at.getTime() + ((from - m + 1440) % 1440) * 60_000);
  if (!latest || forward <= latest) return adjust(forward, tz, from);
  return adjust(new Date(at.getTime() - ((m - (until - 60) + 1440) % 1440) * 60_000), tz, until - 60);
}
/** Corrects the result when a daylight-saving change lies between the two times. */
function adjust(at: Date, tz: string, wanted: number): Date {
  let diff = wanted - localMinutes(at, tz);
  if (diff > 720) diff -= 1440;
  if (diff < -720) diff += 1440;
  return new Date(at.getTime() + diff * 60_000);
}

/** Queues a sequence. The key contains the anchor date by default, so enrolling twice changes nothing. */
export async function enqueue(pool: Pool, cutoverId: string, steps: readonly Step[], anchor: Date, sellerZone = 'UTC', key = anchor.toISOString().slice(0, 10)): Promise<number> {
  const { rows } = await pool.query<{ country: string | null; time_zone: string | null }>(
    `SELECT cu.country, cu.time_zone FROM subscription_cutovers c JOIN subscriptions s ON s.id = c.subscription_id JOIN customers cu ON cu.id = s.customer_id WHERE c.id = $1`, [cutoverId]);
  if (!rows[0]) throw new Error('unknown cutover');
  const tz = resolveTimeZone(rows[0].time_zone, rows[0].country, sellerZone);
  let n = 0;
  for (const s of steps) {
    const at = intoSendWindow(s.at, tz, s.template === 'reauth_t1' ? anchor : undefined);
    const res = await pool.query(
      'INSERT INTO migration_emails (cutover_id, template, kind, dedupe_key, scheduled_for) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (dedupe_key) DO NOTHING',
      [cutoverId, s.template, KIND[s.template], `${cutoverId}:${s.template}:${key}`, at]);
    n += res.rowCount ?? 0;
  }
  return n;
}

export async function enrolReauth(pool: Pool, cutoverId: string, now: Date, sellerZone?: string): Promise<number> {
  const { rows } = await pool.query<{ source_paid_through: Date | null; subscription_id: string }>(
    "SELECT source_paid_through, subscription_id FROM subscription_cutovers WHERE id = $1 AND state = 'awaiting_reauth'", [cutoverId]);
  const paid = rows[0]?.source_paid_through;
  if (!paid) return 0;
  await pool.query('UPDATE subscriptions SET access_until = $2 WHERE id = $1', [rows[0]!.subscription_id, new Date(paid.getTime() + REAUTH_GRACE_MS)]);
  const deadline = reauthDeadline(paid);
  // While LS still renews, only the reminders can be dated. "Expired" and "grace" wait until the last LS period is known.
  const steps = planReauth(deadline, paid, now).filter((s) => paid >= LS_LAST_RELIABLE_BILLING || !['reauth_expired', 'reauth_grace'].includes(s.template));
  return enqueue(pool, cutoverId, steps, deadline, sellerZone);
}

/** Puts every subscription of the released cohorts on the sequence its state calls for. Run hourly; repeating it is harmless. */
export async function enrolDue(pool: Pool, jobId: string, now: Date): Promise<number> {
  const { rows } = await pool.query<{ id: string; state: string; source_paid_through: Date; notice_sent_at: Date | null; notices: number; pending: boolean; country: string }>(
    `SELECT c.id, c.state, c.source_paid_through, c.notice_sent_at, m.country,
            (SELECT count(*)::int FROM migration_emails e WHERE e.cutover_id = c.id AND e.template = 'card_move_notice') AS notices,
            EXISTS (SELECT 1 FROM migration_emails e WHERE e.cutover_id = c.id AND e.template = 'card_move_notice'
                      AND (e.status IN ('scheduled','sending','failed') OR e.stop_reason = 'suppressed')) AS pending
       FROM subscription_cutovers c JOIN migration_jobs j ON j.id = c.job_id JOIN merchants m ON m.id = c.merchant_id
      WHERE c.job_id = $1 AND c.cohort <= j.released_cohort AND c.source_paid_through IS NOT NULL
        AND (c.state IN ('awaiting_reauth','payment_failed','completed') OR (c.state = 'ready' AND c.route = 'auto'))`, [jobId]);
  let n = 0;
  for (const c of rows) {
    const zone = resolveTimeZone(null, c.country);
    if (c.state === 'awaiting_reauth') n += await enrolReauth(pool, c.id, now, zone);
    else if (c.state === 'payment_failed') {
      n += await enqueue(pool, c.id, planPaymentFailed(now, new Date(c.source_paid_through.getTime() + PAYMENT_GRACE_MS)), c.source_paid_through, zone);
    } else if (c.state === 'completed') n += await enqueue(pool, c.id, [{ template: 'move_complete', at: now }], c.source_paid_through, zone);
    else if (c.notice_sent_at === null && !c.pending) {
      // Numbered, because a changed amount needs a new notice even when the date is the same.
      n += await enqueue(pool, c.id, planCardNotice(c.source_paid_through, now), c.source_paid_through, zone, `n${c.notices + 1}`);
    }
  }
  return n;
}

/** `idempotencyKey` must stop the provider from sending the same message twice. */
export interface Mailer {
  send(msg: { idempotencyKey: string; template: Template; cutoverId: string; to: string }): Promise<{ ref: string }>;
}
export const suppressionHash = (email: string): Buffer => sha256(email.trim().toLowerCase());

export async function suppress(
  pool: Pool, merchantId: string, email: string, scope: 'all' | 'marketing' | 'reminders', reason: 'hard_bounce' | 'complaint' | 'unsubscribe' | 'manual',
): Promise<void> {
  await pool.query('INSERT INTO email_suppressions (merchant_id, email_hash, scope, reason) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [merchantId, suppressionHash(email), scope, reason]);
}

interface DueRow {
  id: string; cutover_id: string; template: Template; kind: Kind; attempts: number; email: string; country: string | null; time_zone: string | null;
  state: string; merchant_id: string; scopes: string[]; killed: boolean; newer: boolean; last_sent: Date | null;
}

export async function dispatchDue(pool: Pool, mailer: Mailer, now: Date, limit = 100, sellerZone = 'UTC'): Promise<{ sent: number; stopped: number; deferred: number }> {
  const out = { sent: 0, stopped: 0, deferred: 0 };
  const seen: string[] = [];
  while (out.sent + out.stopped + out.deferred < limit) {
    // Claiming pushes the row 15 minutes ahead: if this process dies, another one repeats it with the same key.
    const claimed = (await pool.query<{ id: string }>(
      `UPDATE migration_emails SET status = 'sending', attempts = attempts + 1, scheduled_for = $2
        WHERE id = (SELECT id FROM migration_emails WHERE status IN ('scheduled','sending') AND scheduled_for <= $1 AND NOT (id = ANY($3::uuid[]))
                     ORDER BY scheduled_for, id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id`,
      [now, new Date(now.getTime() + 15 * 60_000), seen])).rows[0];
    if (!claimed) break;
    seen.push(claimed.id);
    const m = (await pool.query<DueRow>(
      `SELECT e.id, e.cutover_id, e.template, e.kind, e.attempts, cu.email, cu.country, cu.time_zone, c.state, c.merchant_id,
              ARRAY(SELECT scope FROM email_suppressions s WHERE s.merchant_id = c.merchant_id AND s.email_hash = sha256(convert_to(lower(cu.email),'UTF8'))) AS scopes,
              EXISTS (SELECT 1 FROM migration_kill_switches k WHERE k.released_at IS NULL AND (k.merchant_id IS NULL OR k.merchant_id = c.merchant_id)) AS killed,
              EXISTS (SELECT 1 FROM migration_emails n WHERE n.cutover_id = e.cutover_id AND n.id <> e.id AND n.status IN ('scheduled','sending')
                        AND n.scheduled_for <= $2 AND split_part(n.template,'_',1) = split_part(e.template,'_',1) AND n.id <> ALL($3::uuid[])) AS newer,
              (SELECT max(sent_at) FROM migration_emails l WHERE l.cutover_id = e.cutover_id) AS last_sent
         FROM migration_emails e JOIN subscription_cutovers c ON c.id = e.cutover_id JOIN subscriptions s ON s.id = c.subscription_id JOIN customers cu ON cu.id = s.customer_id
        WHERE e.id = $1`, [claimed.id, now, seen])).rows[0]!;

    const stop = stopReason(m);
    if (stop) {
      await pool.query("UPDATE migration_emails SET status = 'stopped', stop_reason = $2 WHERE id = $1", [m.id, stop]);
      out.stopped += 1;
      continue;
    }
    const tz = resolveTimeZone(m.time_zone, m.country, sellerZone);
    const window = intoSendWindow(now, tz);
    const gap = m.kind === 'reminder' && m.last_sent ? new Date(m.last_sent.getTime() + MIN_GAP_MS) : now;
    const next = m.killed ? new Date(now.getTime() + HOUR_MS) : new Date(Math.max(window.getTime(), gap.getTime()));
    if (next > now) {
      await pool.query("UPDATE migration_emails SET status = 'scheduled', attempts = attempts - 1, scheduled_for = $2 WHERE id = $1", [m.id, next]);
      out.deferred += 1;
      continue;
    }
    try {
      const { ref } = await mailer.send({ idempotencyKey: m.id, template: m.template, cutoverId: m.cutover_id, to: m.email });
      await pool.query("UPDATE migration_emails SET status = 'sent', sent_at = $2, provider_ref = $3 WHERE id = $1", [m.id, now, ref]);
      if (m.template === 'card_move_notice') await markNoticeSent(pool, m.cutover_id, now); // starts the 14 days
      out.sent += 1;
    } catch {
      await pool.query(
        `UPDATE migration_emails SET status = CASE WHEN attempts >= $2 THEN 'failed' ELSE 'scheduled' END, scheduled_for = $3 WHERE id = $1`,
        [m.id, MAX_ATTEMPTS, new Date(now.getTime() + 15 * 60_000 * 2 ** (m.attempts - 1))]);
      out.deferred += 1;
    }
  }
  return out;
}

function stopReason(m: DueRow): string | null {
  const family = m.template.split('_')[0]!;
  if (!VALID_STATES[family]!.includes(m.state)) return `state_${m.state}`; // converted, cancelled, opted out, moved on
  if (m.scopes.includes('all')) return 'suppressed';
  // Opting out of reminders does not hide the fact that the service is about to end.
  if (m.kind === 'reminder' && m.scopes.includes('reminders')) return 'reminders_unsubscribed';
  // After an outage only the latest due message goes out. The card notice always does: it starts the notice period.
  if (m.newer && m.template !== 'card_move_notice') return 'superseded';
  return null;
}
