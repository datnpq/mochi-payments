import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import pg from 'pg';

const DEFAULT_DIR = fileURLToPath(new URL('../../db/migrations', import.meta.url));
const FILE_PATTERN = /^(\d{4})_[a-z0-9_]+\.sql$/;
const LOCK_KEY = 7_206_640_031; // arbitrary constant, unique to this runner

export interface MigrateOptions {
  dir?: string;
  /** Applies only migrations up to and including this version, e.g. '0001'. */
  to?: string;
}

/**
 * Applies pending migrations in order, each in its own transaction. Refuses to run when an
 * applied file was edited or removed. Returns the file names applied by this call.
 */
export async function migrate(connectionString: string, options: MigrateOptions = {}): Promise<string[]> {
  const dir = options.dir ?? DEFAULT_DIR;
  const names = (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort();
  const files = await Promise.all(names.map(async (name) => {
    const version = FILE_PATTERN.exec(name)?.[1];
    if (version === undefined) throw new Error(`Bad migration file name: ${name} (expected 0001_name.sql)`);
    const sql = await readFile(path.join(dir, name), 'utf8');
    return { version, name, sql, checksum: createHash('sha256').update(sql).digest('hex') };
  }));
  files.forEach((file, i) => {
    if (files[i - 1]?.version === file.version) throw new Error(`Duplicate migration version ${file.version}`);
  });

  const client = new pg.Client({ connectionString });
  await client.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY, name text NOT NULL, checksum char(64) NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now())`);
    const { rows } = await client.query<{ version: string; name: string; checksum: string }>(
      'SELECT version, name, checksum FROM schema_migrations ORDER BY version');
    const done = new Map(rows.map((row) => [row.version, row]));

    for (const row of rows) {
      const file = files.find((f) => f.version === row.version);
      if (!file) throw new Error(`Applied migration ${row.name} is missing from ${dir}`);
      if (file.checksum !== row.checksum) throw new Error(`Applied migration ${row.name} was modified; add a new migration instead`);
    }
    const latest = rows.at(-1)?.version ?? '';

    for (const file of files) {
      if (done.has(file.version) || (options.to !== undefined && file.version > options.to)) continue;
      if (file.version < latest) throw new Error(`Migration ${file.name} is older than the applied version ${latest}`);
      try {
        await client.query('BEGIN');
        await client.query(file.sql);
        await client.query('INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
          [file.version, file.name, file.checksum]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file.name} failed: ${(error as Error).message}`, { cause: error });
      }
      applied.push(file.name);
    }
  } finally {
    await client.end(); // also releases the advisory lock
  }
  return applied;
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  const url = process.env['DATABASE_URL'];
  if (!url) {
    console.error('DATABASE_URL is required');
    process.exit(1);
  }
  const applied = await migrate(url);
  console.log(applied.length > 0 ? `Applied: ${applied.join(', ')}` : 'Database is up to date');
}
