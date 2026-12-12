import { pool, q, type Queryable } from '../lib/db.js';
import { publish } from '../lib/events.js';
import { companySettings } from './settings.js';
import type { Role } from '../../shared/domain.js';

export async function notify(
  target: { userIds?: number[]; roles?: Role[] },
  n: { title: string; body?: string; link?: string; level?: 'info' | 'success' | 'warning' | 'danger' },
  client: Queryable = pool,
) {
  const level = n.level || 'info';
  let ids = target.userIds ? [...target.userIds] : [];
  if (target.roles?.length) {
    const rows = await q<{ id: number }>('SELECT id FROM users WHERE role = ANY($1) AND active', [target.roles], client);
    ids.push(...rows.map((r) => r.id));
  }
  ids = [...new Set(ids)].filter(Boolean);
  if (!ids.length) return;
  await client.query(
    `INSERT INTO notifications(user_id, title, body, link, level)
     SELECT unnest($1::int[]), $2, $3, $4, $5`,
    [ids, n.title, n.body ?? null, n.link ?? null, level],
  );
  publish('notification', { ...n, level }, { userIds: ids });
}

/** Render & dispatch an SMS/WhatsApp to a recipient. Always logged; optionally forwarded to a gateway webhook. */
export async function sendMessage(
  shipment: { id: number; tracking_no: string; recipient_name: string; recipient_phone: string; sender_name?: string; otp_code?: string | null },
  template: string,
  vars: Record<string, string | number | null | undefined> = {},
  client: Queryable = pool,
) {
  const s = await companySettings();
  if (!s.sms_enabled) return;
  const tpl = s.templates[template];
  if (!tpl) return;
  const base = (s.public_url || process.env.PUBLIC_URL || '').replace(/\/$/, '');
  const all: Record<string, string> = {
    name: shipment.recipient_name.split(' ')[0],
    tracking: shipment.tracking_no,
    sender: shipment.sender_name || '',
    otp: shipment.otp_code || '',
    company: s.name,
    link: `${base}/track/${shipment.tracking_no}`,
    ...Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, v == null ? '' : String(v)])),
  };
  const body = tpl.replace(/\{(\w+)\}/g, (_, k) => all[k] ?? '');
  const gateway = process.env.SMS_WEBHOOK_URL;
  const [row] = await q<{ id: number }>(
    `INSERT INTO message_log(shipment_id, channel, to_phone, template, body, status) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [shipment.id, process.env.SMS_CHANNEL || 'sms', shipment.recipient_phone, template, body, gateway ? 'queued' : 'simulated'],
    client,
  );
  if (gateway) {
    // fire-and-forget delivery to an external SMS / WhatsApp gateway
    fetch(gateway, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(process.env.SMS_WEBHOOK_TOKEN ? { Authorization: `Bearer ${process.env.SMS_WEBHOOK_TOKEN}` } : {}) },
      body: JSON.stringify({ to: shipment.recipient_phone, body, reference: shipment.tracking_no }),
    })
      .then((r) => pool.query('UPDATE message_log SET status=$1 WHERE id=$2', [r.ok ? 'sent' : 'failed', row.id]))
      .catch(() => pool.query('UPDATE message_log SET status=$1 WHERE id=$2', ['failed', row.id]));
  }
}
