import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { credits, perMillionTokens } from '../../src/billing/credits.ts';
import {
  applyChargeOutcome, cancelStaleActions, disableAutoRecharge, enableAutoRecharge, runRechargeAttempt, type ChargeOutcome, type PaymentGateway,
} from '../../src/billing/recharge.ts';
import { chargeUsage, getOrCreateWallet, setModelPrice, topUp } from '../../src/billing/wallet.ts';
import { addDays } from '../../src/ledger/terms.ts';
import { assertBooksBalance, createMerchant, sale, T0, useDatabase, type TestDb } from '../ledger/helpers.ts';

let merchantId: string;
const db = useDatabase({ max: 40, seed: seedPrices });
const HOUR = 3_600_000;
const plus = (ms: number) => new Date(T0.getTime() + ms);


async function seedPrices(db: TestDb): Promise<void> {
  merchantId = await createMerchant(db);
  await db.tx((tx) => setModelPrice(tx, merchantId, 'm', {
    inputPico: perMillionTokens('1'), cachedInputPico: 0n, cacheWritePico: 0n, outputPico: 0n, requestPico: 0n,
  }, addDays(T0, -1)));
}

/** Wallet with 10 credits; below 5 it buys 10 more for $30.00, at most $60.00 a month. */
async function setup(monthlyCapMinor = 6_000n): Promise<string> {
  const walletId = await db.tx((tx) => getOrCreateWallet(tx, merchantId, randomUUID()));
  await db.tx((tx) => topUp(tx, { walletId, creditsPico: credits('10'), capture: sale(merchantId) }));
  await db.tx((tx) => enableAutoRecharge(tx, {
    walletId, termsVersion: '2027-01', termsText: 'I authorise automatic top-ups.', thresholdPico: credits('5'), creditsPico: credits('10'),
    chargeMinor: 3_000n, currency: 'USD', monthlyCapMinor, paymentMethodRef: 'pm_test', ip: '203.0.113.7', userAgent: 'test', now: T0,
  }));
  return walletId;
}
const spend = (walletId: string, amount: number, now = T0) => db.tx((tx) => chargeUsage(tx, {
  walletId, idempotencyKey: randomUUID(), model: 'm', usage: { inputTokens: amount * 1_000_000 }, now,
}));
const attempts = async (walletId: string) => (await db.pool.query<{ id: string; status: string }>(
  'SELECT id, status FROM ai_recharge_attempts WHERE wallet_id = $1 ORDER BY created_at, id', [walletId])).rows;
const setting = async (walletId: string) => (await db.pool.query(
  'SELECT status, consecutive_failures AS failures, next_attempt_at AS next FROM ai_recharge_settings WHERE wallet_id = $1', [walletId])).rows[0];
const balance = async (walletId: string) => BigInt((await db.pool.query('SELECT balance_pico AS b FROM ai_credit_wallets WHERE id = $1', [walletId])).rows[0].b);

const paid = (id = `psp_${randomUUID()}`): ChargeOutcome => ({ status: 'succeeded', acquirer: 'test_acquirer', acquirerPaymentId: id, taxMinor: 500n, capturedAt: T0 });
const gateway = (...outcomes: (ChargeOutcome | Error)[]): PaymentGateway & { keys: string[] } => {
  const keys: string[] = [];
  return {
    keys,
    async chargeOffSession({ idempotencyKey }) {
      keys.push(idempotencyKey);
      const next = outcomes.shift();
      if (!next) throw new Error('unexpected charge');
      if (next instanceof Error) throw next;
      return next;
    },
  };
};

test('crossing the threshold under load creates one attempt, and success adds the credits', async () => {
  const walletId = await setup();
  await spend(walletId, 5);
  assert.deepEqual(await attempts(walletId), []); // exactly at the threshold
  await Promise.all(Array.from({ length: 30 }, () => spend(walletId, 1)));
  const [attempt, ...rest] = await attempts(walletId);
  assert.equal(rest.length, 0);
  assert.equal(await runRechargeAttempt(db.pool, gateway(paid()), attempt!.id, T0), 'succeeded');
  assert.equal(await balance(walletId), credits('10'));
  const { rows } = await db.pool.query("SELECT count(*) AS n FROM outbox WHERE topic = 'credit.recharge.requested' AND payload->>'walletId' = $1", [walletId]);
  assert.equal(rows[0].n, 1n);
});

test('a refused call larger than the balance also triggers a recharge', async () => {
  const walletId = await setup();
  assert.equal((await spend(walletId, 11)).status, 'insufficient');
  assert.equal((await attempts(walletId)).length, 1);
});

test('an unknown outcome is retried with the same key, and the webhook may arrive first', async () => {
  const walletId = await setup();
  await spend(walletId, 6);
  const id = (await attempts(walletId))[0]!.id;
  const g = gateway(new Error('timeout'), paid('psp_same'));
  await assert.rejects(runRechargeAttempt(db.pool, g, id, T0), /timeout/);
  assert.equal((await attempts(walletId))[0]!.status, 'processing');
  await db.tx((tx) => applyChargeOutcome(tx, id, paid('psp_same'), T0));
  assert.equal(await runRechargeAttempt(db.pool, g, id, T0), 'succeeded');
  assert.deepEqual(g.keys, [id]); // already settled by the webhook, so no second call
  await db.tx((tx) => applyChargeOutcome(tx, id, paid('psp_same'), T0));
  assert.equal(await balance(walletId), credits('14'));
});

test('soft declines back off for 1 hour, then 24 hours, then pause', async () => {
  const walletId = await setup(30_000n);
  const soft: ChargeOutcome = { status: 'declined', code: 'insufficient_funds', retryable: true };
  const fail = async (now: Date) => {
    const open = (await attempts(walletId)).find((a) => a.status === 'pending');
    assert.ok(open);
    assert.equal(await runRechargeAttempt(db.pool, gateway(soft), open.id, now), 'failed');
  };
  await spend(walletId, 6);
  await fail(T0);
  assert.deepEqual(await setting(walletId), { status: 'active', failures: 1, next: plus(HOUR) });
  await spend(walletId, 1, plus(HOUR - 1));
  assert.equal((await attempts(walletId)).length, 1);
  await spend(walletId, 1, plus(HOUR));
  await fail(plus(HOUR));
  assert.deepEqual(await setting(walletId), { status: 'active', failures: 2, next: plus(25 * HOUR) });
  await spend(walletId, 1, plus(25 * HOUR));
  await fail(plus(25 * HOUR));
  assert.equal((await setting(walletId)).status, 'paused_failures');
  await spend(walletId, 1, plus(1_000 * HOUR));
  assert.equal((await attempts(walletId)).length, 3);
});

test('a hard decline pauses at once', async () => {
  const walletId = await setup();
  await spend(walletId, 6);
  await runRechargeAttempt(db.pool, gateway({ status: 'declined', code: 'lost_card', retryable: false }), (await attempts(walletId))[0]!.id, T0);
  assert.equal((await setting(walletId)).status, 'paused_failures');
});

test('a request for buyer authentication waits, then completes or lapses', async () => {
  const walletId = await setup();
  await spend(walletId, 6);
  const id = (await attempts(walletId))[0]!.id;
  assert.equal(await runRechargeAttempt(db.pool, gateway({ status: 'requires_action', actionUrl: 'https://example.com/3ds' }), id, T0), 'requires_action');
  assert.equal((await setting(walletId)).status, 'paused_action_required');
  await spend(walletId, 1);
  assert.equal((await attempts(walletId)).length, 1);
  assert.equal(await runRechargeAttempt(db.pool, gateway(), id, T0), 'requires_action'); // the worker does not charge again
  assert.equal(await cancelStaleActions(db.pool, plus(24 * HOUR - 1)), 0);
  await db.tx((tx) => applyChargeOutcome(tx, id, paid(), T0));
  assert.deepEqual([(await setting(walletId)).status, await balance(walletId)], ['active', credits('13')]);

  const ignored = await setup();
  await spend(ignored, 6);
  await runRechargeAttempt(db.pool, gateway({ status: 'requires_action', actionUrl: 'https://example.com/3ds' }), (await attempts(ignored))[0]!.id, T0);
  assert.equal(await cancelStaleActions(db.pool, plus(24 * HOUR)), 1);
  assert.equal((await setting(ignored)).status, 'paused_action_required');
});

test('the monthly cap stops further charges until the next UTC month', async () => {
  const walletId = await setup(3_000n);
  await spend(walletId, 6);
  await runRechargeAttempt(db.pool, gateway(paid()), (await attempts(walletId))[0]!.id, T0);
  await spend(walletId, 10);
  assert.equal((await attempts(walletId)).length, 1);
  await spend(walletId, 1, new Date('2027-01-31T23:59:59Z'));
  assert.equal((await attempts(walletId)).length, 1);
  await spend(walletId, 1, new Date('2027-02-01T00:00:00Z'));
  assert.equal((await attempts(walletId)).length, 2);
});

test('withdrawing consent cancels a queued charge, and consent records cannot be edited', async () => {
  const walletId = await setup();
  await spend(walletId, 6);
  const id = (await attempts(walletId))[0]!.id;
  await db.tx((tx) => disableAutoRecharge(tx, walletId, T0));
  const g = gateway(paid());
  assert.equal(await runRechargeAttempt(db.pool, g, id, T0), 'canceled');
  assert.deepEqual(g.keys, []);
  await assert.rejects(db.pool.query('UPDATE ai_recharge_consents SET monthly_cap_minor = 999999 WHERE wallet_id = $1', [walletId]), /only be revoked/);
  await assert.rejects(db.pool.query('UPDATE ai_recharge_consents SET revoked_at = NULL WHERE wallet_id = $1', [walletId]), /only be revoked/);
});

test('the books balance after everything above', () => assertBooksBalance(db));
