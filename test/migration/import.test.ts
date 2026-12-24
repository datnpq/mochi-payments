import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { LsClient, LsApiError, LsUnavailableError } from '../../src/migration/ls-client.ts';
import { connectStore, dryRun, JobBusyError, loadCurrencies, MigrationOrchestrator, resolveSubscriptionReview } from '../../src/migration/orchestrator.ts';
import { loadCredential, purgeCredentials } from '../../src/migration/secrets.ts';
import {
  addSubscriber, API_KEY, baseStore, createMerchant, customer, discount, FakeClock, FakeLs, invoice, kek, price, subscription, useDatabase, variant,
} from './helpers.ts';

const db = useDatabase();
const ls = new FakeLs();
before(() => ls.start());
after(() => ls.stop());
let merchantId: string;
beforeEach(async () => { baseStore(ls); merchantId = await createMerchant(db.pool); });

const NOW = new Date('2027-01-10T00:00:00Z');
const orchestrator = (workerId = 'w1', now = () => NOW): MigrationOrchestrator => new MigrationOrchestrator({ pool: db.pool, client: ls.client(), kek, workerId, now });
const connect = (webhookBaseUrl?: string): Promise<string> =>
  connectStore(db.pool, kek, ls.client(), { merchantId, storeId: '1', apiKey: API_KEY, ...(webhookBaseUrl ? { webhookBaseUrl } : {}) });
const one = async <T extends object>(sql: string, args: unknown[] = []): Promise<T> => (await db.pool.query(sql, args)).rows[0] as T;
const n = async (table: string): Promise<number> => (await one<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE merchant_id = $1`, [merchantId])).n;
const item = (jobId: string, type: string, id: string) =>
  one<{ id: string; status: string; issues: { code: string }[]; target_id: string | null }>(
    'SELECT * FROM migration_items WHERE job_id = $1 AND resource_type = $2 AND source_id = $3', [jobId, type, id]);

describe('client', () => {
  test('retries 429 and 5xx, honours Retry-After, and never blames the caller', async () => {
    const clock = new FakeClock();
    ls.faults.push({ match: /products/, times: 1, status: 429, headers: { 'retry-after': '7' } }, { match: /products/, times: 2, status: 503 });
    const page = await ls.client(clock).list('products', 1);
    assert.equal(page.total, 1);
    assert.equal(ls.count(/products/), 4);
    assert.ok(clock.slept >= 7000);
  });
  test('holds calls for a full window when the reported remainder is low', async () => {
    const clock = new FakeClock();
    const client = ls.client(clock);
    ls.faults.push({ match: /stores/, times: 1, status: 404, headers: { 'x-ratelimit-remaining': '3' } });
    await assert.rejects(client.get('stores', '1'), LsApiError);
    await client.get('stores', '1');
    assert.ok(clock.slept >= 60_000);
  });
  test('stays within 240 calls in any 60 seconds', async () => {
    const clock = new FakeClock();
    const client = ls.client(clock);
    for (let i = 0; i < 241; i += 1) await client.get('stores', '1');
    assert.ok(clock.slept >= 60_000);
  });
  test('does not retry 401 and does not put the key in the error', async () => {
    const err = await ls.client(new FakeClock(), 'wrong-key-value').get('stores', '1').catch((e: unknown) => e);
    assert.ok(err instanceof LsApiError && err.status === 401);
    assert.ok(!JSON.stringify(err, Object.getOwnPropertyNames(err)).includes('wrong-key-value'));
    assert.equal(ls.requests.length, 1);
  });
  test('refuses plain HTTP outside loopback and reports an outage as unavailable', async () => {
    assert.throws(() => new LsClient({ apiKey: 'x', baseUrl: 'http://api.lemonsqueezy.com/v1' }), /HTTPS/);
    ls.down = true;
    await assert.rejects(ls.client().get('stores', '1'), LsUnavailableError);
  });
});

describe('connect', () => {
  test('stores the key encrypted, registers one webhook, and a bad key creates nothing', async () => {
    await assert.rejects(connectStore(db.pool, kek, ls.client(new FakeClock(), 'bad'), { merchantId, storeId: '1', apiKey: 'bad' }), LsApiError);
    assert.equal(await n('migration_jobs'), 0);
    const jobId = await connect('https://api.example.test/ls');
    assert.equal(await connect('https://api.example.test/ls'), jobId);
    assert.equal(ls.webhooks.length, 1);
    assert.equal(ls.webhooks[0]!.url, `https://api.example.test/ls/${jobId}`);
    assert.ok(ls.webhooks[0]!.secret.length >= 6 && ls.webhooks[0]!.secret.length <= 40);
    const raw = await one<{ e: string }>("SELECT envelope::text AS e FROM migration_credentials WHERE job_id = $1 AND kind = 'api_key'", [jobId]);
    assert.ok(!raw.e.includes(API_KEY));
    assert.equal(await loadCredential(db.pool, kek, jobId, 'api_key'), API_KEY);
    // A ciphertext moved to another row does not open.
    await db.pool.query("UPDATE migration_credentials SET envelope = $2 WHERE job_id = $1 AND kind = 'webhook_secret'", [jobId, raw.e]);
    await assert.rejects(loadCredential(db.pool, kek, jobId, 'webhook_secret'));
  });
  test('credentials are deleted when every cutover has ended, or at the hard date', async () => {
    addSubscriber(ls, 1, { status: 'expired', ends_at: '2026-12-01T00:00:00Z' });
    const done = await connect();
    await orchestrator().run(done);
    await purgeCredentials(db.pool, NOW);
    assert.equal(await loadCredential(db.pool, kek, done, 'api_key'), null);
    merchantId = await createMerchant(db.pool);
    addSubscriber(ls, 2);
    const open = await connect();
    await orchestrator().run(open);
    await purgeCredentials(db.pool, NOW);
    assert.equal(await loadCredential(db.pool, kek, open, 'api_key'), API_KEY);
    await purgeCredentials(db.pool, new Date('2027-04-16T00:00:00Z'));
    assert.equal(await loadCredential(db.pool, kek, open, 'api_key'), null);
  });
});

function largeStore(): void {
  for (let i = 1; i <= 250; i += 1) ls.put('customers', i, customer({ email: `buyer${i}@example.com` }));
  for (let i = 1; i <= 120; i += 1) {
    ls.put('subscriptions', i, subscription(i, { customer_id: i }));
    ls.put('subscription-invoices', i, invoice(i));
  }
}

describe('import', () => {
  test('reads every page and reconciles with LS totals', async () => {
    largeStore();
    const jobId = await connect();
    const report = await orchestrator().run(jobId);
    assert.equal(report.complete, true);
    assert.deepEqual(report.types.map((t) => [t.type, t.source, t.mapped]), [
      ['products', 1, 1], ['variants', 1, 1], ['prices', 1, 1], ['discounts', 0, 0], ['customers', 250, 250], ['subscriptions', 120, 120], ['license-keys', 0, 0],
    ]);
    assert.deepEqual(report.recurring, [{ currency: 'USD', route: 'auto', subscriptions: 120, monthlyMinor: '228000' }]);
    assert.equal(ls.count(/^(POST|PATCH|DELETE)/), 0, 'an import never writes to LS');
  });

  test('a crash in the middle resumes at the failed page without duplicates', async () => {
    largeStore();
    const jobId = await connect();
    ls.faults.push({ match: /GET \/customers.*number%5D=3/, times: 99, status: 500 });
    await assert.rejects(orchestrator().run(jobId), LsUnavailableError);
    const job = await one<{ status: string; cursor: { phase: number; page: number } }>('SELECT status, cursor FROM migration_jobs WHERE id = $1', [jobId]);
    assert.deepEqual([job.status, job.cursor], ['failed', { phase: 4, page: 3 }]);
    assert.equal(await n('customers'), 200);
    ls.faults.length = 0; ls.requests.length = 0;
    const report = await orchestrator('w2').run(jobId);
    assert.equal(report.complete, true);
    assert.equal(await n('customers'), 250);
    assert.equal(ls.count(/GET \/customers.*size%5D=100/), 1, 'only the missing page is fetched');
  });

  test('a second worker is refused while the lease is valid and takes over after it', async () => {
    const jobId = await connect();
    await db.pool.query("UPDATE migration_jobs SET status = 'running', lease_owner = 'dead', lease_expires_at = $2 WHERE id = $1", [jobId, new Date(NOW.getTime() + 60_000)]);
    await assert.rejects(orchestrator('w2').run(jobId), JobBusyError);
    assert.equal((await orchestrator('w2', () => new Date(NOW.getTime() + 61_000)).run(jobId)).complete, true);
  });

  test('running again changes nothing; a delta run writes only what changed', async () => {
    addSubscriber(ls, 1);
    addSubscriber(ls, 2);
    const jobId = await connect();
    await orchestrator().run(jobId);
    const snap = async () => (await db.pool.query(
      `SELECT 'c' AS t, id, updated_at FROM customers WHERE merchant_id = $1 UNION ALL SELECT 's', id, updated_at FROM subscriptions WHERE merchant_id = $1
       UNION ALL SELECT 'p', id, updated_at FROM prices WHERE merchant_id = $1 ORDER BY 1, 2`, [merchantId])).rows;
    const first = await snap();
    await orchestrator().run(jobId);
    assert.deepEqual(await snap(), first);
    ls.sub(1).renews_at = '2027-03-15T08:00:00.000000Z';
    ls.data.get('customers')!.delete('2');
    const report = await orchestrator().run(jobId);
    const second = await snap();
    assert.equal(second.filter((r, i) => r.updated_at.getTime() !== first[i].updated_at.getTime()).length, 1);
    assert.equal(report.types.find((t) => t.type === 'customers')!.removedInSource, 1);
    const cut = await one<{ source_paid_through: Date }>("SELECT source_paid_through FROM subscription_cutovers WHERE job_id = $1 AND source_subscription_id = '1'", [jobId]);
    assert.equal(cut.source_paid_through.toISOString(), '2027-03-15T08:00:00.000Z');
  });

  test('objects of another store and test-mode objects are skipped, orphans go to review', async () => {
    ls.put('products', 9, { store_id: 2, name: 'Other', status: 'published', test_mode: false });
    ls.put('variants', 9, variant(9));
    ls.put('prices', 9, price(9));
    ls.put('customers', 5, customer({ test_mode: true }));
    ls.put('subscriptions', 6, subscription(6, { customer_id: 777 }));
    const jobId = await connect();
    const report = await orchestrator().run(jobId);
    assert.equal(report.complete, true);
    for (const [t, id] of [['variants', '9'], ['prices', '9'], ['customers', '5']] as const) assert.equal((await item(jobId, t, id)).status, 'skipped');
    assert.deepEqual((await item(jobId, 'subscriptions', '6')).issues.map((i) => i.code), ['parent_not_imported']);
  });

  test('a malformed object fails alone and its values stay out of the issue text', async () => {
    ls.put('customers', 1, customer({ email: 12345, name: 'Secret Name' }));
    ls.put('customers', 2, customer({ email: 'ok@example.com' }));
    const jobId = await connect();
    const report = await orchestrator().run(jobId);
    assert.equal(report.complete, false);
    const bad = await item(jobId, 'customers', '1');
    assert.equal(bad.status, 'failed');
    assert.ok(!JSON.stringify(bad.issues).includes('12345'));
    assert.equal((await item(jobId, 'customers', '2')).status, 'mapped');
  });

  test('two LS customers with one email become one, and an unsubscribe wins', async () => {
    ls.put('customers', 1, customer({ email: 'Same@Example.com', status: 'subscribed' }));
    ls.put('customers', 2, customer({ email: 'same@example.com', status: 'unsubscribed' }));
    const jobId = await connect();
    await orchestrator().run(jobId);
    assert.equal(await n('customers'), 1);
    assert.equal((await item(jobId, 'customers', '1')).target_id, (await item(jobId, 'customers', '2')).target_id);
    assert.equal((await one<{ c: string }>('SELECT marketing_consent AS c FROM customers WHERE merchant_id = $1', [merchantId])).c, 'unsubscribed');
  });

  test('discounts: scope is kept, an incomplete scope and a duplicate code go to review', async () => {
    ls.put('discounts', 1, discount({ is_limited_to_products: true }));
    ls.discountScope.set('1', ['1']);
    ls.put('discounts', 2, discount({ code: 'PARTIAL', is_limited_to_products: true }));
    ls.discountScope.set('2', []);
    ls.put('discounts', 3, discount({ code: 'launch20' }));
    const jobId = await connect();
    await orchestrator().run(jobId);
    const ok = await item(jobId, 'discounts', '1');
    assert.equal(ok.status, 'mapped');
    assert.equal((await db.pool.query('SELECT 1 FROM discount_variants WHERE discount_id = $1', [ok.target_id])).rowCount, 1);
    assert.deepEqual([(await item(jobId, 'discounts', '2')).status, (await item(jobId, 'discounts', '2')).target_id], ['needs_review', null]);
    assert.ok((await item(jobId, 'discounts', '3')).issues.some((i) => i.code === 'already_exists'));
  });

  test('license keys keep working: hash, encrypted key, limits and activations', async () => {
    addSubscriber(ls, 1);
    ls.put('license-keys', 1, {
      store_id: 1, customer_id: 1, order_item_id: 2001, product_id: 1, key: '80e15db5-c796-436b-850c-8f9c98a48abe', activation_limit: 5, instances_count: 1,
      disabled: 0, status: 'active', expires_at: null,
    });
    ls.put('license-key-instances', 1, { license_key_id: 1, identifier: 'f70a79fa-6054-433e-9c1b-6075344292e4', name: 'Mac' });
    const jobId = await connect();
    await orchestrator().run(jobId);
    const k = await one<{ subscription_id: string | null; key_ciphertext: unknown; n: number; ok: boolean }>(
      `SELECT subscription_id, key_ciphertext, key_hash = sha256('80e15db5-c796-436b-850c-8f9c98a48abe'::bytea) AS ok,
              (SELECT count(*)::int FROM license_key_activations a WHERE a.license_key_id = license_keys.id) AS n FROM license_keys WHERE merchant_id = $1`, [merchantId]);
    assert.ok(k.subscription_id && k.ok && k.n === 1);
    assert.ok(!JSON.stringify(k.key_ciphertext).includes('80e15db5'));
  });

  test('a subscriber on an old price keeps it, and a mismatching invoice needs a decision that survives delta runs', async () => {
    ls.put('prices', 2, price(1, { unit_price: 2900, created_at: '2026-10-01T00:00:00Z' }));
    addSubscriber(ls, 1);
    addSubscriber(ls, 2);
    ls.put('subscription-invoices', 2, invoice(2, { subtotal: 1500, total: 1500 }));
    const jobId = await connect();
    await orchestrator().run(jobId);
    const sub = (id: string) => one<{ amount: string; active: boolean; state: string }>(
      `SELECT s.recurring_subtotal::text AS amount, p.active, c.state FROM subscription_cutovers c JOIN subscriptions s ON s.id = c.subscription_id JOIN prices p ON p.id = s.price_id
        WHERE c.job_id = $1 AND c.source_subscription_id = $2`, [jobId, id]);
    assert.deepEqual(await sub('1'), { amount: '1900', active: false, state: 'pending' });
    const review = await item(jobId, 'subscriptions', '2');
    assert.deepEqual([review.status, review.issues.map((i) => i.code), (await sub('2')).state], ['needs_review', ['price_mismatch'], 'blocked']);
    await resolveSubscriptionReview(db.pool, review.id, { route: 'auto', recurringSubtotal: 1500n, note: 'custom price confirmed by seller' }, NOW);
    ls.sub(2).renews_at = '2027-03-15T08:00:00.000000Z';
    await orchestrator().run(jobId);
    assert.deepEqual(await sub('2'), { amount: '1500', active: false, state: 'pending' });
    assert.equal((await item(jobId, 'subscriptions', '2')).status, 'mapped');
  });

  test('a store in a zero-decimal currency is held instead of guessed', async () => {
    baseStore(ls, 'VND');
    const jobId = await connect();
    await orchestrator().run(jobId);
    assert.deepEqual((await item(jobId, 'prices', '1')).issues.map((i) => i.code), ['currency_scale_unverified']);
    assert.equal(await n('prices'), 0);
  });

  test('dry run gives the same counts as the import and writes nothing', async () => {
    addSubscriber(ls, 1);
    addSubscriber(ls, 2, { payment_processor: 'paypal', card_brand: null, card_last_four: null });
    addSubscriber(ls, 3, { status: 'past_due' });
    addSubscriber(ls, 4, { status: 'cancelled', cancelled: true, ends_at: '2027-02-15T08:00:00Z' });
    const dry = await dryRun(ls.client(), kek, await loadCurrencies(db.pool), { merchantId, storeId: '1' }, () => NOW);
    assert.deepEqual(dry.subscriptionRoutes, { auto: 1, reauth: 1, hold: 1, none: 1 });
    assert.equal(await n('migration_jobs') + await n('customers'), 0);
    const jobId = await connect();
    const real = await orchestrator().run(jobId);
    for (const t of real.types) {
      assert.deepEqual([dry.counts[t.type].mapped, dry.counts[t.type].needs_review, dry.counts[t.type].skipped], [t.mapped, t.needsReview, t.skipped], t.type);
    }
  });
});
