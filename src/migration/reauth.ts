/** One-time links with which a buyer adds a payment method. Only the SHA-256 of a token is stored. */
import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { sha256 } from './secrets.ts';

/** Issues a link token. Earlier tokens stay valid until their own expiry: links in older emails must keep working. */
export async function issueReauthToken(pool: Pool, cutoverId: string, expiresAt: Date): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await pool.query('INSERT INTO reauth_tokens (token_hash, cutover_id, expires_at) VALUES ($1,$2,$3)', [sha256(token), cutoverId, expiresAt]);
  return token;
}

/** For rendering the page. Opening a link changes nothing, because mail scanners open links too. */
export async function lookupReauthToken(pool: Pool, token: string, now: Date): Promise<{ cutoverId: string } | null> {
  const { rows } = await pool.query<{ cutover_id: string }>(
    'SELECT cutover_id FROM reauth_tokens WHERE token_hash = $1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > $2', [sha256(token), now]);
  return rows[0] ? { cutoverId: rows[0].cutover_id } : null;
}

export type ReauthOutcome = 'ready' | 'retrying_payment' | 'invalid_token' | 'not_needed';

/**
 * Call after the hosted card form has stored the card and completed 3-D Secure (a customer-initiated
 * set-up with stored-credential consent). `networkTransactionId` comes from that set-up.
 */
export async function completeReauth(
  pool: Pool, input: { token: string; vaultToken: string; networkTransactionId: string | null; consentVersion: string }, now: Date,
): Promise<ReauthOutcome> {
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    const used = (await tx.query<{ cutover_id: string }>(
      `UPDATE reauth_tokens SET used_at = $2, consent_version = $3
        WHERE token_hash = $1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > $2 RETURNING cutover_id`,
      [sha256(input.token), now, input.consentVersion])).rows[0];
    if (!used) {
      await tx.query('ROLLBACK');
      return 'invalid_token';
    }
    const c = (await tx.query<{ state: string; subscription_id: string }>(
      'SELECT state, subscription_id FROM subscription_cutovers WHERE id = $1 FOR UPDATE', [used.cutover_id])).rows[0]!;
    const outcome: ReauthOutcome = c.state === 'awaiting_reauth' ? 'ready' : c.state === 'payment_failed' ? 'retrying_payment' : 'not_needed';
    if (outcome !== 'not_needed') {
      await tx.query(
        `UPDATE subscriptions SET vault_token = $2, network_transaction_id = $3, payment_method_source = 'reauthorised' WHERE id = $1`,
        [c.subscription_id, input.vaultToken, input.networkTransactionId]);
      await tx.query(
        `UPDATE subscription_cutovers SET state = CASE WHEN state = 'awaiting_reauth' THEN 'ready' ELSE state END, not_before = NULL, charge_attempts = 0,
                version = version + 1, updated_at = now() WHERE id = $1`, [used.cutover_id]);
      await tx.query(
        `INSERT INTO cutover_events (cutover_id, from_state, to_state, reason, detail, occurred_at) VALUES ($1,$2,$3,'new_payment_method','{"retryable":true}',$4)`,
        [used.cutover_id, c.state, outcome === 'ready' ? 'ready' : c.state, now]);
      await tx.query('UPDATE reauth_tokens SET revoked_at = $2 WHERE cutover_id = $1 AND used_at IS NULL AND revoked_at IS NULL', [used.cutover_id, now]);
    }
    await tx.query('COMMIT');
    return outcome;
  } catch (err) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    tx.release();
  }
}
