import { Router } from 'express';
import { one, q, tx, pool } from '../lib/db.js';
import { ah, bad, HttpError, num, oneOf, str } from '../lib/http.js';
import { clientIp, issueToken, rateLimit, readToken } from '../lib/auth.js';
import { companySettings } from '../services/settings.js';
import { maybeCompleteRun, quote, transition, addEvent } from '../services/shipments.js';
import { createTicket } from './tickets.js';
import { notify } from '../services/notify.js';
import { publish } from '../lib/events.js';
import { haversineKm, STATUS_META, SERVICE_TYPES, TICKET_CATEGORIES, VEHICLE_TYPES, type ShipmentStatus } from '../../shared/domain.js';

export const publicRouter = Router();

publicRouter.get(
  '/config',
  ah(async (_req, res) => {
    const s = await companySettings();
    const zones = await q('SELECT id, name, region, base_price, sla_days FROM zones WHERE active ORDER BY name');
    const stats = await one(`SELECT count(*)::int delivered FROM shipments WHERE status='delivered'`);
    const branches = await q('SELECT name, city, address, phone, lat, lng, type FROM branches WHERE active ORDER BY type, name');
    res.json({
      company: { name: s.name, name_en: s.name_en, tagline: s.tagline, phone: s.phone, whatsapp: s.whatsapp, email: s.email, address: s.address, currency: s.currency, working_hours: s.working_hours, vat_pct: s.vat_pct, allow_recipient_confirm: s.allow_recipient_confirm, vat_number: s.vat_number, cr_number: s.cr_number, website: s.website },
      zones, branches, stats, demo: process.env.DEMO_MODE !== 'false',
    });
  }),
);

publicRouter.post(
  '/quote',
  ah(async (req, res) => {
    rateLimit(`quote:${clientIp(req)}`, 60, 60_000);
    const r = await quote({
      zoneId: num(req.body, 'zone_id', { required: true, label: 'المدينة' })!,
      weightKg: num(req.body, 'weight_kg', { def: 1, min: 0.1, max: 1000 })!,
      service: oneOf(req.body, 'service_type', Object.keys(SERVICE_TYPES) as any, 'standard'),
      codAmount: num(req.body, 'cod_amount', { def: 0, min: 0 })!,
    });
    const { zone, ...rest } = r;
    res.json({ ...rest, zone: { id: zone.id, name: zone.name } });
  }),
);

const mask = (s: string | null | undefined) => (s ? s.replace(/^(.{3}).*(.{2})$/, (_m, a, b) => `${a}•••••${b}`) : null);
const firstName = (s: string | null | undefined) => (s ? s.split(' ')[0] : null);

async function findShipment(no: string) {
  const s = await one(
    `SELECT s.*, u.name driver_name, u.phone driver_phone, d.last_lat, d.last_lng, d.last_seen_at, d.last_speed, d.last_heading, v.plate, v.type vehicle_type,
            m.name merchant_name, z.name zone_name, cb.name current_branch_name
       FROM shipments s LEFT JOIN users u ON u.id=s.driver_id LEFT JOIN drivers d ON d.user_id=s.driver_id
       LEFT JOIN vehicles v ON v.id=COALESCE(s.vehicle_id, d.vehicle_id) LEFT JOIN merchants m ON m.id=s.merchant_id
       LEFT JOIN zones z ON z.id=s.zone_id LEFT JOIN branches cb ON cb.id=s.current_branch_id
      WHERE upper(s.tracking_no)=upper($1)`,
    [no.trim()],
  );
  if (!s) throw new HttpError(404, 'لم نعثر على شحنة بهذا الرقم، تأكد من الرقم وحاول مجدداً');
  return s;
}

function verifiedFor(req: any, s: any) {
  const p = readToken<{ t: string; sid: number }>(req.headers['x-track-token'] || req.body?.token);
  return !!p && p.t === 'track' && p.sid === s.id;
}

publicRouter.get(
  '/track/:no',
  ah(async (req, res) => {
    rateLimit(`track:${clientIp(req)}`, 120, 60_000);
    const s = await findShipment(String(req.params.no));
    const verified = verifiedFor(req, s);
    const events = await q(
      `SELECT e.status, e.title, e.description, e.created_at, b.name branch_name, b.city branch_city FROM shipment_events e
        LEFT JOIN branches b ON b.id=e.branch_id WHERE e.shipment_id=$1 AND e.is_public ORDER BY e.created_at, e.id`,
      [s.id],
    );
    const live = s.status === 'out_for_delivery' && s.last_lat != null;
    let eta: null | { km: number; minutes: number; stops_before: number } = null;
    if (live && s.recipient_lat != null) {
      const before = s.run_id
        ? await one<{ n: number }>(`SELECT count(*)::int n FROM shipments WHERE run_id=$1 AND status='out_for_delivery' AND run_seq < $2`, [s.run_id, s.run_seq ?? 0])
        : { n: 0 };
      const km = haversineKm(s.last_lat, s.last_lng, s.recipient_lat, s.recipient_lng) * 1.3;
      eta = { km: Math.round(km * 10) / 10, minutes: Math.round((km / 28) * 60 + (before?.n || 0) * 9 + 3), stops_before: before?.n || 0 };
    }
    const settings = await companySettings();
    res.json({
      tracking_no: s.tracking_no,
      status: s.status,
      status_label: STATUS_META[s.status as ShipmentStatus].publicLabel,
      step: STATUS_META[s.status as ShipmentStatus].step,
      service_type: s.service_type,
      merchant_name: s.merchant_name || s.sender_name,
      recipient_name: verified ? s.recipient_name : firstName(s.recipient_name),
      recipient_city: s.recipient_city,
      recipient_address: verified ? s.recipient_address : null,
      recipient_district: s.recipient_district,
      destination: s.recipient_lat != null ? { lat: verified ? s.recipient_lat : Math.round(s.recipient_lat * 100) / 100, lng: verified ? s.recipient_lng : Math.round(s.recipient_lng * 100) / 100 } : null,
      pieces: s.pieces,
      weight_kg: s.weight_kg,
      payment_type: s.payment_type,
      cod_amount: s.payment_type === 'cod' ? s.cod_amount : 0,
      expected_delivery: s.expected_delivery,
      scheduled_date: s.scheduled_date,
      delivered_at: s.delivered_at,
      received_by: verified ? s.received_by : s.received_by ? firstName(s.received_by) : null,
      attempts: s.attempts,
      last_failure_reason: s.last_failure_reason,
      current_branch: s.status === 'at_hub' ? s.current_branch_name : null,
      rating: s.rating,
      delivery_instructions: verified ? s.delivery_instructions : null,
      driver: ['out_for_delivery', 'pickup_assigned', 'failed_attempt'].includes(s.status) && s.driver_name
        ? {
            name: firstName(s.driver_name),
            phone: verified ? s.driver_phone : mask(s.driver_phone),
            vehicle: s.vehicle_type ? VEHICLE_TYPES[s.vehicle_type as keyof typeof VEHICLE_TYPES] : null,
            plate: s.plate,
            location: live ? { lat: s.last_lat, lng: s.last_lng, heading: s.last_heading, speed: s.last_speed, seen_at: s.last_seen_at } : null,
          }
        : null,
      eta,
      verified,
      otp: verified && s.status === 'out_for_delivery' ? s.otp_code : null,
      can_confirm: verified && s.status === 'out_for_delivery' && settings.allow_recipient_confirm,
      can_rate: verified && s.status === 'delivered' && !s.rating,
      can_update: verified && !STATUS_META[s.status as ShipmentStatus].final,
      events,
      company: { name: settings.name, phone: settings.phone, whatsapp: settings.whatsapp },
    });
  }),
);

publicRouter.post(
  '/track/:no/verify',
  ah(async (req, res) => {
    rateLimit(`verify:${clientIp(req)}`, 15, 10 * 60_000);
    const s = await findShipment(String(req.params.no));
    const last4 = str(req.body, 'phone_last4', { required: true, label: 'آخر 4 أرقام من الجوال' })!.replace(/\D/g, '');
    const phones = [s.recipient_phone, s.recipient_phone2].filter(Boolean).map((p: string) => p.replace(/\D/g, ''));
    if (last4.length !== 4 || !phones.some((p) => p.endsWith(last4))) throw bad('الرقم غير مطابق لجوال المستلم');
    res.json({ token: issueToken({ t: 'track', sid: s.id }, 60 * 60 * 6) });
  }),
);

function requireVerified(req: any, s: any) {
  if (!verifiedFor(req, s)) throw new HttpError(401, 'يرجى التحقق من رقم الجوال أولاً');
}

/** Recipient confirms receipt from the tracking page (proof: verified phone + location). */
publicRouter.post(
  '/track/:no/confirm',
  ah(async (req, res) => {
    const s = await findShipment(String(req.params.no));
    requireVerified(req, s);
    const settings = await companySettings();
    if (!settings.allow_recipient_confirm) throw bad('تأكيد الاستلام يتم عبر المندوب');
    if (s.status !== 'out_for_delivery') throw bad('لا يمكن تأكيد الاستلام في هذه المرحلة');
    await tx(async (c) => {
      await transition(c, s.id, 'delivered', {
        actor: null,
        actorName: `${s.recipient_name} (المستلم)`,
        podMethod: 'recipient',
        receivedBy: str(req.body, 'received_by') || s.recipient_name,
        lat: num(req.body, 'lat'),
        lng: num(req.body, 'lng'),
        note: 'أكّد المستلم الاستلام عبر صفحة التتبع',
      });
      await maybeCompleteRun(c, s.run_id);
      if (s.driver_id) await notify({ userIds: [s.driver_id] }, { title: `أكّد المستلم استلام ${s.tracking_no}`, level: 'success', link: '/driver' }, c);
    });
    res.json({ ok: true });
  }),
);

publicRouter.post(
  '/track/:no/rate',
  ah(async (req, res) => {
    const s = await findShipment(String(req.params.no));
    requireVerified(req, s);
    if (s.status !== 'delivered') throw bad('يمكن التقييم بعد التسليم فقط');
    const rating = num(req.body, 'rating', { required: true, min: 1, max: 5, label: 'التقييم' })!;
    await pool.query('UPDATE shipments SET rating=$1, feedback=$2 WHERE id=$3', [Math.round(rating), str(req.body, 'feedback', { max: 1000 }), s.id]);
    if (rating <= 2) {
      await notify({ roles: ['support', 'manager'] }, { title: `تقييم منخفض (${rating}★) — ${s.tracking_no}`, body: str(req.body, 'feedback') || undefined, link: `/app/shipments/${s.id}`, level: 'warning' });
    }
    res.json({ ok: true });
  }),
);

/** Recipient updates delivery instructions / preferred date / precise location. */
publicRouter.post(
  '/track/:no/update',
  ah(async (req, res) => {
    const s = await findShipment(String(req.params.no));
    requireVerified(req, s);
    if (STATUS_META[s.status as ShipmentStatus].final) throw bad('الشحنة مغلقة');
    const instructions = str(req.body, 'delivery_instructions', { max: 400 });
    const date = str(req.body, 'scheduled_date', { max: 10 });
    const lat = num(req.body, 'lat', { min: -90, max: 90 });
    const lng = num(req.body, 'lng', { min: -180, max: 180 });
    const address = str(req.body, 'recipient_address', { max: 400 });
    if (date && date < new Date().toISOString().slice(0, 10)) throw bad('التاريخ في الماضي');
    await pool.query(
      `UPDATE shipments SET delivery_instructions=COALESCE($1, delivery_instructions), scheduled_date=COALESCE($2::date, scheduled_date),
              recipient_lat=COALESCE($3, recipient_lat), recipient_lng=COALESCE($4, recipient_lng), recipient_address=COALESCE($5, recipient_address), updated_at=now() WHERE id=$6`,
      [instructions, date, lat, lng, address, s.id],
    );
    const parts = [instructions && 'تعليمات التوصيل', date && `موعد مفضل ${date}`, lat != null && 'الموقع على الخريطة', address && 'العنوان'].filter(Boolean);
    await addEvent(pool, s.id, s.status, { title: 'حدّث المستلم بيانات التوصيل', description: parts.join('، '), actorName: 'المستلم', isPublic: false });
    if (s.driver_id) await notify({ userIds: [s.driver_id] }, { title: `تحديث من المستلم — ${s.tracking_no}`, body: parts.join('، '), link: `/driver/shipments/${s.id}` });
    publish('shipment', { id: s.id, tracking_no: s.tracking_no, status: s.status });
    res.json({ ok: true });
  }),
);

publicRouter.post(
  '/track/:no/ticket',
  ah(async (req, res) => {
    rateLimit(`pticket:${clientIp(req)}`, 5, 60 * 60_000);
    const s = await findShipment(String(req.params.no));
    requireVerified(req, s);
    const t = await createTicket({
      shipmentId: s.id, merchantId: s.merchant_id, contactName: s.recipient_name, contactPhone: s.recipient_phone,
      category: oneOf(req.body, 'category', Object.keys(TICKET_CATEGORIES) as any, 'other'),
      subject: `${TICKET_CATEGORIES[(req.body.category as keyof typeof TICKET_CATEGORIES) || 'other'] || 'استفسار'} — ${s.tracking_no}`,
      body: str(req.body, 'body', { required: true, max: 2000, label: 'الرسالة' })!,
      source: 'tracking_page', authorName: `${s.recipient_name} (المستلم)`,
    });
    res.status(201).json({ code: t.code });
  }),
);
