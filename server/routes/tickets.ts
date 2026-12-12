import { Router } from 'express';
import { one, q, tx, pool } from '../lib/db.js';
import { ah, bad, intParam, notFound, num, oneOf, str } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { audit } from '../services/audit.js';
import { codeFor } from '../services/shipments.js';
import { notify } from '../services/notify.js';
import { TICKET_CATEGORIES } from '../../shared/domain.js';

export const ticketsRouter = Router();

export async function createTicket(p: {
  shipmentId?: number | null; merchantId?: number | null; openedBy?: number | null; contactName?: string | null; contactPhone?: string | null;
  category: string; priority?: string; subject: string; body: string; source: string; authorName: string;
}) {
  const t = await tx(async (c) => {
    const code = await codeFor('TK', 'ticket', c);
    const t = await one(
      `INSERT INTO tickets(code, shipment_id, merchant_id, opened_by, contact_name, contact_phone, category, priority, subject, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [code, p.shipmentId ?? null, p.merchantId ?? null, p.openedBy ?? null, p.contactName ?? null, p.contactPhone ?? null, p.category, p.priority || 'normal', p.subject, p.source],
      c,
    );
    await c.query('INSERT INTO ticket_messages(ticket_id, user_id, author_name, body) VALUES ($1,$2,$3,$4)', [t.id, p.openedBy ?? null, p.authorName, p.body]);
    await notify({ roles: ['support', 'manager'] }, { title: `تذكرة جديدة ${t.code}`, body: p.subject, link: `/app/tickets/${t.id}`, level: p.priority === 'high' ? 'danger' : 'warning' }, c);
    return t;
  });
  return t;
}

ticketsRouter.get(
  '/',
  requirePerm('tickets.view'),
  ah(async (req, res) => {
    const where: string[] = ['1=1'];
    const vals: unknown[] = [];
    if (req.query.status) {
      vals.push(String(req.query.status).split(','));
      where.push(`t.status = ANY($${vals.length})`);
    }
    if (req.query.q) {
      vals.push(`%${req.query.q}%`);
      where.push(`(t.code ILIKE $${vals.length} OR t.subject ILIKE $${vals.length} OR s.tracking_no ILIKE $${vals.length})`);
    }
    res.json(
      await q(
        `SELECT t.*, s.tracking_no, m.name merchant_name, a.name assigned_name,
           (SELECT count(*)::int FROM ticket_messages tm WHERE tm.ticket_id=t.id) messages
         FROM tickets t LEFT JOIN shipments s ON s.id=t.shipment_id LEFT JOIN merchants m ON m.id=t.merchant_id LEFT JOIN users a ON a.id=t.assigned_to
         WHERE ${where.join(' AND ')} ORDER BY CASE t.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END, t.updated_at DESC LIMIT 300`,
        vals,
      ),
    );
  }),
);

export async function ticketDetail(id: number, opts: { merchantId?: number; includeInternal?: boolean } = {}) {
  const t = await one(
    `SELECT t.*, s.tracking_no, s.status shipment_status, m.name merchant_name, a.name assigned_name FROM tickets t
       LEFT JOIN shipments s ON s.id=t.shipment_id LEFT JOIN merchants m ON m.id=t.merchant_id LEFT JOIN users a ON a.id=t.assigned_to
      WHERE t.id=$1 ${opts.merchantId ? 'AND t.merchant_id=$2' : ''}`,
    opts.merchantId ? [id, opts.merchantId] : [id],
  );
  if (!t) throw notFound('التذكرة غير موجودة');
  const messages = await q(
    `SELECT * FROM ticket_messages WHERE ticket_id=$1 ${opts.includeInternal ? '' : 'AND NOT internal'} ORDER BY created_at`,
    [id],
  );
  return { ...t, messages };
}

ticketsRouter.get('/:id', requirePerm('tickets.view'), ah(async (req, res) => res.json(await ticketDetail(intParam(req.params.id), { includeInternal: true }))));

ticketsRouter.post(
  '/',
  requirePerm('tickets.manage'),
  ah(async (req, res) => {
    let shipmentId: number | null = null;
    let merchantId: number | null = num(req.body, 'merchant_id');
    const tracking = str(req.body, 'tracking_no');
    if (tracking) {
      const s = await one('SELECT id, merchant_id FROM shipments WHERE upper(tracking_no)=upper($1)', [tracking]);
      if (!s) throw bad('رقم الشحنة غير صحيح');
      shipmentId = s.id;
      merchantId = merchantId ?? s.merchant_id;
    }
    const t = await createTicket({
      shipmentId, merchantId, openedBy: req.user!.id,
      contactName: str(req.body, 'contact_name'), contactPhone: str(req.body, 'contact_phone'),
      category: oneOf(req.body, 'category', Object.keys(TICKET_CATEGORIES) as any, 'other'),
      priority: oneOf(req.body, 'priority', ['low', 'normal', 'high'] as const, 'normal'),
      subject: str(req.body, 'subject', { required: true, max: 200, label: 'الموضوع' })!,
      body: str(req.body, 'body', { required: true, max: 4000, label: 'التفاصيل' })!,
      source: 'staff', authorName: req.user!.name,
    });
    await audit(req, 'ticket.create', 'ticket', t.id);
    res.status(201).json(t);
  }),
);

ticketsRouter.post(
  '/:id/reply',
  requirePerm('tickets.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const internal = !!req.body.internal;
    const t = await one('SELECT * FROM tickets WHERE id=$1', [id]);
    if (!t) throw notFound();
    await pool.query('INSERT INTO ticket_messages(ticket_id, user_id, author_name, body, internal) VALUES ($1,$2,$3,$4,$5)', [
      id, req.user!.id, req.user!.name, str(req.body, 'body', { required: true, max: 4000, label: 'الرد' }), internal,
    ]);
    await pool.query(`UPDATE tickets SET updated_at=now(), status=CASE WHEN status='open' THEN 'in_progress' ELSE status END, assigned_to=COALESCE(assigned_to,$2) WHERE id=$1`, [id, req.user!.id]);
    if (!internal && t.merchant_id) {
      const mu = await q('SELECT id FROM users WHERE merchant_id=$1', [t.merchant_id]);
      await notify({ userIds: mu.map((u) => u.id) }, { title: `رد جديد على التذكرة ${t.code}`, body: t.subject, link: `/portal/tickets/${id}` });
    }
    res.json(await ticketDetail(id, { includeInternal: true }));
  }),
);

ticketsRouter.patch(
  '/:id',
  requirePerm('tickets.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const status = req.body.status ? oneOf(req.body, 'status', ['open', 'in_progress', 'resolved', 'closed'] as const) : null;
    const priority = req.body.priority ? oneOf(req.body, 'priority', ['low', 'normal', 'high'] as const) : null;
    const row = await one(
      `UPDATE tickets SET status=COALESCE($1,status), priority=COALESCE($2,priority), assigned_to=CASE WHEN $3::boolean THEN $4 ELSE assigned_to END,
              resolved_at=CASE WHEN $1 IN ('resolved','closed') THEN now() ELSE resolved_at END, updated_at=now() WHERE id=$5 RETURNING *`,
      [status, priority, 'assigned_to' in req.body, num(req.body, 'assigned_to'), id],
    );
    if (!row) throw notFound();
    await audit(req, 'ticket.update', 'ticket', id, req.body);
    res.json(row);
  }),
);
