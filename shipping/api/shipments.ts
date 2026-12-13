import { randomBytes, randomInt } from 'node:crypto'
import type { Express } from 'express'
import type { Detail, NewShipment, Shipment, Status, Tracking, User } from '../types'
import { rules } from '../actionRules'
import { auth, hashPassword, verifyPassword, sessionHash } from './accounts'
import { audit, db, fail, route, transaction, type DB } from './db'
import {
  actionInput, idFrom, positionInput, shipmentInput, trackingCode, type ActionInput,
} from './shipmentRules'

// The tracking URL is a bearer credential. Use 100 random bits, independent of the
// database id and the six-digit one-time code issued separately to the sender.
function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const letters = Array.from(randomBytes(20), value => alphabet[value & 31]).join('')
  return 'ZS-' + letters.match(/.{4}/g)!.join('-')
}

function makePin() {
  return randomInt(100000, 1000000).toString()
}

// Keep the public, account and database projections separate. Even a privileged
// session must never receive PIN hashes, counters or lock metadata.
const columns = `
  s.id, s.code, s.status, s.sender, s.sender_phone, s.recipient, s.recipient_phone,
  s.origin, s.destination, s.address, s.description, s.weight, s.pieces, s.cod, s.fee,
  s.due_date::text AS due_date, s.customer_id, s.created_at, s.updated_at,
  s.driver_id, d.name AS driver_name, s.vehicle_id, v.plate,
  s.delivered_at, s.settled_at, s.collected_at`
const joins = `
  FROM shipments s
  LEFT JOIN users d ON d.id = s.driver_id
  LEFT JOIN vehicles v ON v.id = s.vehicle_id`

async function list(user: User) {
  const customer = user.role === 'customer'
  const filter = customer ? 'WHERE s.customer_id = $1' : user.role === 'driver' ? 'WHERE s.driver_id = $1' : ''
  const result = await db.query<Shipment>(`
    SELECT ${columns}, ${customer ? "''" : 's.notes'} AS notes ${joins}
    ${filter} ORDER BY s.created_at DESC, s.id DESC`, filter ? [user.id] : [])
  return result.rows
}

async function detail(id: number, user: User) {
  const { rows } = await db.query<Detail>(`
    SELECT ${columns}, s.notes,
      (SELECT COALESCE(json_agg(json_build_object(
        'id', e.id, 'status', e.status, 'actor', e.actor, 'note', e.note,
        'created_at', e.created_at) ORDER BY e.id), '[]'::json)
       FROM shipment_events e WHERE e.shipment_id = s.id) AS events,
      CASE WHEN l.shipment_id IS NOT NULL THEN json_build_object(
        'lat', l.lat, 'lng', l.lng, 'accuracy', l.accuracy, 'updated_at', l.updated_at) END AS location
    ${joins}
    LEFT JOIN locations l ON $3::boolean AND l.shipment_id = s.id AND s.status IN ('in_transit','arrived')
      AND l.updated_at >= now() - interval '15 minutes'
    WHERE s.id = $1 AND ($2::int IS NULL OR s.driver_id = $2)`, [id, driverScope(user),
      ['admin', 'manager', 'driver'].includes(user.role)])
  if (!rows[0]) fail(404, 'لم يتم العثور على الشحنة')
  return rows[0]
}

async function track(code: string) {
  // Only publish status changes, never internal notes or actors. Coarsen the GPS fix
  // and suppress it once it is stale or the driver no longer has the shipment.
  const { rows } = await db.query<Tracking>(`
    SELECT s.code, s.origin, s.destination, s.due_date::text AS due_date, s.status,
      s.cod, s.collected_at, s.delivered_at,
      CASE WHEN s.status IN ('in_transit','arrived') THEN split_part(d.name, ' ', 1) END AS driver_name,
      CASE WHEN s.status IN ('in_transit','arrived') THEN v.plate END AS plate,
      CASE WHEN l.shipment_id IS NOT NULL THEN json_build_object(
        'lat', round(l.lat::numeric,3), 'lng', round(l.lng::numeric,3),
        'accuracy', greatest(100,l.accuracy), 'updated_at', l.updated_at) END AS location,
      (SELECT COALESCE(json_agg(json_build_object(
        'status', e.status, 'created_at', e.created_at) ORDER BY e.id), '[]'::json)
       FROM (SELECT id, status, created_at, lag(status) OVER (ORDER BY id) AS prior
             FROM shipment_events WHERE shipment_id = s.id) e
       WHERE e.status IS DISTINCT FROM e.prior) AS events
    ${joins}
    LEFT JOIN locations l ON l.shipment_id = s.id AND s.status IN ('in_transit','arrived')
      AND l.updated_at >= now() - interval '15 minutes'
    WHERE s.code = $1`, [code])
  if (!rows[0]) fail(404, 'لم يتم العثور على الشحنة')
  return rows[0]
}

function actorName(user: User) {
  return `${user.name} (@${user.username})`
}

async function record(tx: DB, id: number, status: Status, actor: string, label: string, note = '') {
  await tx.query(`INSERT INTO shipment_events (shipment_id, status, actor, note)
    VALUES ($1, $2, $3, $4)`, [id, status, actor, [label, note].filter(Boolean).join(' • ')])
  await audit(tx, actor, `${label} · شحنة #${id}`)
}

async function create(user: User, input: NewShipment) {
  const pin = makePin()
  const hash = await hashPassword(pin)
  return transaction(async tx => {
    if (input.customer_id !== null) {
      const { rowCount } = await tx.query(
        "SELECT id FROM users WHERE id = $1 AND role = 'customer' AND active FOR UPDATE", [input.customer_id])
      if (!rowCount) fail(400, 'حساب العميل غير متاح')
    }
    const inserted = await tx.query<{ id: number }>(`
      INSERT INTO shipments (
        code, status, sender, sender_phone, recipient, recipient_phone, origin, destination, address,
        description, weight, pieces, cod, fee, due_date, customer_id, notes, pin_hash
      ) VALUES ($1, 'created', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
      RETURNING id`, [
      makeCode(), input.sender, input.sender_phone, input.recipient, input.recipient_phone,
      input.origin, input.destination, input.address, input.description, input.weight,
      input.pieces, input.cod, input.fee, input.due_date, input.customer_id, input.notes, hash,
    ])
    const id = inserted.rows[0].id
    await record(tx, id, 'created', actorName(user), 'إنشاء الشحنة')
    const result = await tx.query<Shipment>(`SELECT ${columns}, s.notes ${joins} WHERE s.id = $1`, [id])
    return { shipment: result.rows[0], pin }
  })
}

function driverScope(user: User) {
  return user.role === 'driver' ? user.id : null
}

type Locked = Pick<Shipment, 'id' | 'status' | 'driver_id' | 'vehicle_id' | 'cod' | 'collected_at' | 'settled_at'>

// Serialise each state change with reassignment, location writes and receipt checks.
// A stale request from a previous driver must also fail after waiting for the lock.
async function lock(tx: DB, id: number, user: User) {
  const { rows } = await tx.query<Locked>(`
    SELECT id, status, driver_id, vehicle_id, cod, collected_at, settled_at
    FROM shipments WHERE id = $1 AND ($2::int IS NULL OR driver_id = $2) FOR UPDATE`,
  [id, driverScope(user)])
  if (!rows[0]) fail(404, 'لم يتم العثور على الشحنة')
  return rows[0]
}

async function assign(tx: DB, id: number, input: ActionInput) {
  const { driver_id, vehicle_id } = input
  if (!driver_id || !vehicle_id) fail(400, 'اختر مندوبًا ومركبة')
  const driver = await tx.query<{ name: string }>(
    "SELECT name FROM users WHERE id = $1 AND role = 'driver' AND active FOR UPDATE", [driver_id])
  const vehicle = await tx.query<{ plate: string }>(
    'SELECT plate FROM vehicles WHERE id = $1 AND active FOR UPDATE', [vehicle_id])
  if (!driver.rowCount || !vehicle.rowCount) fail(400, 'المندوب أو المركبة غير متاح')
  // Many parcels can share a trip, but one vehicle cannot serve two drivers at once.
  const conflicts = await tx.query(`
    SELECT id FROM shipments WHERE id <> $1 AND status IN ('assigned','in_transit','arrived')
      AND ((driver_id = $2 AND vehicle_id <> $3) OR (vehicle_id = $3 AND driver_id <> $2))
    LIMIT 1`, [id, driver_id, vehicle_id])
  if (conflicts.rowCount) fail(409, 'المندوب أو المركبة مرتبط بإسناد نشط مختلف')
  return { driverId: driver_id, vehicleId: vehicle_id, label: `${driver.rows[0].name} • ${vehicle.rows[0].plate}` }
}

async function change(id: number, user: User, input: ActionInput) {
  const { action, note } = input
  const rule = rules[action]
  if (!rule.roles.includes(user.role)) fail(403, 'ليس لديك صلاحية تنفيذ هذا الإجراء')
  if (rule.reason && !note) fail(400, 'يرجى كتابة سبب الإجراء')
  return transaction(async tx => {
    const shipment = await lock(tx, id, user)
    if (!rule.from.includes(shipment.status)) fail(409, 'هذا الإجراء غير متاح لحالة الشحنة الحالية')
    if (action === 'fail' && shipment.collected_at) fail(409, 'تم تحصيل المبلغ بالفعل. يلزم تأكيد المستلم')
    if (action === 'collect' && (!shipment.cod || shipment.collected_at)) fail(409, 'لا يوجد مبلغ مستحق للتحصيل')
    if (action === 'settle' && (!shipment.collected_at || shipment.settled_at)) fail(409, 'لا يوجد مبلغ محصّل بانتظار التسوية')

    const status = rule.next ?? shipment.status
    let driverId = shipment.driver_id
    let vehicleId = shipment.vehicle_id
    let label = rule.label
    if (action === 'assign') {
      if (driverId === input.driver_id && vehicleId === input.vehicle_id) fail(409, 'الإسناد لم يتغيّر')
      const assignment = await assign(tx, id, input)
      label += ' • ' + assignment.label
      driverId = assignment.driverId
      vehicleId = assignment.vehicleId
    } else if (action === 'receive') {
      driverId = vehicleId = null
    }

    const pin = action === 'reset_pin' ? makePin() : null
    const hash = pin ? await hashPassword(pin) : action === 'return' || action === 'cancel' ? '' : null
    await tx.query(`
      UPDATE shipments SET status = $2, driver_id = $3, vehicle_id = $4, updated_at = now(),
        collected_at = CASE WHEN $5 = 'collect' THEN now() ELSE collected_at END,
        settled_at = CASE WHEN $5 = 'settle' THEN now() ELSE settled_at END,
        pin_hash = COALESCE($6::text, pin_hash),
        pin_attempts = CASE WHEN $6 IS NOT NULL THEN 0 ELSE pin_attempts END,
        pin_locked_until = CASE WHEN $6 IS NOT NULL THEN NULL ELSE pin_locked_until END
      WHERE id = $1`, [id, status, driverId, vehicleId, action, hash])
    if (action === 'fail') await clearLocation(tx, id)
    await record(tx, id, status, actorName(user), label, note)
    return pin ? { pin } : { ok: true }
  })
}

async function clearLocation(tx: DB, id: number) {
  await tx.query('DELETE FROM locations WHERE shipment_id = $1', [id])
}

async function position(id: number, user: User, point: unknown, digest: string | null) {
  await transaction(async tx => {
    // Serialize in-flight GPS uploads with logout so a revoked session cannot recreate the fix.
    const session = await tx.query('SELECT 1 FROM sessions WHERE digest=$1 AND user_id=$2 AND expires_at>now() FOR SHARE',
      [digest, user.id])
    if (!session.rowCount) fail(401, 'انتهت الجلسة')
    const { status } = await lock(tx, id, user)
    if (status !== 'in_transit' && status !== 'arrived') fail(409, 'مشاركة الموقع متاحة أثناء التوصيل فقط')
    if (point === null) return clearLocation(tx, id)
    const parsed = positionInput.safeParse(point)
    if (!parsed.success) fail(400, 'بيانات الموقع غير صالحة')
    const { lat, lng, accuracy } = parsed.data
    await tx.query(`
      INSERT INTO locations (shipment_id, lat, lng, accuracy) VALUES ($1, $2, $3, $4)
      ON CONFLICT (shipment_id) DO UPDATE SET
        lat = EXCLUDED.lat, lng = EXCLUDED.lng, accuracy = EXCLUDED.accuracy, updated_at = now()`,
    [id, lat, lng, accuracy])
  })
  return { ok: true }
}

type Receipt = Pick<Locked, 'id' | 'status' | 'cod' | 'collected_at'> & {
  pin_hash: string; pin_attempts: number; locked: boolean
}

async function confirm(code: string, pin: unknown) {
  if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) fail(400, 'أدخل رمز الاستلام المكوّن من ستة أرقام')
  // Persist failed attempts before returning an error. The lockout follows the
  // shipment across all sessions and application instances.
  const result = await transaction(async tx => {
    const { rows } = await tx.query<Receipt>(`
      SELECT id, status, cod, collected_at, pin_hash, pin_attempts, pin_locked_until > now() AS locked
      FROM shipments WHERE code = $1 FOR UPDATE`, [code])
    const s = rows[0]
    if (!s) fail(404, 'لم يتم العثور على الشحنة')
    if (s.status !== 'arrived') fail(409, 'الشحنة ليست بانتظار الاستلام')
    if (s.cod > 0 && !s.collected_at) fail(409, 'انتظر تسجيل تحصيل المبلغ قبل تأكيد الاستلام')
    if (s.locked) return 'locked'
    if (!await verifyPassword(pin, s.pin_hash)) {
      const limit = s.pin_attempts + 1 >= 5
      await tx.query(`UPDATE shipments SET pin_attempts = $2,
        pin_locked_until = CASE WHEN $3 THEN now() + interval '15 minutes' ELSE NULL END
        WHERE id = $1`, [s.id, limit ? 0 : s.pin_attempts + 1, limit])
      if (limit) await audit(tx, 'المستلم', `تعليق تأكيد الاستلام مؤقتًا · شحنة #${s.id}`)
      return limit ? 'locked' : 'incorrect'
    }
    await tx.query(`
      UPDATE shipments SET status = 'delivered', delivered_at = now(), updated_at = now(),
        pin_hash = '', pin_attempts = 0, pin_locked_until = NULL WHERE id = $1`, [s.id])
    await clearLocation(tx, s.id)
    await record(tx, s.id, 'delivered', 'المستلم', 'تأكيد الاستلام بالرمز')
    return 'confirmed'
  })
  if (result === 'locked') fail(429, 'تجاوزت عدد المحاولات المسموح به. انتظر 15 دقيقة أو تواصل مع شركة الشحن')
  if (result === 'incorrect') fail(400, 'رمز الاستلام غير صحيح')
  return { ok: true }
}

export function registerShipments(app: Express) {
  app.get('/api/shipments', auth(), route(async (req, res) => {
    res.json(await list(req.user))
  }))
  app.get('/api/shipments/:id', auth('admin', 'manager', 'warehouse', 'finance', 'driver'), route(async (req, res) => {
    res.json(await detail(idFrom(req.params.id), req.user))
  }))
  app.post('/api/shipments', auth('admin', 'manager'), route(async (req, res) => {
    const parsed = shipmentInput.safeParse(req.body)
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0]
      if (field === 'sender_phone' || field === 'recipient_phone') {
        const person = field === 'sender_phone' ? 'المرسل' : 'المستلم'
        fail(400, `أدخل رقم هاتف ${person} من 7 إلى 15 رقمًا`)
      }
      if (field === 'due_date') fail(400, 'اختر اليوم أو تاريخًا لاحقًا للتسليم')
      if (field === 'fee' || field === 'cod') fail(400, 'أدخل مبلغًا غير سالب بثلاث منازل عشرية على الأكثر')
      fail(400, 'تحقق من بيانات الشحنة والحقول المطلوبة')
    }
    res.status(201).json(await create(req.user, parsed.data))
  }))
  app.post('/api/shipments/:id/action', auth(), route(async (req, res) => {
    const parsed = actionInput.safeParse(req.body)
    if (!parsed.success) fail(400, 'بيانات الإجراء غير صالحة')
    res.json(await change(idFrom(req.params.id), req.user, parsed.data))
  }))
  app.post('/api/shipments/:id/location', auth('driver'), route(async (req, res) => {
    res.json(await position(idFrom(req.params.id), req.user, req.body, sessionHash(req)))
  }))
  app.post('/api/shipments/:id/location/stop', auth('driver'), route(async (req, res) => {
    res.json(await position(idFrom(req.params.id), req.user, null, sessionHash(req)))
  }))
  app.get('/api/track/:code', route(async (req, res) => {
    res.json(await track(trackingCode(req.params.code)))
  }))
  app.post('/api/track/:code/confirm', route(async (req, res) => {
    res.json(await confirm(trackingCode(req.params.code), req.body?.pin))
  }))
}
