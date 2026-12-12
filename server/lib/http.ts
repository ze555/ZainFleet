import type { NextFunction, Request, Response, RequestHandler } from 'express';

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

export const bad = (msg: string, details?: unknown) => new HttpError(400, msg, details);
export const notFound = (msg = 'العنصر غير موجود') => new HttpError(404, msg);
export const forbidden = (msg = 'ليس لديك صلاحية لتنفيذ هذا الإجراء') => new HttpError(403, msg);

/** Wrap async handlers so thrown errors reach the error middleware. */
export const ah =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

// ---------------------------------------------------------------------------
// Tiny input helpers (explicit, dependency-free validation)
// ---------------------------------------------------------------------------
type Body = Record<string, any>;

export function str(b: Body, key: string, opts: { required?: boolean; max?: number; label?: string } = {}): string | null {
  const v = b?.[key];
  if (v === undefined || v === null || String(v).trim() === '') {
    if (opts.required) throw bad(`الحقل "${opts.label || key}" مطلوب`);
    return null;
  }
  const s = String(v).trim();
  if (opts.max && s.length > opts.max) throw bad(`الحقل "${opts.label || key}" أطول من المسموح (${opts.max})`);
  return s;
}

export function num(b: Body, key: string, opts: { required?: boolean; min?: number; max?: number; label?: string; def?: number } = {}): number | null {
  const v = b?.[key];
  if (v === undefined || v === null || v === '') {
    if (opts.required) throw bad(`الحقل "${opts.label || key}" مطلوب`);
    return opts.def ?? null;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw bad(`الحقل "${opts.label || key}" يجب أن يكون رقماً`);
  if (opts.min !== undefined && n < opts.min) throw bad(`الحقل "${opts.label || key}" يجب ألا يقل عن ${opts.min}`);
  if (opts.max !== undefined && n > opts.max) throw bad(`الحقل "${opts.label || key}" يجب ألا يزيد عن ${opts.max}`);
  return n;
}

export function oneOf<T extends string>(b: Body, key: string, allowed: readonly T[], def?: T): T {
  const v = b?.[key];
  if (v === undefined || v === null || v === '') {
    if (def !== undefined) return def;
    throw bad(`الحقل "${key}" مطلوب`);
  }
  if (!allowed.includes(v)) throw bad(`قيمة غير صالحة للحقل "${key}"`);
  return v as T;
}

export function bool(b: Body, key: string, def = false): boolean {
  const v = b?.[key];
  if (v === undefined || v === null || v === '') return def;
  return v === true || v === 'true' || v === 1 || v === '1' || v === 'on';
}

export function intParam(v: unknown): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw bad('معرّف غير صالح');
  return n;
}

export function paging(query: Record<string, any>, defSize = 25) {
  const page = Math.max(1, parseInt(String(query.page || '1'), 10) || 1);
  const size = Math.min(500, Math.max(1, parseInt(String(query.size || defSize), 10) || defSize));
  return { page, size, offset: (page - 1) * size };
}

export const normalizePhone = (p: string) => p.replace(/[^\d+]/g, '');

export function csvEscape(v: unknown) {
  if (v === null || v === undefined) return '';
  const s = v instanceof Date ? v.toISOString() : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function sendCsv(res: Response, filename: string, headers: string[], rows: unknown[][]) {
  const body = '﻿' + [headers, ...rows].map((r) => r.map(csvEscape).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(body);
}
