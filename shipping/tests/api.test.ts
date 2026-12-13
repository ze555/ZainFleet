import assert from "node:assert/strict"
import { once } from "node:events"
import type { Server } from "node:http"
import { after, before, test } from "node:test"
import type { Detail, Directory, Location, NewShipment, Shipment, Tracking, User, Vehicle } from "../types"

// Never connect to a developer's database when running the suite.
process.env.NODE_ENV = "test"
delete process.env.DATABASE_URL
const appOrigin = "https://shipping.example"
process.env.APP_ORIGIN = appOrigin
process.env.ADMIN_PASSWORD = "TestingAdmin123"
process.env.DEMO_PASSWORD = "TestingDemo123"
process.env.DEMO_MODE = "true"

let server: Server
let origin: string
let admin: Account, manager: Account, warehouse: Account, finance: Account, customer: Account, driver: Account
const demoPassword = process.env.DEMO_PASSWORD
const parcel: NewShipment = {
  sender: "أحمد", sender_phone: "0910000011", recipient: "سامر", recipient_phone: "0910000022",
  origin: "طرابلس", destination: "مصراتة", address: "شارع الجامعة", description: "كتب",
  weight: 0.75, pieces: 3, cod: 0, fee: 2.125, due_date: "2099-03-20",
  customer_id: null, notes: "ملاحظات خاصة",
}

class Client {
  constructor(readonly cookie = "") {}

  request(path: string, body?: object, headers: Record<string, string> = {}) {
    return fetch(`${origin}/api${path}`, {
      method: body ? "POST" : "GET", body: JSON.stringify(body),
      headers: { origin: appOrigin, cookie: this.cookie, "content-type": "application/json", ...headers },
    })
  }

  async ok<T = unknown>(path: string, body?: object): Promise<T> {
    const response = await this.request(path, body)
    const result = await response.json()
    assert.ok(response.ok, `${path} returned ${response.status}: ${JSON.stringify(result)}`)
    return result as T
  }

  async denied(path: string, body?: object, status?: number) {
    const response = await this.request(path, body)
    assert.ok(status ? response.status === status : response.status >= 400 && response.status < 500,
      `${path} returned ${response.status}, expected ${status || "4xx"}`)
    assert.ok((await response.json() as {error: string}).error)
  }
}
const guest = new Client()
type Account = Client & { user: User }

async function login(username: string, password = demoPassword): Promise<Account> {
  const result = await guest.request("/login", { username, password })
  assert.equal(result.status, 200, `Login failed for ${username}`)
  const cookie = result.headers.get("set-cookie") || ""
  assert.match(cookie, /HttpOnly/i)
  assert.match(cookie, /SameSite=Lax/i)
  assert.match(result.headers.get("cache-control") || "", /no-store/)
  const user = await result.json() as User
  assert.equal("password_hash" in user, false)
  return Object.assign(new Client(cookie.split(";")[0]), { user })
}

before(async () => {
  const { createApp } = await import("../app")
  const app = await createApp()
  server = app.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  assert.ok(address && typeof address === "object")
  origin = `http://127.0.0.1:${address.port}`
  admin = await login("admin", process.env.ADMIN_PASSWORD)
  manager = await login("manager")
  warehouse = await login("warehouse")
  finance = await login("finance")
  customer = await login("customer")
  driver = await login("driver")
})

after(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()))
  const { closeDB } = await import("../api/db")
  await closeDB()
})

async function createShipment(fields: Partial<NewShipment> = {}) {
  const { shipment, pin } = await manager.ok<{shipment: Shipment, pin: string}>("/shipments", { ...parcel, ...fields })
  assert.equal(shipment.status, "created")
  assert.match(pin, /^\d{6}$/)
  assert.equal("pin_hash" in shipment, false)
  const detail = `/shipments/${shipment.id}`
  const track = `/track/${shipment.code}`
  return { shipment, pin, detail, action: `${detail}/action`, gps: `${detail}/location`, track, confirm: `${track}/confirm` }
}

test("health check, authentication, request origin and content type", async () => {
  assert.equal((await fetch(`${origin}/health`)).status, 200)
  await guest.denied("/shipments", undefined, 401)
  await guest.denied("/login", { username: "manager", password: "bad-password" }, 401)
  await guest.denied("/me", undefined, 401)
  const invalidOrigin = await manager.request("/shipments", parcel, { origin: "https://other.example" })
  assert.equal(invalidOrigin.status, 403)
  const invalidType = await manager.request("/shipments", parcel, { "content-type": "text/plain" })
  assert.equal(invalidType.status, 415)
  await manager.denied("/users", {}, 403)
  await manager.denied("/audit", undefined, 403)
  await driver.denied("/directory", undefined, 403)
  const directory = await manager.ok<Directory>("/directory")
  assert.ok(directory.users.every(u => ["customer", "driver"].includes(u.role) && u.active && !("password_hash" in u)))
})

test("demo recipient can track and confirm the documented sample parcel", async () => {
  const path = "/track/ZS-DEMO-2026"
  const sample = await guest.ok<Tracking>(path)
  assert.equal(sample.status, "arrived")
  assert.ok(sample.location)
  await guest.ok(path + "/confirm", { pin: "246810" })
  for (const account of [driver, customer]) {
    const shipments = await account.ok<Shipment[]>("/shipments")
    assert.equal(shipments.find(s => s.code === sample.code)?.status, "delivered")
  }
})

test("account administration, session revocation, password rotation and logout", async () => {
  const account = { username: "test-profile", name: "ياسين عمر", role: "customer", active: true, password: demoPassword }
  const user = await admin.ok<User>("/users", account)
  assert.equal("password_hash" in user, false)
  await admin.denied("/users", { ...account, username: "TEST-PROFILE" }, 409)
  await admin.denied(`/users/${admin.user.id}`, { ...admin.user, active: false }, 400)
  const session = await login(user.username)
  const password = "ChangedPass123"
  await session.denied("/profile", { currentPassword: "wrong", password }, 400)
  const response = await session.request("/profile", { currentPassword: demoPassword, password })
  assert.ok(response.ok)
  await session.denied("/me", undefined, 401)
  const rotated = new Client(response.headers.get("set-cookie")?.split(";")[0])
  assert.deepEqual(await rotated.ok("/me"), user)
  await rotated.ok("/logout", {})
  await rotated.denied("/me", undefined, 401)
  const current = await login(user.username, password)
  await admin.ok(`/users/${user.id}`, { ...user, active: false })
  await current.denied("/me", undefined, 401)
  await guest.denied("/login", { username: user.username, password }, 401)
  const audit = JSON.stringify(await admin.ok("/audit"))
  assert.ok(audit.includes(user.username))
  assert.ok(!audit.includes(password) && !audit.includes(demoPassword))
})

test("input validation and role-specific shipment visibility", async () => {
  for (const patch of [{ weight: -1 }, { pieces: 1.5 }, { cod: 1.0001 }, { fee: -1 }, { due_date: "2020-01-01" },
    { recipient_phone: "bad" }, { status: "delivered" }, { customer_id: manager.user.id }]) {
    await manager.denied("/shipments", { ...parcel, ...patch })
  }
  for (const account of [warehouse, customer, driver, finance]) await account.denied("/shipments", parcel, 403)
  const linked = await createShipment({
    customer_id: customer.user.id, sender_phone: "٠٩١-٠٠٠٠٠١١", recipient_phone: "۰۹۱ ۰۰۰۰۰۲۲",
  })
  assert.equal(linked.shipment.sender_phone, parcel.sender_phone)
  assert.equal(linked.shipment.recipient_phone, parcel.recipient_phone)
  const other = await createShipment()
  const rows = await customer.ok<Shipment[]>("/shipments")
  assert.equal(rows.find(s => s.id === linked.shipment.id)?.notes, "")
  assert.ok(rows.every(s => s.customer_id === customer.user.id && !("pin_hash" in s) && !("pin" in s)))
  assert.ok(!rows.some(s => s.id === other.shipment.id))
  await customer.denied(other.detail)
  await driver.denied(other.detail, undefined, 404)
  await guest.denied("/track/ZS-UNKNOWN", undefined, 404)
  await manager.denied(other.action, { action: "cancel" })
  await manager.ok(other.action, { action: "cancel", note: "طلب العميل الإلغاء" })
  await warehouse.denied(other.action, { action: "receive" }, 409)
  assert.equal((await manager.ok<Detail>(other.detail)).status, "cancelled")
})

async function crew(suffix: string) {
  const user = await admin.ok<User>("/users", {
    username: `courier-${suffix}`, name: "إسماعيل نور", role: "driver", active: true, password: demoPassword,
  })
  const van = await admin.ok<Vehicle>("/vehicles", { model: "Toyota", plate: `TEST-${suffix}`, active: true })
  const assign = { action: "assign", driver_id: user.id, vehicle_id: van.id }
  return { user, van, assign }
}

type Fix = Location & { shipment_id: number }

test("fleet GPS is restricted, updated in place, and withdrawn on logout", async () => {
  await guest.denied("/fleet", undefined, 401)
  for (const account of [warehouse, driver, customer, finance]) await account.denied("/fleet", undefined, 403)
  const { user, assign } = await crew("005")
  const courier = await login(user.username)
  const { gps, action, detail, track, shipment } = await createShipment()
  const fixes = async (viewer: Account) => (await viewer.ok<Fix[]>("/fleet"))
    .filter(fix => fix.shipment_id === shipment.id)
  for (const step of [{ action: "receive" }, assign, { action: "start" }]) await manager.ok(action, step)
  assert.deepEqual(await fixes(manager), [])
  const position = { lat: 32.88042, lng: 13.17326, accuracy: 11 }
  await courier.ok(gps, { ...position, accuracy: 21 })
  await courier.ok(gps, position)
  for (const viewer of [manager, admin]) {
    const entries = await fixes(viewer)
    assert.equal(entries.length, 1)
    const { updated_at, ...point } = entries[0]
    assert.ok(Number.isFinite(Date.parse(updated_at)))
    assert.deepEqual(point, { ...position, shipment_id: shipment.id })
    assert.equal((await viewer.ok<Detail>(detail)).location?.lat, position.lat)
  }
  for (const viewer of [warehouse, finance]) assert.equal((await viewer.ok<Detail>(detail)).location, null)
  const { db } = await import("../api/db")
  // Age the ephemeral fixture without a 15-minute sleep.
  await db.query("UPDATE locations SET updated_at=now() - interval '16 minutes' WHERE shipment_id=$1", [shipment.id])
  assert.equal((await guest.ok<Tracking>(track)).location, null)
  assert.equal((await manager.ok<Detail>(detail)).location, null)
  assert.deepEqual(await fixes(manager), [])
  await courier.ok(action, { action: "arrive" })
  await courier.ok(gps, position)
  assert.ok((await guest.ok<Tracking>(track)).location)
  assert.equal((await fixes(manager)).length, 1)
  const [upload] = await Promise.all([courier.request(gps, position), courier.ok("/logout", {})])
  assert.ok([200, 401].includes(upload.status))
  await courier.denied(gps, position, 401)
  assert.deepEqual(await fixes(manager), [])
  assert.equal((await guest.ok<Tracking>(track)).location, null)
})

test("delivery with GPS and cash collection, atomic confirmation and settlement", async () => {
  const { user, van, assign } = await crew("001")
  const courier = await login(user.username)
  const { detail, shipment, action, gps, track, confirm, pin } = await createShipment({ cod: 123.125 })
  assert.equal(shipment.fee, parcel.fee)
  assert.equal(shipment.due_date, parcel.due_date)
  await manager.denied(action, assign, 409)
  await warehouse.ok(action, { action: "receive" })
  await warehouse.denied(action, assign, 403)
  await manager.ok(action, assign)
  await admin.denied(`/users/${user.id}`, { ...user, active: false }, 409)
  await admin.denied(`/vehicles/${van.id}`, { ...van, active: false }, 409)
  const tasks = await courier.ok<Shipment[]>("/shipments")
  assert.deepEqual(tasks.map(s => s.id), [shipment.id])
  await driver.denied(action, { action: "start" })
  const position = { lat: 32.825345, lng: 13.118273, accuracy: 10 }
  await courier.denied(gps, position)
  await courier.ok(action, { action: "start" })
  await driver.denied(gps, position)
  await courier.denied(gps, { ...position, lat: 110 })
  await courier.ok(gps, position)
  const staff = await manager.ok<Detail>(detail)
  assert.equal(staff.location?.lat, position.lat)
  assert.equal(staff.cod, 123.125)
  assert.ok(!("pin_hash" in staff) && !("pin" in staff))
  const live = await guest.ok<Tracking>(track)
  assert.equal(live.status, "in_transit")
  assert.equal(live.location?.lat, 32.825)
  assert.equal(live.location.lng, 13.118)
  assert.ok(live.location.accuracy >= 100)
  assert.equal(live.driver_name, "إسماعيل")
  for (const field of ["address", "notes", "sender", "recipient", "sender_phone", "recipient_phone", "pin", "pin_hash"]) {
    assert.equal(field in live, false)
  }
  assert.ok(live.events.every(e => !("note" in e) && !("actor" in e)))
  await driver.denied(`${gps}/stop`, {}, 404)
  await courier.ok(`${gps}/stop`, {})
  assert.equal((await guest.ok<Tracking>(track)).location, null)
  assert.equal((await manager.ok<Detail>(detail)).location, null)
  await courier.ok(gps, position)
  await guest.denied(confirm, { pin }, 409)
  await courier.ok(action, { action: "arrive" })
  await guest.denied(confirm, { pin }, 409)
  await courier.ok(action, { action: "collect" })
  await courier.denied(action, { action: "collect" }, 409)
  await courier.denied(action, { action: "fail", note: "غير متاح" }, 409)
  await finance.denied(action, { action: "settle" }, 409)
  const responses = await Promise.all([guest.request(confirm, { pin }), guest.request(confirm, { pin })])
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409])
  await courier.denied(gps, position)
  const delivered = await guest.ok<Tracking>(track)
  assert.equal(delivered.status, "delivered")
  assert.equal(delivered.location, null)
  assert.equal(delivered.driver_name, null)
  assert.equal(delivered.events.filter(e => e.status === "delivered").length, 1)
  assert.ok(delivered.delivered_at && delivered.collected_at)
  await manager.denied(action, { action: "settle" }, 403)
  await finance.ok(action, { action: "settle" })
  await finance.denied(action, { action: "settle" }, 409)
  assert.ok((await finance.ok<Detail>(detail)).settled_at)
})

test("wrong receipt attempts lock the shipment until an authorized PIN reset", async () => {
  const { assign } = await crew("002")
  const { action, track, confirm, pin } = await createShipment()
  for (const step of [{ action: "receive" }, assign, { action: "start" }, { action: "arrive" }]) await manager.ok(action, step)
  const wrong = pin === "000000" ? "999999" : "000000"
  for (let n = 1; n <= 5; n++) await guest.denied(confirm, { pin: wrong }, n === 5 ? 429 : 400)
  await guest.denied(confirm, { pin }, 429)
  assert.equal((await guest.ok<Tracking>(track)).status, "arrived")
  await warehouse.denied(action, { action: "reset_pin" }, 403)
  const reset = await manager.ok<{pin: string}>(action, { action: "reset_pin" })
  assert.match(reset.pin, /^\d{6}$/)
  await guest.ok(confirm, { pin: reset.pin })
  await manager.denied(action, { action: "reset_pin" }, 409)
  await finance.denied(action, { action: "settle" }, 409)
})

test("conflicting assignment, reassignment, failed delivery, retry and return", async () => {
  const first = await crew("003")
  const second = await crew("004")
  const { action, detail } = await createShipment()
  const extra = await createShipment()
  await warehouse.ok(action, { action: "receive" })
  await warehouse.ok(extra.action, { action: "receive" })
  await manager.ok(action, first.assign)
  await manager.denied(extra.action, { ...second.assign, vehicle_id: first.van.id }, 409)
  await manager.denied(extra.action, { ...second.assign, driver_id: first.user.id }, 409)
  await manager.ok(action, second.assign)
  await manager.ok(extra.action, first.assign)
  assert.equal((await manager.ok<Detail>(detail)).driver_id, second.user.id)
  await manager.ok(action, { action: "start" })
  await manager.denied(action, { action: "fail" })
  await manager.ok(action, { action: "fail", note: "المستلم غير متاح" })
  await warehouse.ok(action, { action: "receive" })
  await warehouse.denied(action, { action: "return" })
  await warehouse.ok(action, { action: "return", note: "إعادة للمرسل" })
  const returned = await manager.ok<Detail>(detail)
  assert.equal(returned.status, "returned")
  assert.ok(returned.events.some(e => e.status === "failed"))
  await manager.denied(action, second.assign, 409)
})
