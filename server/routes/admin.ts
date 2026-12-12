import { Router } from 'express';
import { one, q, pool } from '../lib/db.js';
import { ah, bad, intParam, notFound, num, oneOf, paging, str, normalizePhone } from '../lib/http.js';
import { hashPassword, requireAuth, requirePerm } from '../lib/auth.js';
import { audit } from '../services/audit.js';
import { companySettings, saveCompanySettings, DEFAULT_SETTINGS } from '../services/settings.js';
import { ROLES, type Role } from '../../shared/domain.js';
import { connectedClients } from '../lib/events.js';

export const adminRouter = Router();

// ------------------- users -------------------
adminRouter.get(
  '/users',
  requirePerm('users.manage'),
  ah(async (_req, res) => {
    res.json(
      await q(
        `SELECT u.id, u.name, u.email, u.phone, u.role, u.active, u.branch_id, u.merchant_id, u.last_login_at, u.created_at, b.name branch_name, m.name merchant_name
           FROM users u LEFT JOIN branches b ON b.id=u.branch_id LEFT JOIN merchants m ON m.id=u.merchant_id ORDER BY u.role, u.name`,
      ),
    );
  }),
);

/** Lightweight staff directory for assignment dropdowns. */
adminRouter.get(
  '/staff',
  requireAuth,
  ah(async (_req, res) => {
    res.json(await q(`SELECT id, name, role FROM users WHERE active AND role NOT IN ('merchant','driver') ORDER BY name`));
  }),
);

adminRouter.post(
  '/users',
  requirePerm('users.manage'),
  ah(async (req, res) => {
    const role = oneOf(req.body, 'role', Object.keys(ROLES) as Role[]);
    if (role === 'driver') throw bad('أضف المندوبين من شاشة الأسطول');
    const email = str(req.body, 'email', { required: true, label: 'البريد' })!.toLowerCase();
    const password = str(req.body, 'password', { required: true, label: 'كلمة المرور' })!;
    if (password.length < 8) throw bad('كلمة المرور يجب أن تكون 8 أحرف على الأقل');
    if (await one('SELECT id FROM users WHERE lower(email)=$1', [email])) throw bad('البريد مستخدم مسبقاً');
    if (role === 'merchant' && !num(req.body, 'merchant_id')) throw bad('حدد العميل المرتبط بالحساب');
    const u = await one(
      `INSERT INTO users(name,email,phone,password_hash,role,branch_id,merchant_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [str(req.body, 'name', { required: true, label: 'الاسم' }), email, normalizePhone(str(req.body, 'phone') || ''), hashPassword(password), role, num(req.body, 'branch_id'), num(req.body, 'merchant_id')],
    );
    await audit(req, 'user.create', 'user', u.id, { role });
    res.status(201).json(u);
  }),
);

adminRouter.patch(
  '/users/:id',
  requirePerm('users.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    if (id === req.user!.id && req.body.active === false) throw bad('لا يمكنك إيقاف حسابك');
    if (id === req.user!.id && req.body.role && req.body.role !== 'admin') throw bad('لا يمكنك تغيير صلاحيتك');
    const u = await one('SELECT * FROM users WHERE id=$1', [id]);
    if (!u) throw notFound();
    const role = req.body.role ? oneOf(req.body, 'role', Object.keys(ROLES) as Role[]) : u.role;
    await pool.query(
      `UPDATE users SET name=COALESCE($1,name), phone=COALESCE($2,phone), role=$3, branch_id=$4, merchant_id=$5, active=COALESCE($6,active),
              token_version = token_version + CASE WHEN $6 = false OR $3 <> role THEN 1 ELSE 0 END WHERE id=$7`,
      [str(req.body, 'name'), str(req.body, 'phone'), role, 'branch_id' in req.body ? num(req.body, 'branch_id') : u.branch_id,
        'merchant_id' in req.body ? num(req.body, 'merchant_id') : u.merchant_id, typeof req.body.active === 'boolean' ? req.body.active : null, id],
    );
    if (req.body.password) {
      if (String(req.body.password).length < 8) throw bad('كلمة المرور يجب أن تكون 8 أحرف على الأقل');
      await pool.query('UPDATE users SET password_hash=$1, token_version=token_version+1 WHERE id=$2', [hashPassword(String(req.body.password)), id]);
    }
    await audit(req, 'user.update', 'user', id, { ...req.body, password: req.body.password ? '***' : undefined });
    res.json({ ok: true });
  }),
);

// ------------------- settings -------------------
adminRouter.get('/settings', requirePerm('settings.manage'), ah(async (_req, res) => res.json(await companySettings())));
adminRouter.put(
  '/settings',
  requirePerm('settings.manage'),
  ah(async (req, res) => {
    const allowed = Object.keys(DEFAULT_SETTINGS);
    const patch = Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => allowed.includes(k)));
    if ('vat_pct' in patch) patch.vat_pct = Math.max(0, Math.min(100, Number(patch.vat_pct) || 0));
    if ('max_attempts' in patch) patch.max_attempts = Math.max(1, Math.min(10, Number(patch.max_attempts) || 3));
    if ('tracking_prefix' in patch) patch.tracking_prefix = String(patch.tracking_prefix).replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 4) || 'ZF';
    const s = await saveCompanySettings(patch);
    await audit(req, 'settings.update', 'settings', null, Object.keys(patch));
    res.json(s);
  }),
);

// ------------------- audit & messages -------------------
adminRouter.get(
  '/audit',
  requirePerm('audit.view'),
  ah(async (req, res) => {
    const { size, offset } = paging(req.query, 50);
    const term = req.query.q ? `%${req.query.q}%` : null;
    res.json(
      await q(
        `SELECT * FROM audit_log WHERE ($1::text IS NULL OR action ILIKE $1 OR user_name ILIKE $1 OR entity_id ILIKE $1) ORDER BY id DESC LIMIT ${size} OFFSET ${offset}`,
        [term],
      ),
    );
  }),
);

adminRouter.get(
  '/messages',
  requirePerm('messages.view'),
  ah(async (req, res) => {
    const { size, offset } = paging(req.query, 50);
    const term = req.query.q ? `%${req.query.q}%` : null;
    res.json(
      await q(
        `SELECT ml.*, s.tracking_no FROM message_log ml LEFT JOIN shipments s ON s.id=ml.shipment_id
          WHERE ($1::text IS NULL OR ml.to_phone ILIKE $1 OR s.tracking_no ILIKE $1) ORDER BY ml.id DESC LIMIT ${size} OFFSET ${offset}`,
        [term],
      ),
    );
  }),
);

adminRouter.get(
  '/system',
  requirePerm('settings.manage'),
  ah(async (_req, res) => {
    const db = await one(`SELECT current_database() db, pg_size_pretty(pg_database_size(current_database())) size, version() version`);
    const counts = await one(`SELECT (SELECT count(*) FROM shipments)::int shipments, (SELECT count(*) FROM users)::int users, (SELECT count(*) FROM location_pings)::int pings`);
    res.json({ db, counts, uptime: process.uptime(), node: process.version, sse_clients: connectedClients(), simulator: process.env.DEMO_MODE !== 'false' });
  }),
);

// ------------------- notifications (any logged-in user) -------------------
export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);
notificationsRouter.get(
  '/',
  ah(async (req, res) => {
    const rows = await q('SELECT * FROM notifications WHERE user_id=$1 ORDER BY id DESC LIMIT 40', [req.user!.id]);
    const unread = await one<{ n: number }>('SELECT count(*)::int n FROM notifications WHERE user_id=$1 AND read_at IS NULL', [req.user!.id]);
    res.json({ rows, unread: unread?.n || 0 });
  }),
);
notificationsRouter.post(
  '/read',
  ah(async (req, res) => {
    const id = req.body.id ? Number(req.body.id) : null;
    await pool.query(`UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL AND ($2::bigint IS NULL OR id=$2)`, [req.user!.id, id]);
    res.json({ ok: true });
  }),
);
