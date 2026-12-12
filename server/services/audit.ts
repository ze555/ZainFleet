import type { Request } from 'express';
import { pool } from '../lib/db.js';
import { clientIp } from '../lib/auth.js';

export async function audit(req: Request | null, action: string, entity?: string, entityId?: string | number | null, details?: unknown) {
  try {
    await pool.query(
      'INSERT INTO audit_log(user_id, user_name, action, entity, entity_id, details, ip) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [req?.user?.id ?? null, req?.user?.name ?? 'النظام', action, entity ?? null, entityId != null ? String(entityId) : null, details ? JSON.stringify(details) : null, req ? clientIp(req) : null],
    );
  } catch (e) {
    console.error('[audit] failed', (e as Error).message);
  }
}
