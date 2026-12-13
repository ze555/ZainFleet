import { Router, type Request } from 'express';
import { one, q, tx, pool } from '../lib/db.js';
import { ah, bad, bool, forbidden, intParam, notFound, num, oneOf, sendCsv, str, normalizePhone } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { audit } from '../services/audit.js';
import { createShipment, maybeCompleteRun, newOtp, quote, transition, type ShipmentInput } from '../services/shipments.js';
import { listShipments, shipmentDetail, type ShipmentFilters } from '../services/queries.js';
import { publish } from '../lib/events.js';
import { STATUS_META, SHIPMENT_STATUSES, SERVICE_TYPES, PAYMENT_TYPES, COD_STATUS, type ShipmentStatus, can, zoneKey } from '../../shared/domain.js';

export const shipmentsRouter = Router();

/** Parse & validate a shipment payload (shared by staff, portal and public API). */
export function parseShipmentInput(b: any, opts: { merchantId?: number | null } = {}): ShipmentInput {
  const payment = oneOf(b, 'payment_type', Object.keys(PAYMENT_TYPES) as any, 'prepaid') as ShipmentInput['payment_type'];
  const input: ShipmentInput = {
    reference: str(b, 'reference', { max: 80 }),
    merchant_id: opts.merchantId !== undefined ? opts.merchantId : num(b, 'merchant_id'),
    sender_name: str(b, 'sender_name', { required: true, max: 120, label: 'اسم المرسل' })!,
    sender_phone: normalizePhone(str(b, 'sender_phone', { required: true, max: 30, label: 'هاتف المرسل' })!),
    sender_city: str(b, 'sender_city', { max: 80 }),
    sender_address: str(b, 'sender_address', { max: 300 }),
    sender_lat: num(b, 'sender_lat', { min: -90, max: 90 }),
    sender_lng: num(b, 'sender_lng', { min: -180, max: 180 }),
    recipient_name: str(b, 'recipient_name', { required: true, max: 120, label: 'اسم المستلم' })!,
    recipient_phone: normalizePhone(str(b, 'recipient_phone', { required: true, max: 30, label: 'هاتف المستلم' })!),
    recipient_phone2: str(b, 'recipient_phone2', { max: 30 }),
    zone_id: num(b, 'zone_id', { required: true, label: 'مدينة / منطقة التوصيل' })!,
    recipient_district: str(b, 'recipient_district', { max: 120 }),
    recipient_address: str(b, 'recipient_address', { required: true, max: 400, label: 'عنوان المستلم' })!,
    recipient_lat: num(b, 'recipient_lat', { min: -90, max: 90 }),
    recipient_lng: num(b, 'recipient_lng', { min: -180, max: 180 }),
    delivery_instructions: str(b, 'delivery_instructions', { max: 400 }),
    origin_branch_id: num(b, 'origin_branch_id'),
    service_type: oneOf(b, 'service_type', Object.keys(SERVICE_TYPES) as any, 'standard'),
    payment_type: payment,
    cod_amount: payment === 'cod' ? num(b, 'cod_amount', { required: true, min: 0, max: 1_000_000, label: 'مبلغ التحصيل' })! : 0,
    declared_value: num(b, 'declared_value', { min: 0, def: 0 })!,
    weight_kg: num(b, 'weight_kg', { min: 0.01, max: 5000, def: 1, label: 'الوزن' })!,
    pieces: num(b, 'pieces', { min: 1, max: 999, def: 1, label: 'عدد القطع' })!,
    dimensions: str(b, 'dimensions', { max: 60 }),
    content_desc: str(b, 'content_desc', { max: 200 }),
    fragile: bool(b, 'fragile'),
    notes: str(b, 'notes', { max: 500 }),
    priority: oneOf(b, 'priority', ['normal', 'high', 'urgent'] as const, 'normal'),
    scheduled_date: str(b, 'scheduled_date', { max: 10 }),
    initial_status: b.initial_status === 'at_hub' ? 'at_hub' : 'created',
  };
  if (input.recipient_phone.replace(/\D/g, '').length < 7) throw bad('رقم هاتف المستلم غير صالح');
  return input;
}

shipmentsRouter.get(
  '/',
  requirePerm('shipments.view'),
  ah(async (req, res) => {
    const f = req.query as ShipmentFilters & { format?: string };
    if (req.user!.role === 'warehouse' && req.user!.branch_id && !f.branch_id) f.branch_id = String(req.user!.branch_id);
    if (f.format === 'csv') {
      const { rows } = await listShipments(f, { export: true });
      return sendCsv(
        res,
        `shipments-${new Date().toISOString().slice(0, 10)}.csv`,
        ['رقم التتبع', 'المرجع', 'الحالة', 'المتجر', 'المرسل', 'المستلم', 'الهاتف', 'المدينة', 'العنوان', 'الخدمة', 'الدفع', 'مبلغ التحصيل', 'حالة التحصيل', 'رسوم الشحن', 'الوزن', 'المندوب', 'المحاولات', 'التسليم المتوقع', 'تاريخ الإنشاء', 'تاريخ التسليم'],
        rows.map((s: any) => [
          s.tracking_no, s.reference, STATUS_META[s.status as ShipmentStatus]?.label, s.merchant_name, s.sender_name, s.recipient_name, s.recipient_phone,
          s.recipient_city, s.recipient_address, SERVICE_TYPES[s.service_type as keyof typeof SERVICE_TYPES]?.label, PAYMENT_TYPES[s.payment_type as keyof typeof PAYMENT_TYPES]?.label,
          s.cod_amount, COD_STATUS[s.cod_status as keyof typeof COD_STATUS], s.total_fee, s.weight_kg, s.driver_name, s.attempts, s.expected_delivery,
          s.created_at?.toISOString?.().slice(0, 16).replace('T', ' '), s.delivered_at?.toISOString?.().slice(0, 16).replace('T', ' '),
        ]),
      );
    }
    res.json(await listShipments(f));
  }),
);

shipmentsRouter.get(
  '/counts',
  requirePerm('shipments.view'),
  ah(async (req, res) => {
    const rows = await q<{ status: string; n: number }>('SELECT status, count(*)::int n FROM shipments GROUP BY status');
    const late = await one<{ n: number }>(
      `SELECT count(*)::int n FROM shipments WHERE expected_delivery < CURRENT_DATE AND status NOT IN ('delivered','returned','cancelled')`,
    );
    res.json({ byStatus: Object.fromEntries(rows.map((r) => [r.status, r.n])), late: late?.n || 0 });
  }),
);

shipmentsRouter.post(
  '/quote',
  ah(async (req, res) => {
    const r = await quote({
      zoneId: num(req.body, 'zone_id', { required: true })!,
      merchantId: num(req.body, 'merchant_id'),
      weightKg: num(req.body, 'weight_kg', { def: 1, min: 0.01 })!,
      service: oneOf(req.body, 'service_type', Object.keys(SERVICE_TYPES) as any, 'standard'),
      codAmount: num(req.body, 'cod_amount', { def: 0, min: 0 })!,
    });
    res.json(r);
  }),
);

shipmentsRouter.get(
  '/lookup/:code',
  requirePerm('shipments.view'),
  ah(async (req, res) => {
    const code = String(req.params.code).trim().toUpperCase();
    const s = await one('SELECT id FROM shipments WHERE upper(tracking_no)=$1 OR upper(reference)=$1 LIMIT 1', [code]);
    if (!s) throw notFound('لم يتم العثور على شحنة بهذا الرقم');
    res.json(await shipmentDetail(s.id));
  }),
);

shipmentsRouter.get(
  '/:id',
  requirePerm('shipments.view'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const s = await shipmentDetail(id);
    if (!s) throw notFound('الشحنة غير موجودة');
    const [messages, tickets] = await Promise.all([
      q('SELECT * FROM message_log WHERE shipment_id=$1 ORDER BY created_at DESC', [id]),
      q('SELECT id, code, subject, status, created_at FROM tickets WHERE shipment_id=$1 ORDER BY created_at DESC', [id]),
    ]);
    res.json({ ...s, messages, tickets });
  }),
);

shipmentsRouter.post(
  '/',
  requirePerm('shipments.create'),
  ah(async (req, res) => {
    const input = parseShipmentInput(req.body);
    const row = await createShipment(input, req.user!);
    await audit(req, 'shipment.create', 'shipment', row.id, { tracking: row.tracking_no });
    res.status(201).json(row);
  }),
);

shipmentsRouter.post(
  '/import',
  requirePerm('shipments.create'),
  ah(async (req, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rows.length) throw bad('لا توجد صفوف للاستيراد');
    if (rows.length > 1000) throw bad('الحد الأقصى 1000 شحنة في الملف الواحد');
    const result = await importShipments(rows, req, req.body.merchant_id ? Number(req.body.merchant_id) : null);
    res.json(result);
  }),
);

export async function importShipments(rows: any[], req: Request, merchantId: number | null) {
  const zones = await q<{ id: number; name: string; code: string }>('SELECT id, name, code FROM zones WHERE active');
  let merchant: any = null;
  if (merchantId) merchant = await one('SELECT * FROM merchants WHERE id=$1', [merchantId]);
  const created: any[] = [];
  const errors: { row: number; error: string }[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = { ...rows[i] };
    try {
      if (!r.zone_id && r.city) {
        const key = zoneKey(String(r.city));
        const z = zones.find((z) => zoneKey(z.name) === key || zoneKey(z.code) === key);
        if (!z) throw bad(`المدينة "${r.city}" غير مغطاة`);
        r.zone_id = z.id;
      }
      if (merchant) {
        r.sender_name = r.sender_name || merchant.name;
        r.sender_phone = r.sender_phone || merchant.phone;
        r.sender_city = r.sender_city || merchant.city;
        r.sender_address = r.sender_address || merchant.address;
      }
      if (r.cod_amount && Number(r.cod_amount) > 0 && !r.payment_type) r.payment_type = 'cod';
      const input = parseShipmentInput(r, { merchantId: merchantId ?? (r.merchant_id ? Number(r.merchant_id) : null) });
      const s = await createShipment(input, req.user ?? null);
      created.push({ id: s.id, tracking_no: s.tracking_no, recipient_name: s.recipient_name });
    } catch (e: any) {
      errors.push({ row: i + 1, error: e.message });
    }
  }
  await audit(req, 'shipment.import', 'shipment', null, { created: created.length, errors: errors.length });
  return { created, errors };
}

const EDITABLE = [
  'reference', 'recipient_name', 'recipient_phone', 'recipient_phone2', 'recipient_district', 'recipient_address', 'recipient_lat', 'recipient_lng',
  'delivery_instructions', 'content_desc', 'notes', 'priority', 'scheduled_date', 'dimensions', 'fragile', 'pieces', 'declared_value',
  'sender_name', 'sender_phone', 'sender_address',
];

shipmentsRouter.patch(
  '/:id',
  requirePerm('shipments.edit'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const updated = await updateShipment(id, req.body, req);
    res.json(updated);
  }),
);

export async function updateShipment(id: number, body: any, req: Request) {
  return tx(async (c) => {
    const s = await one('SELECT * FROM shipments WHERE id=$1 FOR UPDATE', [id], c);
    if (!s) throw notFound('الشحنة غير موجودة');
    if (STATUS_META[s.status as ShipmentStatus].final) throw bad('لا يمكن تعديل شحنة مغلقة');
    const sets: string[] = [];
    const vals: unknown[] = [];
    const changes: Record<string, unknown> = {};
    for (const k of EDITABLE) {
      if (k in body) {
        let v = body[k] === '' ? null : body[k];
        if (k === 'fragile') v = !!v;
        if (k === 'recipient_name' && !v) throw bad('اسم المستلم مطلوب');
        if (k === 'recipient_address' && !v) throw bad('العنوان مطلوب');
        vals.push(v);
        sets.push(`${k}=$${vals.length}`);
        if (String(v ?? '') !== String(s[k] ?? '')) changes[k] = v;
      }
    }
    // financial / routing fields → re-price
    const pricing = ['zone_id', 'weight_kg', 'service_type', 'payment_type', 'cod_amount'].some((k) => k in body);
    if (pricing) {
      if (!['created', 'pickup_assigned', 'picked_up', 'at_hub', 'on_hold', 'failed_attempt'].includes(s.status))
        throw bad('لا يمكن تعديل بيانات التسعير في هذه المرحلة');
      if (s.cod_status !== 'pending' && s.cod_status !== 'none') throw bad('تم تحصيل المبلغ بالفعل');
      const zoneId = Number(body.zone_id ?? s.zone_id);
      const payment = body.payment_type ?? s.payment_type;
      const cod = payment === 'cod' ? Number(body.cod_amount ?? s.cod_amount) : 0;
      const service = body.service_type ?? s.service_type;
      const weight = Number(body.weight_kg ?? s.weight_kg);
      const p = await quote({ zoneId, merchantId: s.merchant_id, weightKg: weight, service, codAmount: cod }, c);
      vals.push(zoneId, p.zone.name, p.zone.branch_id, payment, cod, service, weight, p.shipping, p.codFee, p.vat, p.total, cod > 0 ? 'pending' : 'none');
      const n = vals.length;
      sets.push(
        `zone_id=$${n - 11}`, `recipient_city=$${n - 10}`, `destination_branch_id=$${n - 9}`, `payment_type=$${n - 8}`, `cod_amount=$${n - 7}`,
        `service_type=$${n - 6}`, `weight_kg=$${n - 5}`, `shipping_fee=$${n - 4}`, `cod_fee=$${n - 3}`, `vat_amount=$${n - 2}`, `total_fee=$${n - 1}`, `cod_status=$${n}`,
      );
      changes.pricing = { zoneId, payment, cod, service, weight, total: p.total };
    }
    if (!sets.length) return s;
    vals.push(id);
    const updated = await one(`UPDATE shipments SET ${sets.join(', ')}, updated_at=now() WHERE id=$${vals.length} RETURNING *`, vals, c);
    if (Object.keys(changes).length) {
      await c.query(
        `INSERT INTO shipment_events(shipment_id, status, title, description, user_id, actor_name, is_public) VALUES ($1,$2,$3,$4,$5,$6,false)`,
        [id, s.status, 'تعديل بيانات الشحنة', Object.keys(changes).join('، '), req.user?.id ?? null, req.user?.name ?? 'المستلم'],
      );
    }
    await audit(req, 'shipment.update', 'shipment', id, changes);
    publish('shipment', { id, tracking_no: s.tracking_no, status: s.status });
    return updated;
  });
}

shipmentsRouter.post(
  '/:id/status',
  requirePerm('shipments.status'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const to = oneOf(req.body, 'status', SHIPMENT_STATUSES);
    const force = bool(req.body, 'force') && can(req.user!.role, 'shipments.force');
    if (bool(req.body, 'force') && !force) throw forbidden('التعديل الإداري للحالة متاح للمدير فقط');
    const updated = await tx(async (c) => {
      const before = await one('SELECT run_id FROM shipments WHERE id=$1', [id], c);
      const u = await transition(c, id, to, {
        actor: req.user!,
        note: str(req.body, 'note', { max: 500 }),
        force,
        branchId: num(req.body, 'branch_id'),
        driverId: req.body.driver_id !== undefined ? num(req.body, 'driver_id') : undefined,
        failureReason: str(req.body, 'failure_reason'),
        receivedBy: str(req.body, 'received_by', { max: 120 }),
        podMethod: to === 'delivered' ? 'manual' : null,
      });
      await maybeCompleteRun(c, before?.run_id);
      return u;
    });
    await audit(req, 'shipment.status', 'shipment', id, { to, force });
    res.json(updated);
  }),
);

shipmentsRouter.post(
  '/bulk/status',
  requirePerm('shipments.status'),
  ah(async (req, res) => {
    const ids: number[] = (req.body.ids || []).map(Number).filter(Boolean);
    if (!ids.length) throw bad('لم يتم تحديد شحنات');
    const to = oneOf(req.body, 'status', SHIPMENT_STATUSES);
    const results: { id: number; ok: boolean; error?: string }[] = [];
    for (const id of ids) {
      try {
        await tx(async (c) => {
          const before = await one('SELECT run_id FROM shipments WHERE id=$1', [id], c);
          await transition(c, id, to, { actor: req.user!, note: str(req.body, 'note', { max: 500 }), branchId: num(req.body, 'branch_id') });
          await maybeCompleteRun(c, before?.run_id);
        });
        results.push({ id, ok: true });
      } catch (e: any) {
        results.push({ id, ok: false, error: e.message });
      }
    }
    await audit(req, 'shipment.bulk_status', 'shipment', null, { to, count: ids.length });
    res.json({ results, ok: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length });
  }),
);

shipmentsRouter.post(
  '/:id/otp',
  requirePerm('shipments.edit'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await one('UPDATE shipments SET otp_code=$1, updated_at=now() WHERE id=$2 RETURNING id, otp_code', [newOtp(), id]);
    if (!row) throw notFound();
    await audit(req, 'shipment.otp_regenerate', 'shipment', id);
    res.json(row);
  }),
);

shipmentsRouter.post(
  '/:id/note',
  requirePerm('shipments.view'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const note = str(req.body, 'note', { required: true, max: 1000, label: 'الملاحظة' });
    const s = await one('SELECT status FROM shipments WHERE id=$1', [id]);
    if (!s) throw notFound();
    await pool.query(
      `INSERT INTO shipment_events(shipment_id, status, title, description, user_id, actor_name, is_public) VALUES ($1,$2,'ملاحظة داخلية',$3,$4,$5,false)`,
      [id, s.status, note, req.user!.id, req.user!.name],
    );
    res.json({ ok: true });
  }),
);

shipmentsRouter.delete(
  '/:id',
  requirePerm('shipments.delete'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const s = await one('SELECT * FROM shipments WHERE id=$1', [id]);
    if (!s) throw notFound();
    if (!['created', 'cancelled'].includes(s.status)) throw bad('يمكن حذف الشحنات الجديدة أو الملغاة فقط');
    await pool.query('DELETE FROM shipments WHERE id=$1', [id]);
    await audit(req, 'shipment.delete', 'shipment', id, { tracking: s.tracking_no });
    res.json({ ok: true });
  }),
);
