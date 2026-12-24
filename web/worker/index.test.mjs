/* Runs the Worker against a real SQLite database: node --test web/worker/index.test.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from './index.js';
import { vi, en, CONSENT_VERSION } from '../src/content.mjs';
import '../calc.js';

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
export function d1(broken = false) {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  return {
    raw: db,
    prepare: (sql) => ({ bind: (...a) => ({ run: () => db.prepare(sql).run(...a) }) }),
    async batch(list) {
      if (broken) throw new Error('D1_ERROR');
      db.exec('BEGIN');
      try { const r = list.map((s) => s.run()); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}
const ORIGIN = 'https://mochipayments.com';
const envFor = (over = {}) => ({ ALLOWED_ORIGINS: ORIGIN, TURNSTILE_HOSTNAMES: 'mochipayments.com', DB: d1(), ...over });
const good = { email: ' Linh@Example.com ', product_url: 'myapp.com/pricing', country: 'VN', provider: 'lemon_squeezy', gmv_band: '1000-4999',
  active_subscribers: 42, target_date: '2027-02-01', intent: true, consent: true, consent_version: CONSENT_VERSION, lang: 'vi' };
const post = (body, env, headers = {}) => worker.fetch(new Request('https://w.test/api/waitlist', { method: 'POST',
  headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }), env);
const count = (env) => env.DB.raw.prepare('SELECT count(*) n FROM waitlist_submissions').get().n;

test('saves a valid entry with its consent text', async () => {
  const env = envFor(), res = await post(good, env), data = await res.json();
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
  const row = env.DB.raw.prepare('SELECT * FROM waitlist_submissions WHERE id = ?').get(data.id);
  assert.equal(row.email, 'linh@example.com');
  assert.equal(row.product_url, 'https://myapp.com/pricing');
  assert.equal(row.intent, 1);
  const c = env.DB.raw.prepare('SELECT * FROM waitlist_consents WHERE submission_id = ?').get(data.id);
  assert.equal(c.consent_text, vi.form.consent);
  assert.equal(c.source, ORIGIN);
});

test('consent wording on the page matches what the Worker records', async () => {
  const env = envFor();
  await post({ ...good, lang: 'en' }, env);
  assert.equal(env.DB.raw.prepare('SELECT consent_text t FROM waitlist_consents').get().t, en.form.consent);
});

test('every option the form offers is accepted, and optional fields can be empty', async () => {
  const env = envFor(), f = vi.form;
  for (const [k, list] of [['country', f.countries], ['provider', f.providers], ['gmv_band', f.bands]]) {
    for (const [v] of list) assert.equal((await post({ ...good, [k]: v, active_subscribers: null, target_date: null }, env)).status, 201, `${k}=${v}`);
  }
  assert.deepEqual(en.form.countries.map((x) => x[0]), f.countries.map((x) => x[0]));
  assert.equal(env.DB.raw.prepare('SELECT count(*) n FROM waitlist_latest').get().n, 1);
});

test('rejects bad input by field name and stores nothing', async () => {
  const env = envFor();
  const cases = {
    email: ['', 'a', 'a@b', 'a@b.', 'a@.com', 'a b@c.com', 'x'.repeat(250) + '@a.com', null, 5, '<x>@a.com'],
    product_url: ['', 'myapp', 'javascript:alert(1)', 'ftp://a.com', 'http://u:p@a.com', 'a b.com', 'http://127.0.0.1', 'x'.repeat(501) + '.com', null],
    country: ['US', '', null, ['VN']], provider: ['x', null], gmv_band: ['100', 0, null],
    active_subscribers: [-1, 1.5, '42', 1000001, true], target_date: ['2020-01-01', '2027-02-30', '2029-01-01', 'soon', 5],
    consent: [false, 'true', null], consent_version: ['1999-01-01', 'constructor', null],
  };
  for (const [k, list] of Object.entries(cases)) for (const v of list) {
    const res = await post({ ...good, [k]: v }, env);
    assert.equal(res.status, 422, `${k}=${JSON.stringify(v)}`);
    assert.deepEqual((await res.json()).fields, [k === 'consent_version' ? 'consent' : k]);
  }
  for (const b of ['null', '[]', '"x"', '{}']) assert.equal((await post(b, env)).status, 422);
  assert.equal((await post('{', env)).status, 400);
  assert.equal(count(env), 0);
});

test('refuses the wrong origin, type, size, path and method', async () => {
  const env = envFor();
  const bad = await post(good, env, { origin: 'https://evil.test' });
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
  assert.equal((await post(good, env, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await post({ ...good, pad: 'x'.repeat(9000) }, env)).status, 413);
  assert.equal((await worker.fetch(new Request('https://w.test/'), env)).status, 404);
  assert.equal((await worker.fetch(new Request('https://w.test/api/waitlist'), env)).status, 405);
  assert.equal((await worker.fetch(new Request('https://w.test/api/waitlist', { method: 'OPTIONS', headers: { origin: ORIGIN } }), env)).status, 204);
  assert.equal(count(env), 0);
});

test('honeypot, rate limit and storage failure never report success', async () => {
  const env = envFor();
  assert.equal((await post({ ...good, contact_fax: '1' }, env)).status, 403);
  assert.equal((await post(good, { ...env, RATE_LIMITER: { limit: async () => ({ success: false }) } })).status, 429);
  assert.equal(count(env), 0);
  const log = console.error; console.error = () => {};
  try { assert.equal((await post(good, envFor({ DB: d1(true) }))).status, 500); } finally { console.error = log; }
});

test('Turnstile, once configured, must pass for this action and host', async () => {
  const real = globalThis.fetch;
  const run = async (answer, token = 't') => {
    globalThis.fetch = async () => { if (answer instanceof Error) throw answer; return Response.json(answer); };
    return (await post({ ...good, turnstile_token: token }, envFor({ TURNSTILE_SECRET: 's' }))).status;
  };
  const pass = { success: true, action: 'waitlist', hostname: 'mochipayments.com' };
  try {
    assert.equal(await run(pass), 201);
    assert.equal(await run(pass, null), 403);
    assert.equal(await run({ ...pass, success: false }), 403);
    assert.equal(await run({ ...pass, hostname: 'evil.test' }), 403);
    assert.equal(await run({ ...pass, action: 'login' }), 403);
    assert.equal(await run(new Error('down')), 403);
  } finally { globalThis.fetch = real; }
});

test('sale maths matches the published example', () => {
  const { sale, daysLeft } = globalThis.MochiCalc;
  const s = sale(3000);
  assert.deepEqual([s.fee, s.reserve, s.converted, s.fxNow, s.now, s.later, s.received, s.cost], [175, 150, 2675, 0, 2675, 150, 2825, 175]);
  const g = sale(3000, 1900);
  assert.deepEqual([g.tax, g.total, g.fee, g.now], [570, 3570, 201, 2649]);
  const idr = sale(3000, 0, 100);
  assert.deepEqual([idr.fxNow, idr.now, idr.later, idr.received], [27, 2648, 148, 2796]);
  assert.equal(daysLeft(new Date(2026, 11, 24, 23, 59)), 97);
  assert.equal(daysLeft(new Date(2027, 2, 31, 12)), 0);
});
