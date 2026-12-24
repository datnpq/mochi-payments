/**
 * Lemon Squeezy webhooks during the migration.
 *
 * LS retries a failed delivery only twice (after 5 s and 25 s), sends no event id and promises no
 * order. So events are used as a signal to re-read the subscription, never as the source of truth,
 * and the cutover engine re-reads LS before every charge whether or not an event arrived.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';
import { z } from 'zod';
import { CutoverBusyError, type CutoverEngine } from './cutover.ts';
import { normaliseEmail } from './mappers.ts';
import { loadCredential, sha256, type KekProvider } from './secrets.ts';

const MAX_BODY_BYTES = 256 * 1024;

/** X-Signature is the hex HMAC-SHA256 of the raw request body. */
export function verifySignature(rawBody: Buffer, header: string | undefined, secret: string): boolean {
  if (!header || !/^[0-9a-f]{64}$/i.test(header)) return false;
  return timingSafeEqual(createHmac('sha256', secret).update(rawBody).digest(), Buffer.from(header, 'hex'));
}

const bodySchema = z.looseObject({
  meta: z.looseObject({ event_name: z.string().min(1).max(100) }),
  data: z.looseObject({ type: z.string(), id: z.union([z.string(), z.number()]).transform(String), attributes: z.record(z.string(), z.unknown()) }),
});
/** Names, addresses, card digits and signed URLs are not kept. */
const KEEP = ['store_id', 'status', 'billing_reason', 'renews_at', 'ends_at', 'variant_id', 'subscription_id', 'created_at', 'updated_at'];

export interface WebhookResponse { status: 200 | 400 | 401 | 413; duplicate?: boolean }

/** `rawBody` must be the bytes as received: parsing and re-serialising breaks the signature. */
export async function receiveWebhook(
  pool: Pool, kek: KekProvider, req: { jobId: string; rawBody: Buffer; signature: string | undefined }, now: Date,
): Promise<WebhookResponse> {
  if (req.rawBody.length > MAX_BODY_BYTES) return { status: 413 };
  if (!z.uuid().safeParse(req.jobId).success) return { status: 401 };
  const secret = await loadCredential(pool, kek, req.jobId, 'webhook_secret');
  if (!secret || !verifySignature(req.rawBody, req.signature, secret)) return { status: 401 };
  let json: unknown;
  try { json = JSON.parse(req.rawBody.toString('utf8')); } catch { return { status: 400 }; }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return { status: 400 };
  const { meta, data } = parsed.data; // the event name comes from the signed body, not from the unsigned X-Event-Name header
  const subscriptionId = data.type === 'subscriptions' ? data.id
    : data.type === 'subscription-invoices' && data.attributes.subscription_id != null ? String(data.attributes.subscription_id) : null;
  const attributes: Record<string, unknown> = Object.fromEntries(KEEP.filter((k) => k in data.attributes).map((k) => [k, data.attributes[k]]));
  if (data.type === 'customers' && typeof data.attributes.email === 'string') attributes.email_hash = sha256(normaliseEmail(data.attributes.email)).toString('hex');
  const res = await pool.query(
    `INSERT INTO source_webhook_events (job_id, event_name, resource_type, resource_id, source_subscription_id, body_sha256, attributes, received_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (job_id, event_name, body_sha256) DO NOTHING`,
    [req.jobId, meta.event_name, data.type, data.id, subscriptionId, sha256(req.rawBody), JSON.stringify(attributes), now]);
  return { status: 200, duplicate: res.rowCount === 0 };
}

interface EventRow { id: string; job_id: string; event_name: string; source_subscription_id: string | null; attributes: Record<string, unknown> }

/** Works through stored events. An event that cannot be handled stays queued, which also holds back the charge. */
export async function processWebhooks(pool: Pool, engine: CutoverEngine, now: Date, limit = 100): Promise<{ processed: number; deferred: number }> {
  const { rows } = await pool.query<EventRow>(
    'SELECT id, job_id, event_name, source_subscription_id, attributes FROM source_webhook_events WHERE processed_at IS NULL ORDER BY received_at, id LIMIT $1', [limit]);
  let processed = 0;
  let deferred = 0;
  for (const e of rows) {
    try {
      const note = await handle(pool, engine, e);
      await pool.query('UPDATE source_webhook_events SET processed_at = $2, last_error = $3 WHERE id = $1', [e.id, now, note]);
      processed += 1;
    } catch (err) {
      const reason = err instanceof CutoverBusyError ? 'busy' : err instanceof Error ? err.message.slice(0, 300) : 'unknown';
      await pool.query('UPDATE source_webhook_events SET attempts = attempts + 1, last_error = $2 WHERE id = $1', [e.id, reason]);
      deferred += 1;
    }
  }
  return { processed, deferred };
}

async function handle(pool: Pool, engine: CutoverEngine, e: EventRow): Promise<string | null> {
  if (e.event_name === 'customer_updated') {
    // An unsubscribe in LS is honoured at once. The opposite is never inferred from an event.
    if (typeof e.attributes.email_hash === 'string' && ['unsubscribed', 'archived'].includes(String(e.attributes.status))) {
      await pool.query(
        `UPDATE customers SET marketing_consent = 'unsubscribed' FROM migration_jobs j
          WHERE j.id = $1 AND customers.merchant_id = j.merchant_id AND sha256(convert_to(lower(customers.email),'UTF8')) = decode($2,'hex')`,
        [e.job_id, e.attributes.email_hash]);
    }
    return null;
  }
  if (!e.source_subscription_id) return 'ignored';
  const { rows } = await pool.query<{ id: string }>(
    'SELECT id FROM subscription_cutovers WHERE job_id = $1 AND source_subscription_id = $2', [e.job_id, e.source_subscription_id]);
  if (!rows[0]) return 'unknown_subscription: run a delta import';
  await engine.onSourceChanged(rows[0].id);
  return null;
}
