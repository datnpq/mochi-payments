import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
import pg from 'pg';
import { migrate } from '../../src/db/migrate.ts';
import { createPool, withTx, type Tx } from '../../src/db/pool.ts';
import type { CaptureInput } from '../../src/ledger/payments.ts';

const SERVER_URL = process.env['TEST_DATABASE_URL'] ?? 'postgres://postgres@localhost:54329/postgres';

export interface TestDb {
  url: string;
  pool: pg.Pool;
  tx: <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>;
}

export const T0 = new Date('2027-01-04T10:00:00Z');

/** Creates a database for the calling test scope, runs `seed` on it, and drops it afterwards. Applies 0001 only. */
export function useDatabase(options: { max?: number; seed?: (db: TestDb) => Promise<void> } = {}): TestDb {
  const name = `mochi_test_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(SERVER_URL);
  url.pathname = `/${name}`;
  const db: TestDb = {
    url: url.href,
    pool: undefined as unknown as pg.Pool,
    tx: (fn) => withTx(db.pool, fn),
  };
  const admin = async (sql: string) => {
    const client = new pg.Client({ connectionString: SERVER_URL });
    await client.connect();
    try { await client.query(sql); } finally { await client.end(); }
  };
  before(async () => {
    await admin(`CREATE DATABASE ${name}`);
    await migrate(db.url, { to: '0001' });
    db.pool = createPool(db.url, { max: options.max ?? 20 });
    await options.seed?.(db);
  });
  after(async () => {
    await db.pool?.end();
    // pool.end() can resolve just before the server has closed the sessions.
    for (let attempt = 1; ; attempt++) {
      try {
        return await admin(`DROP DATABASE IF EXISTS ${name}`);
      } catch (error) {
        if (attempt === 50) throw error;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }
  });
  return db;
}

export async function createMerchant(db: TestDb, overrides: Record<string, unknown> = {}): Promise<string> {
  const row: Record<string, unknown> = {
    legal_name: 'Test Vendor Co', display_name: 'Test Vendor', email: 'vendor@example.com', country: 'VN', entity_type: 'company',
    status: 'active', kyb_status: 'approved', kyb_approved_at: T0, tax_form_status: 'valid', payout_currency: 'VND',
    payout_beneficiary_ref: 'ben_test', ...overrides,
  };
  const columns = Object.keys(row);
  const { rows } = await db.pool.query<{ id: string }>(
    `INSERT INTO merchants (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, Object.values(row));
  return rows[0]!.id;
}

/** The $30.00 sale used in the architecture document: $25.00 plus $5.00 tax. */
export function sale(merchantId: string, overrides: Partial<CaptureInput> = {}): CaptureInput {
  return {
    merchantId, acquirer: 'test_acquirer', acquirerPaymentId: `psp_${randomUUID()}`, currency: 'USD',
    grossMinor: 3_000n, taxMinor: 500n, capturedAt: T0, ...overrides,
  };
}

/** Balances that are not zero, as { type: amount } for one currency. */
export async function balances(db: TestDb, currency = 'USD'): Promise<Record<string, bigint>> {
  const { rows } = await db.pool.query<{ type: string; balance: string }>(
    `SELECT type, sum(balance_minor)::text AS balance FROM accounts WHERE currency = $1 GROUP BY type HAVING sum(balance_minor) <> 0`, [currency]);
  return Object.fromEntries(rows.map((r) => [r.type, BigInt(r.balance)]));
}

/** Every currency balances, and every materialised balance equals the sum of its lines. */
export async function assertBooksBalance(db: TestDb): Promise<void> {
  const trial = await db.pool.query('SELECT currency, difference FROM trial_balance WHERE difference <> 0');
  assert.deepEqual(trial.rows, []);
  const drift = await db.pool.query('SELECT * FROM account_balance_drift');
  assert.deepEqual(drift.rows, []);
}
