import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { Pool, types } = pg;
// Return numerics / bigints as JS numbers (amounts fit comfortably in float64).
types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)) as any);
types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)) as any);
// Keep DATE columns as plain YYYY-MM-DD strings (no timezone shifting).
types.setTypeParser(1082, (v) => v);

export const APP_TZ = process.env.APP_TIMEZONE || process.env.TZ || 'Africa/Tripoli';
const connectionString = process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/shipping';
const needsSsl = /sslmode=require/.test(connectionString) || process.env.PGSSL === 'true';

export const pool = new Pool({
  connectionString,
  max: Number(process.env.PG_POOL_MAX || 12),
  connectionTimeoutMillis: 15000,
  idleTimeoutMillis: 30000,
  ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
  options: `-c timezone=${APP_TZ}`,
});

pool.on('error', (err) => console.error('[db] idle client error', err.message));

export type Queryable = Pick<pg.PoolClient, 'query'>;

export async function q<T = any>(text: string, params: unknown[] = [], client: Queryable = pool): Promise<T[]> {
  const res = await client.query(text, params as any[]);
  return res.rows as T[];
}

export async function one<T = any>(text: string, params: unknown[] = [], client: Queryable = pool): Promise<T | null> {
  const rows = await q<T>(text, params, client);
  return rows[0] ?? null;
}

export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export async function migrate() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const sql = fs.readFileSync(path.join(here, '..', 'schema.sql'), 'utf8');
  await pool.query(sql);
}

/** Atomic sequence counters used for human-readable codes. */
export async function nextCounter(name: string, client: Queryable = pool): Promise<number> {
  const row = await one<{ value: number }>(
    `INSERT INTO counters(name, value) VALUES ($1, 1)
     ON CONFLICT (name) DO UPDATE SET value = counters.value + 1 RETURNING value`,
    [name],
    client,
  );
  return row!.value;
}

export async function getSetting<T = any>(key: string, fallback: T): Promise<T> {
  const row = await one<{ value: T }>('SELECT value FROM settings WHERE key=$1', [key]);
  return row ? row.value : fallback;
}

export async function setSetting(key: string, value: unknown) {
  await pool.query(
    `INSERT INTO settings(key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
}
