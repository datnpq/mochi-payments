import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { DAY_MS, LS_BILLING_CERTAINLY_OVER } from './dates.ts';

export type Queryable = Pick<Pool | PoolClient, 'query'>;

/** Supplies key-encryption keys. In production this is a KMS; the raw KEK never reaches the database. */
export interface KekProvider {
  currentKeyId(): string;
  /** 32 bytes. Must keep returning retired keys until everything they wrapped is purged. */
  key(keyId: string): Buffer;
}

const envelopeSchema = z.object({
  v: z.literal(1), kid: z.string(),
  wiv: z.string(), wct: z.string(), wtag: z.string(),
  iv: z.string(), ct: z.string(), tag: z.string(),
});
export type Envelope = z.infer<typeof envelopeSchema>;

const b64 = (b: Buffer): string => b.toString('base64');
const unb64 = (s: string): Buffer => Buffer.from(s, 'base64');

function gcmEncrypt(key: Buffer, plain: Buffer, aad: string): [Buffer, Buffer, Buffer] {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return [iv, ct, c.getAuthTag()];
}
function gcmDecrypt(key: Buffer, iv: Buffer, ct: Buffer, tag: Buffer, aad: string): Buffer {
  const d = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  d.setAAD(Buffer.from(aad, 'utf8'));
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}

/** Fresh data key per secret, wrapped by the KEK. `context` binds the ciphertext to its row. */
export function seal(kek: KekProvider, plaintext: string, context: string): Envelope {
  const dek = randomBytes(32);
  const kid = kek.currentKeyId();
  const [iv, ct, tag] = gcmEncrypt(dek, Buffer.from(plaintext, 'utf8'), context);
  const [wiv, wct, wtag] = gcmEncrypt(kek.key(kid), dek, `dek:${context}`);
  dek.fill(0);
  return { v: 1, kid, wiv: b64(wiv), wct: b64(wct), wtag: b64(wtag), iv: b64(iv), ct: b64(ct), tag: b64(tag) };
}

export function open(kek: KekProvider, envelope: unknown, context: string): string {
  const e = envelopeSchema.parse(envelope);
  const dek = gcmDecrypt(kek.key(e.kid), unb64(e.wiv), unb64(e.wct), unb64(e.wtag), `dek:${context}`);
  const plain = gcmDecrypt(dek, unb64(e.iv), unb64(e.ct), unb64(e.tag), context);
  dek.fill(0);
  return plain.toString('utf8');
}

export const sha256 = (data: string | Buffer): Buffer => createHash('sha256').update(data).digest();

export type CredentialKind = 'api_key' | 'webhook_secret';
const credentialContext = (jobId: string, kind: CredentialKind): string => `migration:${jobId}:${kind}`;

/** Credentials outlive the import because the cutover still has to cancel in LS; then they are deleted. */
export const CREDENTIAL_PURGE_AFTER = new Date(LS_BILLING_CERTAINLY_OVER.getTime() + 14 * DAY_MS);

export async function storeCredential(
  db: Queryable, kek: KekProvider, jobId: string, kind: CredentialKind, value: string, purgeAfter = CREDENTIAL_PURGE_AFTER,
): Promise<void> {
  const envelope = seal(kek, value, credentialContext(jobId, kind));
  await db.query(
    `INSERT INTO migration_credentials (job_id, kind, envelope, purge_after) VALUES ($1,$2,$3,$4)
     ON CONFLICT (job_id, kind) DO UPDATE SET envelope = EXCLUDED.envelope, purge_after = EXCLUDED.purge_after`,
    [jobId, kind, JSON.stringify(envelope), purgeAfter],
  );
}

export async function loadCredential(db: Queryable, kek: KekProvider, jobId: string, kind: CredentialKind): Promise<string | null> {
  const { rows } = await db.query<{ envelope: unknown }>(
    'SELECT envelope FROM migration_credentials WHERE job_id = $1 AND kind = $2', [jobId, kind],
  );
  return rows[0] ? open(kek, rows[0].envelope, credentialContext(jobId, kind)) : null;
}

/** Deletes credentials of jobs whose cutovers have all ended, and any credential past its purge date. */
export async function purgeCredentials(db: Queryable, now: Date): Promise<number> {
  const { rowCount } = await db.query(
    `DELETE FROM migration_credentials c USING migration_jobs j
      WHERE j.id = c.job_id
        AND (c.purge_after <= $1
             OR j.status = 'cancelled'
             OR (j.status = 'completed' AND EXISTS (SELECT 1 FROM subscription_cutovers s WHERE s.job_id = j.id)
                 AND NOT EXISTS (SELECT 1 FROM subscription_cutovers s WHERE s.job_id = j.id
                   AND s.state NOT IN ('completed','buyer_cancelled','opted_out','lapsed','not_applicable'))))`,
    [now],
  );
  return rowCount ?? 0;
}
