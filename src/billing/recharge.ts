import { createHash } from 'node:crypto';
import type pg from 'pg';
import { one, withTx, type Tx } from '../db/pool.ts';
import type { Currency } from '../ledger/money.ts';
import { emit } from '../ledger/post.ts';
import { lockWallet, topUp } from './wallet.ts';

const HOUR = 3_600_000;
/** Wait after the first and second soft decline. The third pauses auto-recharge until the buyer acts. */
export const BACKOFF_MS = [1 * HOUR, 24 * HOUR] as const;
const ACTION_WINDOW_MS = 24 * HOUR;

export interface RechargeConsent {
  walletId: string;
  termsVersion: string;
  /** Exact text the buyer accepted; only its hash is stored here. */
  termsText: string;
  thresholdPico: bigint;
  creditsPico: bigint;
  /** Total charged each time, tax included. */
  chargeMinor: bigint;
  currency: Currency;
  monthlyCapMinor: bigint;
  /** Vault token of a card stored with buyer authentication for merchant-initiated use. */
  paymentMethodRef: string;
  ip: string;
  userAgent: string;
  now: Date;
}

/** Records consent and turns auto-recharge on. Any change of amount, cap or card needs a new consent. */
export async function enableAutoRecharge(tx: Tx, c: RechargeConsent): Promise<string> {
  await lockWallet(tx, c.walletId);
  await tx.query('UPDATE ai_recharge_consents SET revoked_at = $2 WHERE wallet_id = $1 AND revoked_at IS NULL', [c.walletId, c.now]);
  const consentId = one((await tx.query<{ id: string }>(
    `INSERT INTO ai_recharge_consents (wallet_id, terms_version, terms_sha256, threshold_pico, credits_pico, charge_minor, currency,
        monthly_cap_minor, payment_method_ref, accepted_at, accepted_ip, accepted_user_agent)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [c.walletId, c.termsVersion, createHash('sha256').update(c.termsText).digest('hex'), c.thresholdPico, c.creditsPico, c.chargeMinor,
      c.currency, c.monthlyCapMinor, c.paymentMethodRef, c.now, c.ip, c.userAgent])).rows, 'consent').id;
  await tx.query(
    `INSERT INTO ai_recharge_settings (wallet_id, consent_id) VALUES ($1, $2)
     ON CONFLICT (wallet_id) DO UPDATE SET consent_id = $2, status = 'active', consecutive_failures = 0, next_attempt_at = NULL`,
    [c.walletId, consentId]);
  return consentId;
}

/** Takes effect at once: an attempt that has not reached the acquirer is canceled. */
export async function disableAutoRecharge(tx: Tx, walletId: string, now: Date): Promise<void> {
  await lockWallet(tx, walletId);
  await tx.query('UPDATE ai_recharge_consents SET revoked_at = $2 WHERE wallet_id = $1 AND revoked_at IS NULL', [walletId, now]);
  await tx.query("UPDATE ai_recharge_settings SET status = 'disabled' WHERE wallet_id = $1", [walletId]);
  await tx.query("UPDATE ai_recharge_attempts SET status = 'canceled' WHERE wallet_id = $1 AND status IN ('pending', 'requires_action')", [walletId]);
}

export type RechargeDecision = 'requested' | 'not_needed' | 'off' | 'backoff' | 'in_flight' | 'cap_reached';

/**
 * Called inside every deduction, with the wallet locked. Only writes a request; the charge itself
 * runs in a worker. `needed` is the size of a call that was refused, which triggers a recharge
 * even when the balance is still above the threshold.
 */
export async function requestRechargeIfLow(tx: Tx, walletId: string, available: bigint, now: Date, needed = 0n): Promise<RechargeDecision> {
  const s = (await tx.query<{
    status: string; next_attempt_at: Date | null; consent_id: string; threshold_pico: string; credits_pico: string;
    charge_minor: bigint; currency: Currency; monthly_cap_minor: bigint; merchant_id: string; revoked_at: Date | null;
  }>(`SELECT s.status, s.next_attempt_at, s.consent_id, c.threshold_pico, c.credits_pico, c.charge_minor, c.currency,
             c.monthly_cap_minor, c.revoked_at, w.merchant_id
        FROM ai_recharge_settings s
        JOIN ai_recharge_consents c ON c.id = s.consent_id
        JOIN ai_credit_wallets w ON w.id = s.wallet_id
       WHERE s.wallet_id = $1`, [walletId])).rows[0];
  if (!s || s.status !== 'active' || s.revoked_at) return 'off';
  if (available >= BigInt(s.threshold_pico) && available >= needed) return 'not_needed';
  if (s.next_attempt_at && s.next_attempt_at > now) return 'backoff';

  // Attempts in flight count towards the cap, so it holds even if they all succeed.
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const spent = BigInt(one((await tx.query<{ spent: string }>(
    `SELECT coalesce(sum(charge_minor), 0)::text AS spent FROM ai_recharge_attempts
      WHERE wallet_id = $1 AND created_at >= $2 AND currency = $3
        AND status IN ('pending', 'processing', 'requires_action', 'succeeded')`,
    [walletId, monthStart, s.currency])).rows, 'sum').spent);
  if (spent + s.charge_minor > s.monthly_cap_minor) return 'cap_reached';

  // The partial unique index allows one attempt in flight per wallet.
  const attempt = (await tx.query<{ id: string }>(
    `INSERT INTO ai_recharge_attempts (wallet_id, consent_id, charge_minor, currency, credits_pico, created_at)
     VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,
    [walletId, s.consent_id, s.charge_minor, s.currency, s.credits_pico, now])).rows[0];
  if (!attempt) return 'in_flight';
  await emit(tx, 'credit.recharge.requested', s.merchant_id, { attemptId: attempt.id, walletId });
  return 'requested';
}

export type ChargeOutcome =
  | { status: 'succeeded'; acquirer: string; acquirerPaymentId: string; taxMinor: bigint; fxRate?: string; capturedAt: Date }
  /** SCA: the issuer wants the buyer to authenticate. Nothing was charged. */
  | { status: 'requires_action'; actionUrl: string }
  /** `retryable` is false for lost or stolen cards, closed accounts and revoked authorisations. */
  | { status: 'declined'; code: string; retryable: boolean };

export interface PaymentGateway {
  /** Merchant-initiated charge. Must be idempotent on `idempotencyKey` and throw when the outcome is unknown. */
  chargeOffSession(request: {
    idempotencyKey: string; paymentMethodRef: string; amountMinor: bigint; currency: Currency;
  }): Promise<ChargeOutcome>;
}

/**
 * Worker for `credit.recharge.requested`. The acquirer is called outside any database transaction.
 * If the call throws, the attempt stays `processing` and the retry reuses the same idempotency
 * key, so a charge that did go through is found and not repeated.
 */
export async function runRechargeAttempt(pool: pg.Pool, gateway: PaymentGateway, attemptId: string, now: Date): Promise<string> {
  const request = await withTx(pool, async (tx) => {
    const a = one((await tx.query<{
      status: string; charge_minor: bigint; currency: Currency; payment_method_ref: string; revoked_at: Date | null;
    }>(`SELECT a.status, a.charge_minor, a.currency, c.payment_method_ref, c.revoked_at
          FROM ai_recharge_attempts a JOIN ai_recharge_consents c ON c.id = a.consent_id
         WHERE a.id = $1 FOR NO KEY UPDATE OF a`, [attemptId])).rows, 'recharge attempt');
    if (a.status === 'pending' && a.revoked_at) {
      await tx.query("UPDATE ai_recharge_attempts SET status = 'canceled' WHERE id = $1", [attemptId]);
      return null;
    }
    if (a.status !== 'pending' && a.status !== 'processing') return null;
    await tx.query("UPDATE ai_recharge_attempts SET status = 'processing' WHERE id = $1", [attemptId]);
    return { idempotencyKey: attemptId, paymentMethodRef: a.payment_method_ref, amountMinor: a.charge_minor, currency: a.currency };
  });
  if (request) {
    const outcome = await gateway.chargeOffSession(request);
    await withTx(pool, (tx) => applyChargeOutcome(tx, attemptId, outcome, now));
  }
  return one((await pool.query<{ status: string }>('SELECT status FROM ai_recharge_attempts WHERE id = $1', [attemptId])).rows, 'recharge attempt').status;
}

/** Applies a result from the worker or from the acquirer's webhook, in any order and any number of times. */
export async function applyChargeOutcome(tx: Tx, attemptId: string, outcome: ChargeOutcome, now: Date): Promise<void> {
  const { wallet_id: walletId } = one((await tx.query<{ wallet_id: string }>(
    'SELECT wallet_id FROM ai_recharge_attempts WHERE id = $1', [attemptId])).rows, 'recharge attempt');
  const wallet = await lockWallet(tx, walletId);
  const attempt = one((await tx.query<{ status: string; charge_minor: bigint; currency: Currency; credits_pico: string }>(
    'SELECT status, charge_minor, currency, credits_pico FROM ai_recharge_attempts WHERE id = $1 FOR NO KEY UPDATE', [attemptId])).rows, 'recharge attempt');
  if (attempt.status === 'succeeded') return;

  if (outcome.status === 'succeeded') {
    // Applied from any earlier status: if the buyer was charged, the credits are owed.
    const { paymentId } = await topUp(tx, {
      walletId, creditsPico: BigInt(attempt.credits_pico), source: 'auto_recharge',
      capture: {
        merchantId: wallet.merchantId, acquirer: outcome.acquirer, acquirerPaymentId: outcome.acquirerPaymentId,
        currency: attempt.currency, grossMinor: attempt.charge_minor, taxMinor: outcome.taxMinor, capturedAt: outcome.capturedAt,
        ...(outcome.fxRate === undefined ? {} : { fxRate: outcome.fxRate }),
      },
    });
    await tx.query("UPDATE ai_recharge_attempts SET status = 'succeeded', payment_id = $2, action_url = NULL WHERE id = $1", [attemptId, paymentId]);
    await tx.query(
      `UPDATE ai_recharge_settings SET consecutive_failures = 0, next_attempt_at = NULL,
              status = CASE WHEN status = 'disabled' THEN status ELSE 'active' END WHERE wallet_id = $1`, [walletId]);
    await emit(tx, 'credit.recharge.succeeded', wallet.merchantId, { attemptId, walletId, paymentId });
    return;
  }
  if (attempt.status === 'failed' || attempt.status === 'canceled') return;

  if (outcome.status === 'requires_action') {
    if (attempt.status === 'requires_action') return;
    await tx.query("UPDATE ai_recharge_attempts SET status = 'requires_action', action_url = $2 WHERE id = $1", [attemptId, outcome.actionUrl]);
    await tx.query("UPDATE ai_recharge_settings SET status = 'paused_action_required' WHERE wallet_id = $1 AND status = 'active'", [walletId]);
    await emit(tx, 'credit.recharge.action_required', wallet.merchantId, { attemptId, walletId });
    return;
  }

  await tx.query("UPDATE ai_recharge_attempts SET status = 'failed', decline_code = $2 WHERE id = $1", [attemptId, outcome.code]);
  const settings = one((await tx.query<{ consecutive_failures: number }>(
    'UPDATE ai_recharge_settings SET consecutive_failures = consecutive_failures + 1 WHERE wallet_id = $1 RETURNING consecutive_failures',
    [walletId])).rows, 'recharge settings');
  const wait = outcome.retryable ? BACKOFF_MS[settings.consecutive_failures - 1] : undefined;
  if (wait === undefined) {
    await tx.query("UPDATE ai_recharge_settings SET status = 'paused_failures' WHERE wallet_id = $1 AND status <> 'disabled'", [walletId]);
  } else {
    await tx.query('UPDATE ai_recharge_settings SET next_attempt_at = $2 WHERE wallet_id = $1', [walletId, new Date(now.getTime() + wait)]);
  }
  await emit(tx, 'credit.recharge.failed', wallet.merchantId, { attemptId, walletId, code: outcome.code, paused: wait === undefined });
}

/** Scheduled job: closes authentication requests the buyer ignored. Auto-recharge stays paused. */
export async function cancelStaleActions(pool: pg.Pool, now: Date): Promise<number> {
  const { rowCount } = await pool.query(
    "UPDATE ai_recharge_attempts SET status = 'canceled' WHERE status = 'requires_action' AND created_at <= $1",
    [new Date(now.getTime() - ACTION_WINDOW_MS)]);
  return rowCount ?? 0;
}
