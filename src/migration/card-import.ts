/**
 * Links subscriptions to cards that a PCI DSS Level 1 vault or acquirer has already imported.
 *
 * This service never receives the card export. The export goes from Stripe to the vault, encrypted to
 * the vault's key; the vault returns a manifest of tokens. A manifest that contains anything shaped
 * like a card number is refused whole, before it is parsed, stored or logged.
 */
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { classifyCard } from './classifier.ts';
import { DAY_MS, EXPORT_TTL_DAYS } from './dates.ts';
import { normaliseEmail } from './mappers.ts';
import { sha256 } from './secrets.ts';

export class PanDetectedError extends Error {
  constructor(readonly line: number) {
    super(`Card number detected on line ${line}: manifest refused. Purge the file at its source and open a PCI incident.`);
    this.name = 'PanDetectedError';
  }
}

export function luhnValid(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let d = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return digits.length > 0 && sum % 10 === 0;
}
/** True for 13 to 19 digits, optionally grouped by spaces or dashes, that pass the Luhn check. */
export function containsPan(text: string): boolean {
  for (const m of text.matchAll(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g)) {
    if (luhnValid(m[0].replace(/[ -]/g, ''))) return true;
  }
  return false;
}

/** Unknown keys are refused: a `number` or `cvc` column must fail, not be ignored. */
const rowSchema = z.strictObject({
  source_customer_ref: z.string().min(1).max(200),
  email: z.string().min(3).max(320),
  vault_token: z.string().min(8).max(200).regex(/[A-Za-z]/, 'token must not be purely numeric'),
  brand: z.string().min(1).max(30).transform((s) => s.toLowerCase()),
  last4: z.string().regex(/^\d{4}$/),
  exp_month: z.number().int().min(1).max(12),
  exp_year: z.number().int().min(2000).max(2100),
  issuer_country: z.string().regex(/^[A-Z]{2}$/).nullable(),
  wallet: z.enum(['apple_pay', 'google_pay', 'link']).nullable(),
  network_transaction_id: z.string().regex(/^[A-Za-z0-9]{9,15}$/).nullable(),
});
export type ManifestRow = z.output<typeof rowSchema>;

/** One JSON object per line. */
export function parseManifest(content: string): ManifestRow[] {
  const lines = content.split('\n');
  const rows: ManifestRow[] = [];
  for (const [i, line] of lines.entries()) {
    if (line.trim() === '') continue;
    // A Visa transaction id has 15 digits and passes Luhn one time in ten, so that one field is
    // removed before scanning and checked on its own terms below.
    if (containsPan(line.replace(/"network_transaction_id"\s*:\s*"[A-Za-z0-9]{9,15}"/, ''))) throw new PanDetectedError(i + 1);
    let json: unknown;
    try { json = JSON.parse(line); } catch { throw new Error(`Line ${i + 1} is not valid JSON`); }
    const parsed = rowSchema.safeParse(json);
    if (!parsed.success) {
      throw new Error(`Line ${i + 1}: ${parsed.error.issues.map((x) => `${x.path.join('.') || '(row)'} ${x.code}`).join(', ')}`);
    }
    const nti = parsed.data.network_transaction_id;
    if (nti && /^3[47]\d{13}$/.test(nti) && parsed.data.brand === 'amex' && luhnValid(nti)) throw new PanDetectedError(i + 1);
    rows.push(parsed.data);
  }
  return rows;
}

export interface LinkReport {
  imported: number;
  ready: number;
  reauth: Record<string, number>;
  held: Record<string, number>;
  unmatched: string[];
}

export async function ingestManifest(
  pool: Pool, input: { jobId: string; vaultProvider: string; exportReadyAt: Date; content: string; unmatchedToReauth?: boolean }, now: Date,
): Promise<LinkReport> {
  const rows = parseManifest(input.content);
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    const job = (await tx.query<{ merchant_id: string }>('SELECT merchant_id FROM migration_jobs WHERE id = $1 FOR UPDATE', [input.jobId])).rows[0];
    if (!job) throw new Error('unknown job');
    const batch = (await tx.query<{ id: string }>(
      `INSERT INTO card_import_batches (merchant_id, job_id, vault_provider, file_sha256, export_ready_at, export_expires_at, row_count)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (job_id, file_sha256) DO UPDATE SET row_count = EXCLUDED.row_count RETURNING id`,
      [job.merchant_id, input.jobId, input.vaultProvider, sha256(input.content), input.exportReadyAt,
        new Date(input.exportReadyAt.getTime() + EXPORT_TTL_DAYS * DAY_MS), rows.length])).rows[0]!;
    let imported = 0;
    for (const r of rows) {
      const res = await tx.query<{ inserted: boolean }>(
        `INSERT INTO imported_cards (batch_id, job_id, source_customer_ref, email, vault_token, brand, last4, exp_month, exp_year, issuer_country, wallet, network_transaction_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) 
         -- A corrected manifest may add facts to a token already known (issuer country, network transaction id).
         ON CONFLICT (job_id, vault_token) DO UPDATE SET batch_id = EXCLUDED.batch_id, email = EXCLUDED.email, brand = EXCLUDED.brand, last4 = EXCLUDED.last4,
           exp_month = EXCLUDED.exp_month, exp_year = EXCLUDED.exp_year, issuer_country = EXCLUDED.issuer_country, wallet = EXCLUDED.wallet,
           network_transaction_id = EXCLUDED.network_transaction_id
         RETURNING (xmax = 0) AS inserted`,
        [batch.id, input.jobId, r.source_customer_ref, normaliseEmail(r.email), r.vault_token, r.brand, r.last4, r.exp_month, r.exp_year,
          r.issuer_country, r.wallet, r.network_transaction_id]);
      if (res.rows[0]?.inserted) imported += 1;
    }
    const report = await linkCards(tx, input.jobId, input.unmatchedToReauth ?? false);
    report.imported = imported;
    await tx.query('UPDATE card_import_batches SET report = $2 WHERE id = $1', [batch.id, JSON.stringify({ ...report, linkedAt: now.toISOString() })]);
    await tx.query('COMMIT');
    return report;
  } catch (err) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    tx.release();
  }
}

/**
 * LS does not expose the Stripe customer id, so cards are matched on email + brand + last four.
 * Two different cards for one subscription are never guessed between.
 */
async function linkCards(tx: PoolClient, jobId: string, unmatchedToReauth: boolean): Promise<LinkReport> {
  const report: LinkReport = { imported: 0, ready: 0, reauth: {}, held: {}, unmatched: [] };
  const { rows: cuts } = await tx.query<{
    id: string; subscription_id: string; source_subscription_id: string; source_paid_through: Date; email: string; brand: string; last4: string;
  }>(
    `SELECT c.id, c.subscription_id, c.source_subscription_id, c.source_paid_through, cu.email, c.source_card_brand AS brand, c.source_card_last4 AS last4
       FROM subscription_cutovers c JOIN subscriptions s ON s.id = c.subscription_id JOIN customers cu ON cu.id = s.customer_id
      WHERE c.job_id = $1 AND ((c.state = 'pending' AND c.route = 'auto')
             OR (c.state = 'blocked' AND c.block_reason IN ('engine:issuer_country_unknown','engine:several_cards_match'))) ORDER BY c.id FOR UPDATE OF c`, [jobId]);
  for (const c of cuts) {
    const { rows: cards } = await tx.query<{
      vault_token: string; brand: string; exp_month: number; exp_year: number; issuer_country: string | null;
      wallet: 'apple_pay' | 'google_pay' | 'link' | null; network_transaction_id: string | null;
    }>('SELECT * FROM imported_cards WHERE job_id = $1 AND lower(email) = lower($2) AND brand = $3 AND last4 = $4', [jobId, c.email, c.brand, c.last4]);
    let route: 'auto' | 'reauth' | 'hold';
    let reasons: string[];
    const card = cards[0];
    if (!card) {
      report.unmatched.push(c.source_subscription_id);
      if (!unmatchedToReauth) continue;
      [route, reasons] = ['reauth', ['card_not_in_export']];
    } else if (cards.length > 1) {
      [route, reasons] = ['hold', ['several_cards_match']];
    } else {
      const cls = classifyCard({
        brand: card.brand, expMonth: card.exp_month, expYear: card.exp_year, issuerCountry: card.issuer_country,
        wallet: card.wallet, networkTransactionId: card.network_transaction_id,
      }, c.source_paid_through);
      [route, reasons] = [cls.route as 'auto' | 'reauth' | 'hold', cls.reasons];
    }
    if (route === 'auto' && card) {
      await tx.query(`UPDATE subscriptions SET vault_token = $2, network_transaction_id = $3, payment_method_source = 'imported_card' WHERE id = $1`,
        [c.subscription_id, card.vault_token, card.network_transaction_id]);
      report.ready += 1;
    } else {
      const bucket = route === 'reauth' ? report.reauth : report.held;
      for (const r of reasons) bucket[r] = (bucket[r] ?? 0) + 1;
    }
    const state = { auto: 'ready', reauth: 'awaiting_reauth', hold: 'blocked' }[route];
    await tx.query(
      `UPDATE subscription_cutovers SET route = $2, route_reasons = $3, state = $4, block_reason = $5, version = version + 1, updated_at = now() WHERE id = $1`,
      [c.id, route, JSON.stringify(reasons), state, route === 'hold' ? `engine:${reasons.join(',')}` : null]);
  }
  return report;
}
