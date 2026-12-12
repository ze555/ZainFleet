import { Router } from 'express';
import { one, pool } from '../lib/db.js';
import { ah, bad, str, HttpError } from '../lib/http.js';
import { clientIp, hashPassword, rateLimit, requireAuth, sessionToken, verifyPassword } from '../lib/auth.js';
import { audit } from '../services/audit.js';

export const authRouter = Router();

authRouter.post(
  '/login',
  ah(async (req, res) => {
    const email = str(req.body, 'email', { required: true, label: 'البريد الإلكتروني' })!.toLowerCase();
    const password = str(req.body, 'password', { required: true, label: 'كلمة المرور' })!;
    rateLimit(`login:${clientIp(req)}`, 20, 10 * 60_000);
    rateLimit(`login:${email}`, 8, 10 * 60_000);
    const user = await one('SELECT * FROM users WHERE lower(email)=$1 OR phone=$1', [email]);
    if (!user || !verifyPassword(password, user.password_hash)) throw new HttpError(401, 'بيانات الدخول غير صحيحة');
    if (!user.active) throw new HttpError(403, 'الحساب موقوف، يرجى التواصل مع الإدارة');
    await pool.query('UPDATE users SET last_login_at=now() WHERE id=$1', [user.id]);
    req.user = user;
    await audit(req, 'login', 'user', user.id);
    res.json({ token: sessionToken(user), user: publicUser(user) });
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  ah(async (req, res) => {
    const u = await one(
      `SELECT u.*, b.name branch_name, m.name merchant_name FROM users u
       LEFT JOIN branches b ON b.id=u.branch_id LEFT JOIN merchants m ON m.id=u.merchant_id WHERE u.id=$1`,
      [req.user!.id],
    );
    res.json({ user: publicUser(u) });
  }),
);

authRouter.patch(
  '/profile',
  requireAuth,
  ah(async (req, res) => {
    const name = str(req.body, 'name', { required: true, max: 120, label: 'الاسم' });
    const phone = str(req.body, 'phone', { max: 30 });
    await pool.query('UPDATE users SET name=$1, phone=$2 WHERE id=$3', [name, phone, req.user!.id]);
    res.json({ ok: true });
  }),
);

authRouter.post(
  '/change-password',
  requireAuth,
  ah(async (req, res) => {
    const current = str(req.body, 'current_password', { required: true, label: 'كلمة المرور الحالية' })!;
    const next = str(req.body, 'new_password', { required: true, label: 'كلمة المرور الجديدة' })!;
    if (next.length < 8) throw bad('كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل');
    const u = await one('SELECT * FROM users WHERE id=$1', [req.user!.id]);
    if (!verifyPassword(current, u.password_hash)) throw bad('كلمة المرور الحالية غير صحيحة');
    const updated = await one(
      'UPDATE users SET password_hash=$1, token_version=token_version+1 WHERE id=$2 RETURNING id, token_version',
      [hashPassword(next), u.id],
    );
    await audit(req, 'change_password', 'user', u.id);
    res.json({ ok: true, token: sessionToken(updated) });
  }),
);

authRouter.post(
  '/logout-all',
  requireAuth,
  ah(async (req, res) => {
    await pool.query('UPDATE users SET token_version=token_version+1 WHERE id=$1', [req.user!.id]);
    res.json({ ok: true });
  }),
);

export function publicUser(u: any) {
  if (!u) return null;
  const { password_hash: _p, token_version: _t, ...rest } = u;
  return rest;
}
