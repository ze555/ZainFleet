import assert from "node:assert/strict"
import { test } from "node:test"

// This separate test process verifies boot guards without ever opening a production DB.
delete process.env.DATABASE_URL
delete process.env.RAILWAY_PUBLIC_DOMAIN
delete process.env.APP_ORIGIN
delete process.env.DEMO_MODE
process.env.NODE_ENV = "production"

test("production requires HTTPS and explicit persistent storage", async () => {
  const { createApp } = await import("../app")
  await assert.rejects(createApp(), /APP_ORIGIN/)
  process.env.APP_ORIGIN = "http://shipping.example"
  await assert.rejects(createApp(), /APP_ORIGIN/)
  process.env.APP_ORIGIN = "https://shipping.example"
  await assert.rejects(createApp(), /DATABASE_URL/)
})

test("a new non-demo installation only provisions the bootstrap administrator", async () => {
  process.env.NODE_ENV = "test"
  process.env.ADMIN_PASSWORD = "BootstrapPass123"
  const { createApp } = await import("../app")
  const { db, closeDB } = await import("../api/db")
  try {
    await createApp()
    assert.deepEqual((await db.query("SELECT username, role FROM users")).rows, [{ username: "admin", role: "admin" }])
    assert.deepEqual((await db.query("SELECT demo FROM installation")).rows, [{ demo: false }])
    for (const table of ["shipments", "vehicles", "locations", "sessions"]) {
      assert.equal((await db.query(`SELECT 1 FROM ${table} LIMIT 1`)).rowCount, 0)
    }
  } finally {
    await closeDB()
  }
})
