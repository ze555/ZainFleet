import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { Express, Request, RequestHandler, Response } from 'express'
import { roles, type Role, type User, type Vehicle } from '../types'
import { db, transaction, route, fail, audit, type DB } from './db'

const sessionLifetime = 12 * 60 * 60 * 1000
const secure = process.env.NODE_ENV === 'production'
const cookie = secure ? '__Host-zs_session' : 'zs_session'
const cookieOptions = { secure, sameSite: 'lax', httpOnly: true, path: '/' } as const

// 32 MiB per job, with three passes. Keep the work off the HTTP event loop.
function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 ** 2 }, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex')
  return ['scrypt1', salt, (await derive(password, salt)).toString('hex')].join('$')
}

export async function verifyPassword(password: string, encoded?: string) {
  const [version, salt, hash] = (encoded || '').split('$')
  // Unknown usernames take the same expensive path as known accounts.
  const actual = await derive(password, salt || '0'.repeat(32))
  const expected = Buffer.from(hash || '', 'hex')
  return version === 'scrypt1' && actual.length === expected.length && timingSafeEqual(actual, expected)
}

function digest(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function sessionHash(req: Request) {
  const value = req.headers.cookie?.split(';').map(s => s.trim())
    .find(s => s.startsWith(cookie + '='))?.slice(cookie.length + 1)
  return value && /^[a-zA-Z0-9_-]{43}$/.test(value) ? digest(value) : null
}

function normalized(input: unknown) {
  if (typeof input !== 'string') return ''
  return input.normalize('NFC').trim().replace(/\s+/g, ' ')
}

function westernDigits(value: string) {
  return value.replace(/[٠-٩۰-۹]/g, char => String(char.charCodeAt(0) & 15))
}

export function validPassword(input: unknown): input is string {
  return typeof input === 'string' && input.trim().length >= 10 && input.length <= 128
}

const userFields = 'id, username, name, phone, role, active'
const inDelivery = "status IN ('assigned', 'in_transit', 'arrived')"

export function auth(...allowed: Role[]): RequestHandler {
  return async (req, _res, next) => {
    try {
      const hash = sessionHash(req)
      if (!hash) fail(401, 'يرجى تسجيل الدخول')
      const { rows: [user] } = await db.query<User>(
        `SELECT ${userFields} FROM users WHERE active AND id = (
          SELECT user_id FROM sessions WHERE digest=$1 AND expires_at>now()
        )`, [hash])
      if (!user) fail(401, 'انتهت الجلسة، يرجى تسجيل الدخول مجددًا')
      if (allowed.length && !allowed.includes(user.role)) fail(403, 'لا تملك الصلاحية المطلوبة')
      req.user = user
      next()
    } catch (error) { next(error) }
  }
}

async function issueSession(tx: DB, id: number) {
  const token = randomBytes(32).toString('base64url')
  await tx.query('INSERT INTO sessions(digest,user_id,expires_at) VALUES ($1,$2,$3)',
    [digest(token), id, new Date(Date.now() + sessionLifetime).toISOString()])
  return token
}

const login = route(async (req, res) => {
  const username = normalized(req.body?.username)
  const password = req.body?.password
  const message = 'اسم المستخدم أو كلمة المرور غير صحيحة'
  if (!username || username.length > 64 || typeof password !== 'string' || !password || password.length > 128) {
    fail(401, message)
  }
  const { rows: [credentials] } = await db.query<{id: number, password_hash: string}>(
    'SELECT id, password_hash FROM users WHERE lower(username)=lower($1) AND active', [username])
  if (!await verifyPassword(password, credentials?.password_hash)) fail(401, message)

  // Re-check after hashing in case the account was disabled or reset in parallel.
  const { user, token } = await transaction(async tx => {
    const { rows: [user] } = await tx.query<User>(
      `SELECT ${userFields} FROM users WHERE id=$1 AND password_hash=$2 AND active FOR UPDATE`,
      [credentials.id, credentials.password_hash])
    if (!user) fail(401, message)
    await tx.query('DELETE FROM sessions WHERE expires_at <= now() OR digest=$1', [sessionHash(req)])
    await audit(tx, user.username, 'تسجيل الدخول')
    return { user, token: await issueSession(tx, user.id) }
  })
  res.cookie(cookie, token, { ...cookieOptions, maxAge: sessionLifetime })
  res.json(user)
})

const passwordMessage = 'يجب أن تتكون كلمة المرور من 10 إلى 128 حرفًا'
const updatePassword = route(async (req, res) => {
  const { password, currentPassword } = req.body ?? {}
  if (!validPassword(password)) fail(400, passwordMessage)
  if (typeof currentPassword !== 'string' || currentPassword.length > 128) fail(400, 'أدخل كلمة المرور الحالية')
  const { rows: [credentials] } = await db.query<{password_hash: string}>(
    'SELECT password_hash FROM users WHERE id=$1 AND active', [req.user.id])
  if (!await verifyPassword(currentPassword, credentials?.password_hash)) fail(400, 'كلمة المرور الحالية غير صحيحة')
  if (password === currentPassword) fail(400, 'اختر كلمة مرور تختلف عن الحالية')
  const newHash = await hashPassword(password)
  const token = await transaction(async tx => {
    const updated = await tx.query(
      'UPDATE users SET password_hash=$1 WHERE id=$2 AND password_hash=$3 AND active',
      [newHash, req.user.id, credentials.password_hash])
    if (!updated.rowCount) fail(409, 'تغيّرت بيانات الحساب. سجّل الدخول مجددًا')
    await tx.query('DELETE FROM sessions WHERE user_id=$1', [req.user.id])
    await audit(tx, req.user.username, 'تغيير كلمة المرور وإنهاء الجلسات الأخرى')
    return issueSession(tx, req.user.id)
  })
  res.cookie(cookie, token, { ...cookieOptions, maxAge: sessionLifetime })
  res.json({ ok: true })
})

function parseId(req: Request) {
  if (req.params.id === undefined) return null
  const id = Number(req.params.id)
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) fail(400, 'رقم غير صالح')
  return id
}

function checkText(value: string, maximum: number) {
  return value.length >= 2 && value.length <= maximum
    && !/[\p{Cc}\p{Cf}]/u.test(value) && /[\p{L}\p{N}]/u.test(value)
}

function uniqueConflict(error: unknown, message: string): never {
  if ((error as { code?: string })?.code === '23505') fail(409, message)
  throw error
}

// Lock the administrator and target in a consistent order so two administrators
// cannot simultaneously disable each other and leave the system without access.
async function lockAdmin(tx: DB, req: Request, target: number | null = null) {
  const { rows } = await tx.query<User>(
    `SELECT ${userFields} FROM users WHERE id IN ($1, $2) ORDER BY id FOR UPDATE`,
    [req.user.id, target])
  const actor = rows.find(u => u.id === req.user.id)
  if (!actor?.active || actor.role !== 'admin') fail(403, 'لم تعد لديك صلاحية الإدارة')
  const session = await tx.query('SELECT 1 FROM sessions WHERE user_id=$1 AND digest=$2 AND expires_at>now()',
    [req.user.id, sessionHash(req)])
  if (!session.rowCount) fail(401, 'انتهت الجلسة')
  return rows.find(u => u.id === target)
}

const saveUser = route(async (req, res) => {
  const id = parseId(req)
  const username = normalized(req.body?.username).toLowerCase()
  const name = normalized(req.body?.name)
  const phone = westernDigits(normalized(req.body?.phone)).replace(/[\s()-]/g, '')
  const { role, active, password } = req.body ?? {}
  if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(username)) fail(400, 'أدخل اسم مستخدم من 3 إلى 40 محرفًا بالإنجليزية')
  if (!checkText(name, 80)) fail(400, 'أدخل اسمًا صحيحًا من حرفين إلى 80 حرفًا')
  if ((req.body?.phone !== undefined && typeof req.body.phone !== 'string') ||
    (phone && !/^\+?[0-9]{7,15}$/.test(phone))) fail(400, 'أدخل رقم هاتف صحيحًا')
  if (typeof role !== 'string' || !Object.hasOwn(roles, role)) fail(400, 'اختر دورًا صالحًا')
  if (typeof active !== 'boolean') fail(400, 'حالة الحساب مطلوبة')
  if ((!id || password !== undefined) && !validPassword(password)) fail(400, passwordMessage)
  if (id === req.user.id && (!active || role !== 'admin' || password !== undefined)) {
    fail(400, 'لا يمكن تغيير صلاحيات حسابك أو إيقافه. غيّر كلمة المرور من حسابي')
  }
  const hash = password ? await hashPassword(password) : null
  const saved = await transaction(async tx => {
    const current = await lockAdmin(tx, req, id)
    const changes: string[] = []
    let user: User
    if (id) {
      if (!current) fail(404, 'المستخدم غير موجود')
      if (current.username.toLowerCase() !== username) fail(400, 'لا يمكن تعديل اسم المستخدم')
      const roleChanged = role !== current.role
      if (roleChanged || !active) {
        const tasks = await tx.query(`SELECT 1 FROM shipments WHERE
          (driver_id=$1 AND ${inDelivery}) OR
          (customer_id=$1 AND status NOT IN ('cancelled','returned','delivered')) LIMIT 1`, [id])
        if (tasks.rowCount) fail(409, 'هناك شحنات جارية مرتبطة بالحساب. أعد إسنادها أو أنهِها أولًا')
      }
      if (roleChanged || !active || hash) await tx.query('DELETE FROM sessions WHERE user_id=$1', [id])
      if (roleChanged) changes.push('الدور الجديد ' + roles[role as Role])
      if (active !== current.active) changes.push(active ? 'تفعيل الحساب' : 'إيقاف الحساب')
      if (hash) changes.push('إعادة تعيين كلمة المرور')
      user = (await tx.query<User>(
        `UPDATE users SET name=$1, phone=$2, role=$3, active=$4,
          password_hash=COALESCE($5, password_hash) WHERE id=$6 RETURNING ${userFields}`,
        [name, phone, role, active, hash, id])).rows[0]
    } else {
      user = (await tx.query<User>(
        `INSERT INTO users(username,name,phone,role,active,password_hash)
          VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${userFields}`,
        [username, name, phone, role, active, hash])).rows[0]
      changes.push(roles[user.role])
    }
    await audit(tx, req.user.username,
      [id ? 'تعديل حساب ' + username : 'إنشاء حساب ' + username, ...changes].join(' · '))
    return user
  }).catch(error => uniqueConflict(error, 'اسم المستخدم مسجّل مسبقًا'))
  res.json(saved)
})

const saveVehicle = route(async (req, res) => {
  const id = parseId(req)
  const model = normalized(req.body?.model)
  const plate = westernDigits(normalized(req.body?.plate)).toUpperCase()
  const active = req.body?.active
  if (!checkText(model, 80)) fail(400, 'أدخل نوع المركبة وطرازها')
  if (!checkText(plate, 24)) fail(400, 'أدخل رقم لوحة صحيحًا')
  if (typeof active !== 'boolean') fail(400, 'حالة المركبة مطلوبة')
  const saved = await transaction(async tx => {
    await lockAdmin(tx, req)
    if (id) {
      const { rows: [current] } = await tx.query<Vehicle>('SELECT * FROM vehicles WHERE id=$1 FOR UPDATE', [id])
      if (!current) fail(404, 'المركبة غير موجودة')
      if (!active || plate !== current.plate) {
        const tasks = await tx.query(`SELECT 1 FROM shipments WHERE vehicle_id=$1 AND ${inDelivery} LIMIT 1`, [id])
        if (tasks.rowCount) fail(409, 'لا يمكن إيقاف المركبة أو تغيير لوحتها أثناء وجود شحنات مسندة إليها')
      }
    }
    const query = id
      ? 'UPDATE vehicles SET plate=$1, model=$2, active=$3 WHERE id=$4 RETURNING id,plate,model,active'
      : 'INSERT INTO vehicles(plate,model,active) VALUES ($1,$2,$3) RETURNING id,plate,model,active'
    const { rows: [vehicle] } = await tx.query<Vehicle>(query,
      id ? [plate, model, active, id] : [plate, model, active])
    await audit(tx, req.user.username, (id ? 'تعديل مركبة ' : 'إضافة مركبة ') + plate + (active ? '' : ' · متوقفة'))
    return vehicle
  }).catch(error => uniqueConflict(error, 'رقم اللوحة مسجّل مسبقًا'))
  res.json(saved)
})

export function registerAccounts(app: Express) {
  app.post('/api/login', login)
  app.get('/api/me', auth(), (req, res) => { res.json(req.user) })
  app.post('/api/logout', route(async (req: Request, res: Response) => {
    await transaction(async tx => {
      const { rows: [session] } = await tx.query<{user_id: number}>(
        'DELETE FROM sessions WHERE digest=$1 RETURNING user_id', [sessionHash(req)])
      if (session) {
        await tx.query(`DELETE FROM locations WHERE shipment_id IN (
          SELECT id FROM shipments WHERE driver_id=$1 AND status IN ('in_transit','arrived')
        )`, [session.user_id])
      }
    })
    res.clearCookie(cookie, cookieOptions)
    res.json({ ok: true })
  }))
  app.post('/api/profile', auth(), updatePassword)
  app.post(['/api/users', '/api/users/:id'], auth('admin'), saveUser)
  app.post(['/api/vehicles', '/api/vehicles/:id'], auth('admin'), saveVehicle)
  app.get('/api/directory', auth('admin', 'manager', 'warehouse', 'finance'), route(async (req, res) => {
    const admin = req.user.role === 'admin'
    const users = await db.query<User>(`SELECT ${userFields} FROM users
      ${admin ? '' : "WHERE active AND role IN ('driver','customer')"} ORDER BY id DESC`)
    const vehicles = await db.query<Vehicle>(`SELECT id,plate,model,active FROM vehicles
      ${admin ? '' : 'WHERE active'} ORDER BY id DESC`)
    res.json({ users: users.rows, vehicles: vehicles.rows })
  }))
  app.get('/api/audit', auth('admin'), route(async (_req, res) => {
    const { rows } = await db.query('SELECT id,actor,action,created_at FROM audit_log ORDER BY id DESC LIMIT 200')
    res.json(rows)
  }))
}
