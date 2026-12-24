import { createHmac, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before } from 'node:test';
import pg from 'pg';
import { migrate } from '../../src/db/migrate.ts';
import { createPool } from '../../src/db/pool.ts';
import { LsClient, type Clock } from '../../src/migration/ls-client.ts';
import type { KekProvider } from '../../src/migration/secrets.ts';

const SERVER_URL = process.env['TEST_DATABASE_URL'] ?? 'postgres://postgres@localhost:54329/postgres';
export const API_KEY = 'ls_test_key_never_logged';

export const kek: KekProvider = { currentKeyId: () => 'k1', key: (id) => { if (id !== 'k1') throw new Error('unknown key'); return Buffer.alloc(32, 7); } };

/** One database per test file. */
export function useDatabase(): { pool: pg.Pool } {
  const name = `mochi_mig_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(SERVER_URL);
  url.pathname = `/${name}`;
  const db = { pool: undefined as unknown as pg.Pool };
  const admin = async (sql: string): Promise<void> => {
    const c = new pg.Client({ connectionString: SERVER_URL });
    await c.connect();
    try { await c.query(sql); } finally { await c.end(); }
  };
  before(async () => {
    await admin(`CREATE DATABASE ${name}`);
    await migrate(url.href, { to: '0002' });
    db.pool = createPool(url.href);
  });
  after(async () => {
    await db.pool?.end();
    await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  });
  return db;
}

export async function createMerchant(pool: pg.Pool): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO merchants (legal_name, display_name, email, country, entity_type, payout_currency)
     VALUES ('Test Vendor Co','Test Vendor','vendor@example.com','VN','company','VND') RETURNING id`);
  return rows[0]!.id;
}

/** Time that only moves when someone sleeps or sets it. */
export class FakeClock implements Clock {
  slept = 0;
  constructor(public t = Date.parse('2027-01-10T00:00:00Z')) {}
  now(): number { return this.t; }
  sleep(ms: number): Promise<void> { this.t += ms; this.slept += ms; return Promise.resolve(); }
}

type Attrs = Record<string, unknown>;
export interface Fault { match: RegExp; times: number; status?: number; headers?: Record<string, string>; drop?: 'before' | 'after' }

/** A local HTTP server that behaves like the documented part of the Lemon Squeezy API. */
export class FakeLs {
  readonly data = new Map<string, Map<string, Attrs>>();
  readonly requests: string[] = [];
  readonly faults: Fault[] = [];
  readonly discountScope = new Map<string, string[]>();
  webhooks: { url: string; secret: string; events: string[] }[] = [];
  down = false;
  baseUrl = '';
  private server: Server | undefined;
  /** Called after a cancel has been applied, before the response is sent. */
  onCancel: ((id: string) => void) | undefined;

  put(type: string, id: string | number, attributes: Attrs): void {
    if (!this.data.has(type)) this.data.set(type, new Map());
    this.data.get(type)!.set(String(id), attributes);
  }
  sub(id: string | number): Attrs { return this.data.get('subscriptions')!.get(String(id))!; }
  count(re: RegExp): number { return this.requests.filter((r) => re.test(r)).length; }

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      void this.handle(req).then(({ status, body, headers, drop }) => {
        if (drop) { res.destroy(); return; }
        res.writeHead(status, { 'content-type': 'application/vnd.api+json', 'x-ratelimit-limit': '300', 'x-ratelimit-remaining': '200', ...headers });
        res.end(JSON.stringify(body));
      });
    });
    await new Promise<void>((r) => this.server!.listen(0, '127.0.0.1', r));
    this.baseUrl = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/v1`;
  }
  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise((r) => this.server?.close(r));
  }
  client(clock: Clock = new FakeClock(), apiKey = API_KEY): LsClient { return new LsClient({ apiKey, baseUrl: this.baseUrl, clock, random: () => 0.5 }); }

  private async handle(req: IncomingMessage): Promise<{ status: number; body?: unknown; headers?: Record<string, string>; drop?: boolean }> {
    const url = new URL(req.url ?? '/', 'http://x');
    const label = `${req.method} ${url.pathname.replace('/v1', '')}${url.search}`;
    this.requests.push(label);
    let raw = '';
    for await (const chunk of req) raw += String(chunk);
    const error = (status: number, detail: string, headers = {}): { status: number; body: unknown; headers: Record<string, string> } =>
      ({ status, headers, body: { errors: [{ status: String(status), title: 'Error', detail }] } });
    if (this.down) return { status: 0, drop: true };
    const fault = this.faults.find((f) => f.times > 0 && f.match.test(label));
    if (fault) {
      fault.times -= 1;
      if (fault.drop === 'before') return { status: 0, drop: true };
      if (fault.status) return error(fault.status, 'injected', fault.headers);
    }
    if (req.headers.authorization !== `Bearer ${API_KEY}`) return error(401, 'Unauthenticated.');
    const [, , type = '', id, sub] = url.pathname.split('/');
    const doc = (t: string, i: string): unknown => ({ type: t, id: i, attributes: this.data.get(t)!.get(i) });

    if (req.method === 'POST' && type === 'webhooks') {
      this.webhooks.push(JSON.parse(raw).data.attributes);
      return { status: 201, body: { data: { type: 'webhooks', id: '1', attributes: {} } } };
    }
    if (id && !sub) {
      const a = this.data.get(type)?.get(id);
      if (!a) return error(404, 'Not found');
      if (req.method === 'DELETE') {
        if (a.payment_processor === 'paypal_locked') return error(422, 'PayPal subscriptions cannot be cancelled here');
        if (!a.cancelled) Object.assign(a, { status: 'cancelled', cancelled: true, ends_at: a.renews_at, updated_at: '2027-02-01T00:00:00.000000Z' });
        this.onCancel?.(id);
      } else if (req.method === 'PATCH') {
        if (JSON.parse(raw).data.attributes.cancelled === false) Object.assign(a, { status: 'active', cancelled: false, ends_at: null });
      }
      if (fault?.drop === 'after') return { status: 0, drop: true };
      return { status: 200, body: { data: doc(type, id) } };
    }
    // Lists
    let ids = sub === 'variants' ? (this.discountScope.get(id!) ?? []) : [...(this.data.get(type)?.keys() ?? [])];
    const t = sub ?? type;
    for (const [k, v] of url.searchParams) {
      const f = /^filter\[(.+)\]$/.exec(k)?.[1];
      if (f) ids = ids.filter((i) => String(this.data.get(t)!.get(i)![f]) === v);
    }
    const size = Math.min(100, Number(url.searchParams.get('page[size]') ?? 10));
    const page = Number(url.searchParams.get('page[number]') ?? 1);
    const lastPage = Math.max(1, Math.ceil(ids.length / size));
    return {
      status: 200,
      body: { data: ids.slice((page - 1) * size, page * size).map((i) => doc(t, i)), meta: { page: { currentPage: page, lastPage, perPage: size, total: ids.length, from: 1, to: size } } },
    };
  }
}

const T = '2026-01-05T00:00:00.000000Z';
export const customer = (over: Attrs = {}): Attrs => ({ store_id: 1, name: 'Ada', email: 'ada@example.com', status: 'subscribed', city: null, region: null, country: 'DE', test_mode: false, ...over });
export const price = (variantId: number, over: Attrs = {}): Attrs => ({
  variant_id: variantId, category: 'subscription', scheme: 'standard', usage_aggregation: null, unit_price: 1900, unit_price_decimal: null, setup_fee_enabled: false,
  setup_fee: null, package_size: 1, tiers: null, renewal_interval_unit: 'month', renewal_interval_quantity: 1, trial_interval_unit: null, trial_interval_quantity: null,
  min_price: null, suggested_price: null, tax_code: 'saas', created_at: T, updated_at: T, ...over,
});
export const variant = (productId: number, over: Attrs = {}): Attrs => ({
  product_id: productId, name: 'Pro', description: '', has_license_keys: false, license_activation_limit: 0, is_license_limit_unlimited: false, license_length_value: 1,
  license_length_unit: 'years', is_license_length_unlimited: false, links: [], sort: 1, status: 'published', test_mode: false, ...over,
});
export const discount = (over: Attrs = {}): Attrs => ({
  store_id: 1, name: 'Launch', code: 'LAUNCH20', amount: 20, amount_type: 'percent', is_limited_to_products: false, is_limited_redemptions: false, max_redemptions: 0,
  starts_at: null, expires_at: null, duration: 'forever', duration_in_months: 1, status: 'published', test_mode: false, ...over,
});
export const subscription = (id: number, over: Attrs = {}): Attrs => ({
  store_id: 1, customer_id: 1, order_id: 1000 + id, order_item_id: 2000 + id, product_id: 1, variant_id: 1, user_email: 'ada@example.com', status: 'active',
  card_brand: 'visa', card_last_four: '4242', payment_processor: 'stripe', pause: null, cancelled: false, trial_ends_at: null, billing_anchor: 15,
  first_subscription_item: { id: 3000 + id, subscription_id: id, price_id: 1, quantity: 1, is_usage_based: false },
  renews_at: '2027-02-15T08:00:00.000000Z', ends_at: null, created_at: '2026-06-15T08:00:00.000000Z', updated_at: '2027-01-02T00:00:00.000000Z', test_mode: false, ...over,
});
export const invoice = (subscriptionId: number, over: Attrs = {}): Attrs => ({
  store_id: 1, subscription_id: subscriptionId, billing_reason: 'renewal', status: 'paid', currency: 'USD', subtotal: 1900, discount_total: 0, tax: 0, tax_inclusive: false,
  total: 1900, created_at: '2027-01-15T08:00:00.000000Z', refunded: false, ...over,
});

/** Store 1 with one product, one variant and one monthly price. */
export function baseStore(ls: FakeLs, currency = 'USD'): void {
  ls.data.clear(); ls.requests.length = 0; ls.faults.length = 0; ls.discountScope.clear(); ls.webhooks = []; ls.down = false; ls.onCancel = undefined;
  ls.put('stores', 1, { name: 'Test store', currency });
  ls.put('products', 1, { store_id: 1, name: 'App', slug: 'app', description: '<p>App</p>', status: 'published', large_thumb_url: null, test_mode: false });
  ls.put('variants', 1, variant(1));
  ls.put('prices', 1, price(1));
}
/** A subscriber with their own email, card and paid invoice. */
export function addSubscriber(ls: FakeLs, id: number, over: Attrs = {}, cust: Attrs = {}): void {
  const email = `buyer${id}@example.com`;
  ls.put('customers', id, customer({ email, ...cust }));
  ls.put('subscriptions', id, subscription(id, { customer_id: id, user_email: email, ...over }));
  ls.put('subscription-invoices', id, invoice(id));
}

export const sign = (body: string | Buffer, secret: string): string => createHmac('sha256', secret).update(body).digest('hex');
