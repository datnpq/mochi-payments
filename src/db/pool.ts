import pg from 'pg';

/** int8 columns are returned as bigint for pools created here; the process-wide pg parsers are left alone. */
const INT8_OID = 20;
const types: pg.CustomTypesConfig = {
  getTypeParser: ((oid: number, format?: 'text' | 'binary') =>
    oid === INT8_OID && format !== 'binary'
      ? (value: string) => BigInt(value)
      : pg.types.getTypeParser(oid, format as 'text')) as pg.CustomTypesConfig['getTypeParser'],
};

export function createPool(connectionString: string, options: pg.PoolConfig = {}): pg.Pool {
  const pool = new pg.Pool({ max: 10, ...options, connectionString, types });
  // An idle connection lost to a restart or failover emits here; without a listener Node.js would exit.
  pool.on('error', (error) => console.error(JSON.stringify({ level: 'error', event: 'pg_idle_client_error', message: error.message })));
  return pool;
}

/** A client that is inside a database transaction. Ledger functions accept only this. */
export type Tx = pg.PoolClient;

const RETRYABLE = new Set(['40001', '40P01']); // serialization_failure, deadlock_detected

/**
 * Runs `fn` in a READ COMMITTED transaction. Deadlock victims are retried, so `fn` must do
 * nothing except database work: call external services before or after, never inside.
 */
export async function withTx<T>(pool: pg.Pool, fn: (tx: Tx) => Promise<T>, maxAttempts = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const client = await pool.connect();
    let broken: Error | undefined;
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch((e: Error) => { broken = e; });
      const code = (error as { code?: string }).code;
      if (code === undefined || !RETRYABLE.has(code) || attempt >= maxAttempts) throw error;
    } finally {
      client.release(broken);
    }
    await new Promise((resolve) => setTimeout(resolve, Math.random() * 20 * 2 ** attempt));
  }
}

/** First row of a query that must return one. */
export function one<T>(rows: readonly T[], what: string): T {
  const row = rows[0];
  if (row === undefined) throw new Error(`${what} not found`);
  return row;
}
