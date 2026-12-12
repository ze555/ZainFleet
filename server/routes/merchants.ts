import crypto from 'node:crypto';
import { Router } from 'express';
import { one, q, tx, pool } from '../lib/db.js';
import { ah, bad, intParam, notFound, num, oneOf, str, normalizePhone } from '../lib/http.js';
import { hashPassword, requirePerm } from '../lib/auth.js';
import { audit } from '../services/audit.js';
import { codeFor } from '../services/shipments.js';

export const merchantsRouter = Router();
export const newApiKey = () => `zf_live_${crypto.randomBytes(20).toString('hex')}`;

merchantsRouter.get(
  '/',
  requirePerm('merchants.view', 'shipments.create'),
  ah(async (req, res) => {
    const term = req.query.q ? `%${req.query.q}%` : null;
    res.json(
      await q(
        `SELECT m.id, m.code, m.name, m.contact_name, m.phone, m.email, m.city, m.address, m.status, m.discount_pct, m.settlement_cycle, m.created_at,
           count(s.id)::int shipments,
           count(s.id) FILTER (WHERE s.status='delivered')::int delivered,
           count(s.id) FILTER (WHERE s.created_at >= date_trunc('month', now()))::int month_shipments,
           coalesce(sum(s.cod_amount) FILTER (WHERE s.cod_status IN ('collected','handed_over')),0) cod_due,
           coalesce(sum(s.total_fee) FILTER (WHERE s.status='delivered'),0) revenue
         FROM merchants m LEFT JOIN shipments s ON s.merchant_id=m.id
         WHERE ($1::text IS NULL OR m.name ILIKE $1 OR m.code ILIKE $1 OR m.phone ILIKE $1)
         GROUP BY m.id ORDER BY m.status, count(s.id) DESC`,
        [term],
      ),
    );
  }),
);

merchantsRouter.get(
  '/:id',
  requirePerm('merchants.view'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const m = await one('SELECT * FROM merchants WHERE id=$1', [id]);
    if (!m) throw notFound('العميل غير موجود');
    const [stats, users, settlements, monthly] = await Promise.all([
      one(
        `SELECT count(*)::int total,
           count(*) FILTER (WHERE status='delivered')::int delivered,
           count(*) FILTER (WHERE status IN ('returned','returning'))::int returned,
           count(*) FILTER (WHERE status NOT IN ('delivered','returned','cancelled'))::int open,
           coalesce(sum(cod_amount) FILTER (WHERE cod_status IN ('collected','handed_over')),0) cod_due,
           coalesce(sum(cod_amount) FILTER (WHERE cod_status='settled'),0) cod_settled,
           coalesce(sum(total_fee) FILTER (WHERE status='delivered'),0) revenue
         FROM shipments WHERE merchant_id=$1`,
        [id],
      ),
      q('SELECT id, name, email, phone, active, last_login_at FROM users WHERE merchant_id=$1', [id]),
      q('SELECT * FROM settlements WHERE merchant_id=$1 ORDER BY created_at DESC LIMIT 20', [id]),
      q(
        `SELECT to_char(date_trunc('month', created_at),'YYYY-MM') AS month, count(*)::int shipments, count(*) FILTER (WHERE status='delivered')::int delivered
           FROM shipments WHERE merchant_id=$1 AND created_at >= now() - interval '6 months' GROUP BY 1 ORDER BY 1`,
        [id],
      ),
    ]);
    res.json({ ...m, stats, users, settlements, monthly });
  }),
);

const params = (b: any) => [
  str(b, 'name', { required: true, label: 'اسم العميل' }),
  str(b, 'contact_name'),
  normalizePhone(str(b, 'phone', { required: true, label: 'الهاتف' })!),
  str(b, 'email'),
  str(b, 'city'),
  str(b, 'address'),
  num(b, 'lat'),
  num(b, 'lng'),
  num(b, 'discount_pct', { def: 0, min: 0, max: 100 }),
  oneOf(b, 'settlement_cycle', ['daily', 'weekly', 'biweekly', 'monthly'] as const, 'weekly'),
  str(b, 'bank_name'),
  str(b, 'iban'),
  oneOf(b, 'status', ['active', 'suspended'] as const, 'active'),
  str(b, 'notes'),
];

merchantsRouter.post(
  '/',
  requirePerm('merchants.manage'),
  ah(async (req, res) => {
    const b = req.body;
    const out = await tx(async (c) => {
      const code = await codeFor('M', 'merchant', c, 4);
      const m = await one(
        `INSERT INTO merchants(name,contact_name,phone,email,city,address,lat,lng,discount_pct,settlement_cycle,bank_name,iban,status,notes,code,api_key)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
        [...params(b), code, newApiKey()],
        c,
      );
      if (b.login_email && b.login_password) {
        if (String(b.login_password).length < 6) throw bad('كلمة مرور البوابة قصيرة');
        const exists = await one('SELECT id FROM users WHERE lower(email)=lower($1)', [b.login_email], c);
        if (exists) throw bad('بريد الدخول مستخدم مسبقاً');
        await c.query(`INSERT INTO users(name,email,phone,password_hash,role,merchant_id) VALUES ($1,$2,$3,$4,'merchant',$5)`, [
          m.contact_name || m.name, String(b.login_email).toLowerCase(), m.phone, hashPassword(String(b.login_password)), m.id,
        ]);
      }
      return m;
    });
    await audit(req, 'merchant.create', 'merchant', out.id);
    res.status(201).json(out);
  }),
);

merchantsRouter.patch(
  '/:id',
  requirePerm('merchants.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await one(
      `UPDATE merchants SET name=$1,contact_name=$2,phone=$3,email=$4,city=$5,address=$6,lat=$7,lng=$8,discount_pct=$9,settlement_cycle=$10,
              bank_name=$11,iban=$12,status=$13,notes=$14 WHERE id=$15 RETURNING *`,
      [...params(req.body), id],
    );
    if (!row) throw notFound();
    if (row.status === 'suspended') await pool.query('UPDATE users SET active=false WHERE merchant_id=$1', [id]);
    await audit(req, 'merchant.update', 'merchant', id);
    res.json(row);
  }),
);

merchantsRouter.post(
  '/:id/users',
  requirePerm('merchants.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const email = str(req.body, 'email', { required: true, label: 'البريد' })!.toLowerCase();
    const password = str(req.body, 'password', { required: true, label: 'كلمة المرور' })!;
    if (password.length < 6) throw bad('كلمة المرور قصيرة');
    if (await one('SELECT id FROM users WHERE lower(email)=$1', [email])) throw bad('البريد مستخدم مسبقاً');
    const u = await one(`INSERT INTO users(name,email,phone,password_hash,role,merchant_id) VALUES ($1,$2,$3,$4,'merchant',$5) RETURNING id`, [
      str(req.body, 'name', { required: true, label: 'الاسم' }), email, str(req.body, 'phone'), hashPassword(password), id,
    ]);
    await audit(req, 'merchant.user_create', 'merchant', id, { user: u.id });
    res.status(201).json(u);
  }),
);

merchantsRouter.post(
  '/:id/api-key',
  requirePerm('merchants.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await one('UPDATE merchants SET api_key=$1 WHERE id=$2 RETURNING api_key', [newApiKey(), id]);
    await audit(req, 'merchant.api_key_rotate', 'merchant', id);
    res.json(row);
  }),
);
