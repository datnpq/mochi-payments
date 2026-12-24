import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import { ingestManifest } from '../../src/migration/card-import.ts';
import { assignCohorts, CutoverEngine, markNoticeSent, releaseCohort, type ChargeRequest, type ChargeResult, type PaymentExecutor } from '../../src/migration/cutover.ts';
import { connectStore, MigrationOrchestrator } from '../../src/migration/orchestrator.ts';
import { receiveWebhook, processWebhooks, type WebhookResponse } from '../../src/migration/webhook.ts';
import { loadCredential } from '../../src/migration/secrets.ts';
import { API_KEY, createMerchant, type FakeLs, kek, sign } from './helpers.ts';

/** Remembers every key, like an acquirer: the same key never captures twice. */
export class FakePayments implements PaymentExecutor {
  readonly requests: ChargeRequest[] = [];
  readonly captured = new Map<string, ChargeRequest>();
  readonly refunded = new Set<string>();
  /** Consumed one per call. 'lost' captures the money but the answer never arrives. */
  script: (ChargeResult | 'lost')[] = [];
  charge(req: ChargeRequest): Promise<ChargeResult> {
    this.requests.push(req);
    const ref = `pay_${req.idempotencyKey}`;
    if (!this.captured.has(req.idempotencyKey)) {
      const next = this.script.shift();
      if (next && next !== 'lost') return Promise.resolve(next);
      this.captured.set(req.idempotencyKey, req);
      if (next === 'lost') return Promise.reject(new Error('socket hang up'));
    }
    return Promise.resolve({ status: 'succeeded', ref, networkTransactionId: null });
  }
  refund(req: { idempotencyKey: string; ref: string }): Promise<'succeeded'> {
    this.refunded.add(req.ref);
    return Promise.resolve('succeeded');
  }
  get net(): number { return this.captured.size - this.refunded.size; }
}

export const D = (s: string): Date => new Date(s.includes('T') ? s : `${s}T09:00:00Z`);
export const NTI = '123456789012345';
export const card = (id: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  source_customer_ref: `cus_${id}`, email: `buyer${id}@example.com`, vault_token: `tok_card_${id}`, brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2029,
  issuer_country: 'DE', wallet: null, network_transaction_id: NTI, ...over,
});
export const manifest = (...rows: Record<string, unknown>[]): string => rows.map((r) => JSON.stringify(r)).join('\n');

export class Kit {
  now = D('2027-01-20');
  readonly payments = new FakePayments();
  jobId = '';
  merchantId = '';
  constructor(readonly pool: Pool, readonly ls: FakeLs) {}
  engine(workerId = 'e1'): CutoverEngine {
    return new CutoverEngine({
      pool: this.pool, client: this.ls.client(), payments: this.payments, workerId, now: () => this.now,
      quoteTotal: ({ subtotal }) => Promise.resolve(subtotal + (subtotal * 1900n) / 10_000n),
    });
  }
  /** Imports the store as it is now. */
  async load(): Promise<void> {
    // tick() works on every merchant: retire what earlier tests in this file left behind.
    await this.pool.query("UPDATE subscription_cutovers SET state = 'not_applicable', block_reason = NULL");
    await this.pool.query('UPDATE source_webhook_events SET processed_at = now() WHERE processed_at IS NULL');
    this.merchantId = await createMerchant(this.pool);
    this.jobId = await connectStore(this.pool, kek, this.ls.client(), { merchantId: this.merchantId, storeId: '1', apiKey: API_KEY, webhookBaseUrl: 'https://api.example.test/ls' });
    await this.import();
  }
  import(): Promise<unknown> { return new MigrationOrchestrator({ pool: this.pool, client: this.ls.client(), kek, workerId: 'imp', now: () => this.now }).run(this.jobId); }
  cards(...rows: Record<string, unknown>[]) {
    return ingestManifest(this.pool, { jobId: this.jobId, vaultProvider: 'test_vault', exportReadyAt: this.now, content: manifest(...rows) }, this.now);
  }
  /** Import, cards linked, notices sent, all cohorts released. */
  async ready(...ids: number[]): Promise<void> {
    await this.load();
    await this.cards(...ids.map((i) => card(i)));
    await assignCohorts(this.pool, this.jobId);
    await releaseCohort(this.pool, this.jobId, 3);
    for (const i of ids) await markNoticeSent(this.pool, (await this.cut(i)).id, this.now);
  }
  async cut(id: number) {
    return (await this.pool.query<{
      id: string; state: string; block_reason: string | null; route: string; source_paid_through: Date; access_until: Date; billing_enabled: boolean; status: string;
      next_charge_at: Date | null; cohort: number; notice_sent_at: Date | null; vault_token: string | null; not_before: Date | null;
    }>(`SELECT c.*, s.access_until, s.billing_enabled, s.status, s.next_charge_at, s.vault_token FROM subscription_cutovers c JOIN subscriptions s ON s.id = c.subscription_id
         WHERE c.job_id = $1 AND c.source_subscription_id = $2`, [this.jobId, String(id)])).rows[0]!;
  }
  async at(when: string | Date): Promise<number> { this.now = typeof when === 'string' ? D(when) : when; return this.engine().tick(); }
  async expect(id: number, state: string, charges = 0): Promise<void> {
    assert.equal((await this.cut(id)).state, state);
    assert.equal(this.payments.captured.size, charges);
  }
  async reasons(id: number): Promise<string[]> {
    return (await this.pool.query<{ reason: string }>('SELECT reason FROM cutover_events WHERE cutover_id = $1 ORDER BY id', [(await this.cut(id)).id])).rows.map((r) => r.reason);
  }
  async webhook(event: string, id: number, over: Record<string, unknown> = {}): Promise<WebhookResponse> {
    const body = Buffer.from(JSON.stringify({ meta: { event_name: event }, data: { type: 'subscriptions', id: String(id), attributes: { ...this.ls.sub(id), ...over } } }));
    const secret = (await loadCredential(this.pool, kek, this.jobId, 'webhook_secret'))!;
    return receiveWebhook(this.pool, kek, { jobId: this.jobId, rawBody: body, signature: sign(body, secret) }, this.now);
  }
  process() { return processWebhooks(this.pool, this.engine('wh'), this.now); }
}
