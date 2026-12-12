import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { one, getSetting, setSetting } from './db.js';
import { HttpError, forbidden } from './http.js';
import { can, type Permission, type Role } from '../../shared/domain.js';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  branch_id: number | null;
  merchant_id: number | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

let SECRET = process.env.JWT_SECRET || process.env.APP_SECRET || '';

/** Ensure a stable signing secret: env var, else a generated one persisted in the DB. */
export async function initAuthSecret() {
  if (SECRET) return;
  let stored = await getSetting<string | null>('_auth_secret', null);
  if (!stored) {
    stored = crypto.randomBytes(48).toString('hex');
    await setSetting('_auth_secret', stored);
    console.warn('[auth] JWT_SECRET not set — generated a secret and stored it in the database.');
  }
  SECRET = stored;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const calc = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === calc.length && crypto.timingSafeEqual(calc, expected);
}

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64url');
const sign = (data: string) => crypto.createHmac('sha256', SECRET).update(data).digest('base64url');

export function issueToken(payload: Record<string, unknown>, ttlSeconds: number) {
  const body = b64(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds }));
  return `${body}.${sign(body)}`;
}

export function readToken<T = any>(token: string | undefined | null): T | null {
  if (!token) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = sign(body);
  if (expected.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof payload.exp !== 'number' || payload.exp < Date.now() / 1000) return null;
    return payload as T;
  } catch {
    return null;
  }
}

export const SESSION_TTL = 60 * 60 * 24 * 7; // 7 days

export function sessionToken(user: { id: number; token_version: number }) {
  return issueToken({ t: 'session', uid: user.id, v: user.token_version }, SESSION_TTL);
}

function extractToken(req: Request) {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  if (typeof req.query.token === 'string') return req.query.token; // EventSource cannot set headers
  return null;
}

export async function userFromRequest(req: Request): Promise<AuthUser | null> {
  const payload = readToken<{ t: string; uid: number; v: number }>(extractToken(req));
  if (!payload || payload.t !== 'session') return null;
  const user = await one<AuthUser & { active: boolean; token_version: number }>(
    'SELECT id, name, email, phone, role, branch_id, merchant_id, active, token_version FROM users WHERE id=$1',
    [payload.uid],
  );
  if (!user || !user.active || user.token_version !== payload.v) return null;
  const { active: _a, token_version: _v, ...clean } = user;
  return clean;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const user = await userFromRequest(req);
    if (!user) return next(new HttpError(401, 'انتهت الجلسة، يرجى تسجيل الدخول'));
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

export const requirePerm =
  (...perms: Permission[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !perms.some((p) => can(req.user!.role, p))) return next(forbidden());
    next();
  };

export const requireRole =
  (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) return next(forbidden());
    next();
  };

// --- naive in-memory rate limiter (per key) for login & public endpoints ---
const buckets = new Map<string, { count: number; reset: number }>();
export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return;
  }
  b.count++;
  if (b.count > limit) throw new HttpError(429, 'محاولات كثيرة، يرجى المحاولة لاحقاً');
}
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k);
}, 60_000).unref();

export function clientIp(req: Request) {
  return (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || '';
}
