import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { migrate } from '../../src/db/migrate.ts';
import type { Tx } from '../../src/db/pool.ts';
import { CURRENCY_EXPONENT } from '../../src/ledger/money.ts';
import { recordCapture } from '../../src/ledger/payments.ts';
import { assertBooksBalance, createMerchant, sale, T0, useDatabase } from './helpers.ts';

const db = useDatabase();

/** Raw SQL, bypassing the TypeScript checks, to prove the database enforces the rules itself. */
async function rawHeader(tx: Tx): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO transactions (type, idempotency_key, request_hash, effective_at) VALUES ('adjustment', $1, repeat('0', 64), $2) RETURNING id`,
    [randomUUID(), T0]);
  return rows[0]!.id;
}
async function rawAccount(tx: Tx, type: string, currency: string): Promise<string> {
  await tx.query("INSERT INTO accounts (type, currency, normal_side, allow_negative) VALUES ($1, $2, 'debit', true) ON CONFLICT DO NOTHING", [type, currency]);
  const { rows } = await tx.query<{ id: string }>('SELECT id FROM accounts WHERE type = $1 AND currency = $2 AND merchant_id IS NULL', [type, currency]);
  return rows[0]!.id;
}
const rawEntry = (tx: Tx, header: string, account: string, direction: string, amount: number, currency: string) =>
  tx.query('INSERT INTO ledger_entries (transaction_id, account_id, direction, amount_minor, currency) VALUES ($1,$2,$3,$4,$5)',
    [header, account, direction, amount, currency]);

describe('database-enforced ledger rules', () => {
  test('rejects a transaction whose debits and credits differ', async () => {
    await assert.rejects(db.tx(async (tx) => {
      const h = await rawHeader(tx);
      await rawEntry(tx, h, await rawAccount(tx, 'cash_operating', 'USD'), 'debit', 100, 'USD');
      await rawEntry(tx, h, await rawAccount(tx, 'platform_revenue', 'USD'), 'credit', 99, 'USD');
    }), /unbalanced in USD: debits 100, credits 99/);
  });

  test('checks each currency on its own', async () => {
    await assert.rejects(db.tx(async (tx) => {
      const h = await rawHeader(tx);
      await rawEntry(tx, h, await rawAccount(tx, 'cash_operating', 'USD'), 'debit', 100, 'USD');
      await rawEntry(tx, h, await rawAccount(tx, 'platform_revenue', 'EUR'), 'credit', 100, 'EUR');
    }), /unbalanced/);
  });

  test('rejects a header without entries', async () => {
    await assert.rejects(db.tx((tx) => rawHeader(tx)), /at least two entries/);
  });

  test('cannot be evaded by checking constraints early and then adding a line', async () => {
    await assert.rejects(db.tx(async (tx) => {
      const h = await rawHeader(tx);
      const cash = await rawAccount(tx, 'cash_operating', 'USD');
      await tx.query("INSERT INTO ledger_entries (transaction_id, account_id, direction, amount_minor, currency) VALUES ($1,$2,'debit',5,'USD'),($1,$2,'credit',5,'USD')", [h, cash]);
      await tx.query('SET CONSTRAINTS ALL IMMEDIATE');
      await tx.query('SET CONSTRAINTS ALL DEFERRED');
      await rawEntry(tx, h, cash, 'debit', 1, 'USD');
    }), /unbalanced/);
  });

  test('rejects an entry in another currency than its account', async () => {
    await assert.rejects(db.tx(async (tx) => {
      const h = await rawHeader(tx);
      await rawEntry(tx, h, await rawAccount(tx, 'cash_operating', 'USD'), 'debit', 100, 'EUR');
    }), /foreign key/);
  });

  test('rejects lines added to a committed transaction', async () => {
    const merchantId = await createMerchant(db);
    const { transactionId } = await db.tx((tx) => recordCapture(tx, sale(merchantId)));
    await assert.rejects(db.tx(async (tx) => {
      const cash = await rawAccount(tx, 'cash_operating', 'USD');
      await tx.query("INSERT INTO ledger_entries (transaction_id, account_id, direction, amount_minor, currency) VALUES ($1,$2,'debit',5,'USD'),($1,$2,'credit',5,'USD')", [transactionId, cash]);
    }), /already committed/);
  });

  test('blocks UPDATE, DELETE and TRUNCATE, even for the table owner', async () => {
    const merchantId = await createMerchant(db);
    await db.tx((tx) => recordCapture(tx, sale(merchantId)));
    for (const sql of [
      'UPDATE ledger_entries SET amount_minor = amount_minor + 1', 'DELETE FROM ledger_entries', 'TRUNCATE ledger_entries',
      "UPDATE transactions SET description = 'edited'", 'DELETE FROM transactions', 'TRUNCATE transactions CASCADE',
    ]) {
      await assert.rejects(db.pool.query(sql), /immutable/, sql);
      await assert.rejects(db.tx(async (tx) => {
        await tx.query('SET LOCAL session_replication_role = replica');
        await tx.query(sql);
      }), /immutable/, `${sql} in replica mode`);
    }
  });

  test('blocks direct balance changes and forces new accounts to start at zero', async () => {
    await assert.rejects(db.pool.query('UPDATE accounts SET balance_minor = balance_minor + 1'), /only by posting/);
    const { rows } = await db.pool.query(
      "INSERT INTO accounts (type, currency, normal_side, allow_negative, balance_minor) VALUES ('cash_operating', 'GBP', 'credit', false, 999) RETURNING balance_minor, normal_side");
    assert.deepEqual(rows[0], { balance_minor: 0n, normal_side: 'debit' });
  });

  test('requires a merchant on merchant accounts and forbids one on platform accounts', async () => {
    await assert.rejects(db.pool.query("INSERT INTO accounts (type, currency, normal_side, allow_negative) VALUES ('available', 'USD', 'credit', true)"), /scope merchant/);
    const merchantId = await createMerchant(db);
    await assert.rejects(db.pool.query("INSERT INTO accounts (type, merchant_id, currency, normal_side, allow_negative) VALUES ('tax_payable', $1, 'USD', 'credit', true)", [merchantId]), /scope platform/);
  });

  test('keeps the reserve inside 5-10% and 60-90 days', async () => {
    await assert.rejects(createMerchant(db, { reserve_bps: 499 }), /reserve_bps/);
    await assert.rejects(createMerchant(db, { reserve_days: 91 }), /reserve_days/);
  });
});

describe('roles', () => {
  test('the service role can post but cannot rewrite the ledger or balances', async () => {
    const merchantId = await createMerchant(db);
    await db.tx(async (tx) => {
      await tx.query('SET LOCAL ROLE mochi_app');
      await recordCapture(tx, sale(merchantId));
    });
    for (const sql of ['UPDATE ledger_entries SET amount_minor = 1', 'DELETE FROM transactions', 'UPDATE accounts SET balance_minor = 0']) {
      await assert.rejects(db.tx(async (tx) => { await tx.query('SET LOCAL ROLE mochi_app'); await tx.query(sql); }), /permission denied/, sql);
    }
  });

  test('a vendor session sees only its own rows and none of the platform lines', async () => {
    const [mine, other] = [await createMerchant(db), await createMerchant(db)];
    await db.tx((tx) => recordCapture(tx, sale(mine)));
    await db.tx((tx) => recordCapture(tx, sale(other)));
    const seen = await db.tx(async (tx) => {
      await tx.query('SET LOCAL ROLE mochi_merchant_read');
      const blank = (await tx.query('SELECT 1 FROM payments')).rowCount;
      await tx.query("SELECT set_config('app.merchant_id', $1, true)", [mine]);
      return {
        blank,
        merchants: (await tx.query('SELECT id FROM merchants')).rows,
        payments: (await tx.query('SELECT merchant_id FROM payments')).rows,
        accounts: (await tx.query('SELECT a.type FROM ledger_entries e JOIN accounts a ON a.id = e.account_id ORDER BY 1')).rows,
      };
    });
    assert.deepEqual(seen, {
      blank: 0, merchants: [{ id: mine }], payments: [{ merchant_id: mine }], accounts: [{ type: 'pending' }, { type: 'rolling_reserve' }],
    });
  });
});

describe('migrations', () => {
  test('are applied once and refuse edited files', async () => {
    assert.deepEqual(await migrate(db.url, { to: '0001' }), []);
    const dir = await mkdtemp(path.join(os.tmpdir(), 'mochi-migrations-'));
    try {
      await cp('db/migrations/0001_core_ledger.sql', path.join(dir, '0001_core_ledger.sql'));
      assert.deepEqual(await migrate(db.url, { dir }), []);
      await writeFile(path.join(dir, '0002_bad.sql'), 'CREATE TABLE half_done (id int); SELECT 1/0;');
      await assert.rejects(migrate(db.url, { dir }), /0002_bad.sql failed: division by zero/);
      assert.equal((await db.pool.query("SELECT to_regclass('half_done') AS t")).rows[0].t, null);
      await rm(path.join(dir, '0002_bad.sql'));
      await writeFile(path.join(dir, '0001_core_ledger.sql'), '-- edited');
      await assert.rejects(migrate(db.url, { dir }), /was modified/);
    } finally {
      await rm(dir, { recursive: true });
    }
  });

  test('currency exponents match the TypeScript table', async () => {
    const { rows } = await db.pool.query<{ code: string; exponent: number }>('SELECT code, exponent FROM currencies');
    assert.deepEqual(Object.fromEntries(rows.map((r) => [r.code, r.exponent])), CURRENCY_EXPONENT);
  });

  test('the books balance after everything above', () => assertBooksBalance(db));
});
