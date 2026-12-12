import { Router } from 'express';
import { one, q, tx, pool } from '../lib/db.js';
import { ah, bad, intParam, notFound, num, oneOf, sendCsv, str } from '../lib/http.js';
import { requireRole } from '../lib/auth.js';
import { audit } from '../services/audit.js';
import { codeFor, createShipment, quote, transition } from '../services/shipments.js';
import { listShipments, shipmentDetail, type ShipmentFilters } from '../services/queries.js';
import { notify } from '../services/notify.js';
import { parseShipmentInput, importShipments, updateShipment } from './shipments.js';
import { settlementDetail } from './finance.js';
import { createTicket, ticketDetail } from './tickets.js';
import { newApiKey } from './merchants.js';
import { STATUS_META, SERVICE_TYPES, TICKET_CATEGORIES, COD_STATUS, type ShipmentStatus } from '../../shared/domain.js';

export const portalRouter = Router();
portalRouter.use(requireRole('merchant'));

const mid = (req: any): number => {
  if (!req.user.merchant_id) throw bad('الحساب غير مرتبط بعميل');
  return req.user.merchant_id;
};

portalRouter.get(
  '/dashboard',
  ah(async (req, res) => {
    const m = mid(req);
    const [merchant, stats, trend, recent, statuses] = await Promise.all([
      one('SELECT id, code, name, contact_name, phone, email, city, address, discount_pct, settlement_cycle, iban, bank_name FROM merchants WHERE id=$1', [m]),
      one(
        `SELECT count(*)::int total,
           count(*) FILTER (WHERE created_at >= date_trunc('month', now()))::int AS month,
           count(*) FILTER (WHERE status='delivered')::int delivered,
           count(*) FILTER (WHERE status NOT IN ('delivered','returned','cancelled'))::int open,
           count(*) FILTER (WHERE status='out_for_delivery')::int out_for_delivery,
           count(*) FILTER (WHERE status IN ('returned','returning'))::int returned,
           count(*) FILTER (WHERE status='created')::int awaiting_pickup,
           coalesce(sum(cod_amount) FILTER (WHERE cod_status IN ('collected','handed_over')),0) cod_due,
           coalesce(sum(cod_amount) FILTER (WHERE cod_status='pending' AND status NOT IN ('cancelled','returned')),0) cod_pending,
           coalesce(sum(cod_amount) FILTER (WHERE cod_status='settled'),0) cod_settled
         FROM shipments WHERE merchant_id=$1`,
        [m],
      ),
      q(
        `SELECT to_char(d::date,'YYYY-MM-DD') AS day,
           (SELECT count(*)::int FROM shipments WHERE merchant_id=$1 AND created_at::date=d::date) created,
           (SELECT count(*)::int FROM shipments WHERE merchant_id=$1 AND delivered_at::date=d::date) delivered
         FROM generate_series(CURRENT_DATE - 13, CURRENT_DATE, interval '1 day') d ORDER BY d`,
        [m],
      ),
      q(`SELECT id, tracking_no, recipient_name, recipient_city, status, cod_amount, updated_at FROM shipments WHERE merchant_id=$1 ORDER BY updated_at DESC LIMIT 8`, [m]),
      q(`SELECT status, count(*)::int n FROM shipments WHERE merchant_id=$1 AND created_at >= now() - interval '30 days' GROUP BY status`, [m]),
    ]);
    res.json({ merchant, stats, trend, recent, statuses });
  }),
);

portalRouter.get(
  '/shipments',
  ah(async (req, res) => {
    const f = { ...(req.query as ShipmentFilters), merchant_id: mid(req) };
    if ((req.query as any).format === 'csv') {
      const { rows } = await listShipments(f, { export: true });
      return sendCsv(res, 'my-shipments.csv', ['رقم التتبع', 'المرجع', 'الحالة', 'المستلم', 'الهاتف', 'المدينة', 'مبلغ التحصيل', 'حالة التحصيل', 'الرسوم', 'تاريخ الإنشاء', 'تاريخ التسليم'],
        rows.map((s: any) => [s.tracking_no, s.reference, STATUS_META[s.status as ShipmentStatus]?.label, s.recipient_name, s.recipient_phone, s.recipient_city, s.cod_amount,
          COD_STATUS[s.cod_status as keyof typeof COD_STATUS], s.total_fee, s.created_at?.toISOString?.().slice(0, 10), s.delivered_at?.toISOString?.().slice(0, 10)]));
    }
    res.json(await listShipments(f));
  }),
);

portalRouter.get(
  '/shipments/:id',
  ah(async (req, res) => {
    const s = await shipmentDetail(intParam(req.params.id));
    if (!s || s.merchant_id !== mid(req)) throw notFound('الشحنة غير موجودة');
    const { otp_code: _o, pod_signature: _sig, ...safe } = s;
    res.json({ ...safe, events: s.events.filter((e: any) => e.is_public) });
  }),
);

portalRouter.post(
  '/quote',
  ah(async (req, res) => {
    res.json(
      await quote({
        zoneId: num(req.body, 'zone_id', { required: true })!,
        merchantId: mid(req),
        weightKg: num(req.body, 'weight_kg', { def: 1 })!,
        service: oneOf(req.body, 'service_type', Object.keys(SERVICE_TYPES) as any, 'standard'),
        codAmount: num(req.body, 'cod_amount', { def: 0 })!,
      }),
    );
  }),
);

async function merchantDefaults(merchantId: number, body: any) {
  const m = await one('SELECT * FROM merchants WHERE id=$1', [merchantId]);
  if (m.status !== 'active') throw bad('حساب العميل موقوف');
  return {
    ...body,
    sender_name: body.sender_name || m.name,
    sender_phone: body.sender_phone || m.phone,
    sender_city: body.sender_city || m.city,
    sender_address: body.sender_address || m.address,
    sender_lat: body.sender_lat ?? m.lat,
    sender_lng: body.sender_lng ?? m.lng,
    initial_status: 'created',
    origin_branch_id: null,
  };
}

portalRouter.post(
  '/shipments',
  ah(async (req, res) => {
    const m = mid(req);
    const body = await merchantDefaults(m, req.body);
    const zone = await one('SELECT branch_id FROM zones WHERE id=$1', [Number(body.zone_id)]);
    const merchant = await one('SELECT city FROM merchants WHERE id=$1', [m]);
    const originBranch = await one('SELECT id FROM branches WHERE city=$1 AND active ORDER BY type DESC LIMIT 1', [merchant?.city]);
    const input = parseShipmentInput({ ...body, origin_branch_id: originBranch?.id ?? zone?.branch_id }, { merchantId: m });
    const row = await createShipment(input, req.user!);
    await audit(req, 'portal.shipment_create', 'shipment', row.id);
    res.status(201).json(row);
  }),
);

portalRouter.post(
  '/shipments/import',
  ah(async (req, res) => {
    const m = mid(req);
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rows.length) throw bad('لا توجد صفوف');
    if (rows.length > 1000) throw bad('الحد الأقصى 1000 شحنة');
    res.json(await importShipments(rows, req, m));
  }),
);

portalRouter.patch(
  '/shipments/:id',
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const s = await one('SELECT merchant_id, status FROM shipments WHERE id=$1', [id]);
    if (!s || s.merchant_id !== mid(req)) throw notFound();
    const allowed = ['recipient_name', 'recipient_phone', 'recipient_phone2', 'recipient_address', 'recipient_district', 'delivery_instructions', 'notes', 'reference'];
    if (s.status === 'created') allowed.push('zone_id', 'weight_kg', 'service_type', 'payment_type', 'cod_amount', 'pieces', 'content_desc', 'fragile');
    const body = Object.fromEntries(Object.entries(req.body).filter(([k]) => allowed.includes(k)));
    res.json(await updateShipment(id, body, req));
  }),
);

portalRouter.post(
  '/shipments/:id/cancel',
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const s = await one('SELECT merchant_id, status FROM shipments WHERE id=$1', [id]);
    if (!s || s.merchant_id !== mid(req)) throw notFound();
    if (s.status !== 'created') throw bad('يمكن إلغاء الشحنة قبل استلامها من المندوب فقط');
    await tx((c) => transition(c, id, 'cancelled', { actor: req.user!, note: 'ألغاها العميل' }));
    res.json({ ok: true });
  }),
);

portalRouter.post(
  '/shipments/:id/return',
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const s = await one('SELECT merchant_id, status FROM shipments WHERE id=$1', [id]);
    if (!s || s.merchant_id !== mid(req)) throw notFound();
    if (!['at_hub', 'failed_attempt', 'on_hold'].includes(s.status)) throw bad('لا يمكن طلب الإرجاع في هذه المرحلة');
    await tx((c) => transition(c, id, 'returning', { actor: req.user!, note: 'طلب العميل إرجاع الشحنة', force: true }));
    res.json({ ok: true });
  }),
);

// ---------------- pickups ----------------
portalRouter.get(
  '/pickups',
  ah(async (req, res) => {
    res.json(
      await q(`SELECT p.*, u.name driver_name, u.phone driver_phone FROM pickup_requests p LEFT JOIN users u ON u.id=p.driver_id WHERE p.merchant_id=$1 ORDER BY p.created_at DESC LIMIT 100`, [mid(req)]),
    );
  }),
);

portalRouter.post(
  '/pickups',
  ah(async (req, res) => {
    const m = mid(req);
    const merchant = await one('SELECT * FROM merchants WHERE id=$1', [m]);
    const date = str(req.body, 'pickup_date', { required: true, label: 'تاريخ الاستلام' })!;
    if (date < new Date().toISOString().slice(0, 10)) throw bad('تاريخ الاستلام لا يمكن أن يكون في الماضي');
    const row = await tx(async (c) => {
      const code = await codeFor('PR', 'pickup', c);
      const r = await one(
        `INSERT INTO pickup_requests(code, merchant_id, address, city, lat, lng, contact_phone, pickup_date, time_window, est_pieces, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [code, m, str(req.body, 'address') || merchant.address || '—', merchant.city, merchant.lat, merchant.lng, str(req.body, 'contact_phone') || merchant.phone, date,
          str(req.body, 'time_window'), num(req.body, 'est_pieces', { def: 1, min: 1 }), str(req.body, 'notes', { max: 500 })],
        c,
      );
      await notify({ roles: ['dispatcher', 'manager'] }, { title: `طلب استلام جديد ${code}`, body: `${merchant.name} — ${date}`, link: '/app/pickups', level: 'info' }, c);
      return r;
    });
    res.status(201).json(row);
  }),
);

portalRouter.post(
  '/pickups/:id/cancel',
  ah(async (req, res) => {
    const row = await one(`UPDATE pickup_requests SET status='cancelled' WHERE id=$1 AND merchant_id=$2 AND status='pending' RETURNING *`, [intParam(req.params.id), mid(req)]);
    if (!row) throw bad('لا يمكن إلغاء هذا الطلب');
    res.json(row);
  }),
);

// ---------------- finance ----------------
portalRouter.get(
  '/finance',
  ah(async (req, res) => {
    const m = mid(req);
    const [summary, settlements] = await Promise.all([
      one(
        `SELECT coalesce(sum(cod_amount) FILTER (WHERE cod_status IN ('collected','handed_over') AND settlement_id IS NULL),0) cod_due,
                coalesce(sum(total_fee) FILTER (WHERE status IN ('delivered','returned') AND settlement_id IS NULL AND payment_type <> 'receiver_pays'),0) fees_due,
                coalesce(sum(cod_amount) FILTER (WHERE cod_status='pending' AND status NOT IN ('cancelled','returned')),0) cod_pending,
                coalesce(sum(cod_amount) FILTER (WHERE cod_status='settled'),0) cod_settled
           FROM shipments WHERE merchant_id=$1`,
        [m],
      ),
      q('SELECT * FROM settlements WHERE merchant_id=$1 ORDER BY created_at DESC', [m]),
    ]);
    res.json({ summary: { ...summary, net_due: Math.round((summary.cod_due - summary.fees_due) * 100) / 100 }, settlements });
  }),
);

portalRouter.get('/settlements/:id', ah(async (req, res) => res.json(await settlementDetail(intParam(req.params.id), mid(req)))));

// ---------------- tickets ----------------
portalRouter.get(
  '/tickets',
  ah(async (req, res) => {
    res.json(await q(`SELECT t.*, s.tracking_no FROM tickets t LEFT JOIN shipments s ON s.id=t.shipment_id WHERE t.merchant_id=$1 ORDER BY t.updated_at DESC`, [mid(req)]));
  }),
);

portalRouter.get('/tickets/:id', ah(async (req, res) => res.json(await ticketDetail(intParam(req.params.id), { merchantId: mid(req) }))));

portalRouter.post(
  '/tickets',
  ah(async (req, res) => {
    const m = mid(req);
    let shipmentId: number | null = null;
    const tracking = str(req.body, 'tracking_no');
    if (tracking) {
      const s = await one('SELECT id FROM shipments WHERE upper(tracking_no)=upper($1) AND merchant_id=$2', [tracking, m]);
      if (!s) throw bad('رقم الشحنة غير موجود ضمن شحناتك');
      shipmentId = s.id;
    }
    const t = await createTicket({
      shipmentId, merchantId: m, openedBy: req.user!.id, contactName: req.user!.name, contactPhone: req.user!.phone,
      category: oneOf(req.body, 'category', Object.keys(TICKET_CATEGORIES) as any, 'other'),
      priority: oneOf(req.body, 'priority', ['low', 'normal', 'high'] as const, 'normal'),
      subject: str(req.body, 'subject', { required: true, max: 200, label: 'الموضوع' })!,
      body: str(req.body, 'body', { required: true, max: 4000, label: 'التفاصيل' })!,
      source: 'portal', authorName: req.user!.name,
    });
    res.status(201).json(t);
  }),
);

portalRouter.post(
  '/tickets/:id/reply',
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const t = await one('SELECT * FROM tickets WHERE id=$1 AND merchant_id=$2', [id, mid(req)]);
    if (!t) throw notFound();
    await pool.query('INSERT INTO ticket_messages(ticket_id, user_id, author_name, body) VALUES ($1,$2,$3,$4)', [id, req.user!.id, req.user!.name, str(req.body, 'body', { required: true, max: 4000 })]);
    await pool.query(`UPDATE tickets SET updated_at=now(), status=CASE WHEN status IN ('resolved','closed') THEN 'open' ELSE status END WHERE id=$1`, [id]);
    await notify({ roles: ['support'] }, { title: `رد من العميل على ${t.code}`, body: t.subject, link: `/app/tickets/${id}` });
    res.json(await ticketDetail(id, { merchantId: mid(req) }));
  }),
);

// ---------------- API integration ----------------
portalRouter.get('/api-key', ah(async (req, res) => res.json(await one('SELECT api_key FROM merchants WHERE id=$1', [mid(req)]))));
portalRouter.post(
  '/api-key',
  ah(async (req, res) => {
    const row = await one('UPDATE merchants SET api_key=$1 WHERE id=$2 RETURNING api_key', [newApiKey(), mid(req)]);
    await audit(req, 'portal.api_key_rotate', 'merchant', mid(req));
    res.json(row);
  }),
);
