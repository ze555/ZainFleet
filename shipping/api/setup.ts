import { readFile } from 'node:fs/promises'
import { connectDB, transaction } from './db'
import { hashPassword, validPassword } from './accounts'
import { seed } from './seed'

export async function initialize(demo: boolean) {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8')
  await connectDB()
  await transaction(async tx => {
    if (process.env.DATABASE_URL) {
      await tx.query('SELECT pg_advisory_xact_lock(957823351)')
      await tx.query('CREATE SCHEMA IF NOT EXISTS zainship')
    }
    for (const statement of schema.split(';').filter(s => s.trim())) await tx.query(statement)
    const existing = (await tx.query('SELECT * FROM installation')).rows[0]
    if (existing) {
      if (existing.demo !== demo) throw Error('Demo and production require separate databases.')
      if (existing.schema_version !== 1) throw Error('Incompatible schema version.')
      return
    }
    const password = process.env.ADMIN_PASSWORD
    if (!validPassword(password)) throw Error('Set ADMIN_PASSWORD (10–128 characters) for first startup.')
    await tx.query('INSERT INTO installation(demo, schema_version) VALUES ($1,1)', [demo])
    await tx.query("INSERT INTO users(username, name, role, password_hash) VALUES ('admin',$1,'admin',$2)",
      [demo ? 'أحمد الشيباني' : 'مدير النظام', await hashPassword(password)])
    if (demo) {
      const demoPassword = process.env.DEMO_PASSWORD
      if (!validPassword(demoPassword) || (process.env.NODE_ENV === 'production' && demoPassword === password))
        throw Error('Set a separate DEMO_PASSWORD (10–128 characters).')
      await seed(tx, demoPassword)
    }
  })
}
