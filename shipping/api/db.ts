import pg from 'pg'
import type { Request, Response, RequestHandler } from 'express'
import type { PGlite } from '@electric-sql/pglite'
import type { User } from '../types'

declare global {
  namespace Express {
    interface Request { user: User }
  }
}

export interface DB {
  query<T = any>(sql: string, params?: any[]): Promise<{ rows: T[], rowCount: number }>
}
const parsers = { 1082: (s: string) => s, 1700: Number } // DATE is a local calendar day. NUMERIC amounts are bounded.
pg.types.setTypeParser(1082, parsers[1082])
pg.types.setTypeParser(1700, parsers[1700])
let pool: pg.Pool | undefined
let memory: PGlite | undefined

export async function connectDB() {
  if (process.env.DATABASE_URL) {
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10,
      options: '-c search_path=zainship', connectionTimeoutMillis: 10000 })
    pool.on('error', (error) => console.error('Idle database connection lost', error.name))
  } else {
    if (process.env.NODE_ENV === 'production') throw Error('Set DATABASE_URL to a dedicated PostgreSQL database.')
    const { PGlite } = await import('@electric-sql/pglite')
    memory = new PGlite({ parsers })
    await memory.query('CREATE SCHEMA zainship')
    await memory.query('SET search_path TO zainship')
  }
}

type Executor = {
  query: (sql: string, params: any[]) => Promise<{rows: any[], rowCount?: number | null, affectedRows?: number}>
}

function wrap(client: Executor): DB {
  return {
    async query(sql, params = []) {
      const result = await client.query(sql, params)
      return { rows: result.rows, rowCount: result.rowCount ?? (result.affectedRows || result.rows.length) }
    },
  }
}

export const db: DB = {
  query(sql, params) {
    if (!pool && !memory) throw Error('Database unavailable')
    return wrap(pool || memory!).query(sql, params)
  }
}

export async function transaction<T>(fn: (tx: DB) => Promise<T>): Promise<T> {
  if (memory) return memory.transaction(tx => fn(wrap(tx)))
  if (!pool) throw Error('Database unavailable')
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(wrap(client))
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

export async function closeDB() {
  await pool?.end()
  await memory?.close()
  pool = undefined
  memory = undefined
}

export async function audit(tx: DB, actor: string, action: string) {
  await tx.query('INSERT INTO audit_log(actor,action) VALUES ($1,$2)', [actor, action])
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
export function fail(status: number, message: string): never {
  throw new HttpError(status, message)
}
export function route(handler: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return (req, res, next) => { handler(req, res).catch(next) }
}
