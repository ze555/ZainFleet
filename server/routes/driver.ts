import { Router } from 'express';
import { one, q, tx, pool } from '../lib/db.js';
import { ah, bad, forbidden, intParam, notFound, num, oneOf, str } from '../lib/http.js';
import { requireRole } from '../lib/auth.js';
import { maybeCompleteRun, transition } from '../services/shipments.js';
import { audit } from '../services/audit.js';
import { publish } from '../lib/events.js';
import { notify } from '../services/notify.js';
import { DRIVER_STATUS, FAILURE_REASONS } from '../../shared/domain.js';
import { startRun, completeRun, runDetail } from './dispatch.js';
import { createHandover } from './finance.js';

export const driverRouter = Router();
driverRouter.use(requireRole('driver'));

const MAX_IMAGE = 600_000; // ~600KB data URL

driverRouter.get(
  '/summary',
  ah(async (req, res) => {
    const id = req.user!.id;
    const [profile, counts, runs] = await Promise.all([
      one(
        `SELECT d.*, v.plate, v.type vehicle_type, v.model vehicle_model, b.name branch_name, b.lat branch_lat, b.lng branch_lng, b.address branch_address
           FROM drivers d LEFT JOIN vehicles v ON v.id=d.vehicle_id LEFT JOIN branches b ON b.id=d.branch_id WHERE d.user_id=$1`,
        [id],
      ),
      one(
        `SELECT count(*) FILTER (WHERE status='out_for_delivery')::int to_deliver,
                count(*) FILTER (WHERE status='pickup_assigned')::int to_pickup,
                count(*) FILTER (WHERE status='at_hub' AND run_id IS NOT NULL)::int to_load,
                count(*) FILTER (WHERE status='delivered' AND delivered_at::date=CURRENT_DATE)::int delivered_today,
                count(*) FILTER (WHERE status='failed_attempt')::int failed_today,
                coalesce(sum(cod_amount) FILTER (WHERE cod_status='collected'),0) cash_on_hand,
                coalesce(sum(cod_amount) FILTER (WHERE cod_status='collected' AND cash_handover_id IS NULL),0) cash_unsubmitted,
                count(*) FILTER (WHERE status='delivered' AND delivered_at >= date_trunc('month', now()))::int delivered_month,
                round(avg(rating)::numeric,2) rating
           FROM shipments WHERE driver_id=$1`,
        [id],
      ),
      q(
        `SELECT r.*, (SELECT count(*)::int FROM shipments s WHERE s.run_id=r.id) total,
                (SELECT count(*)::int FROM shipments s WHERE s.run_id=r.id AND s.status IN ('delivered','picked_up')) done
           FROM runs r WHERE r.driver_id=$1 AND r.status IN ('planned','in_progress') ORDER BY r.status DESC, r.created_at`,
        [id],
      ),
    ]);
    res.json({ profile, counts, runs });
  }),
);

driverRouter.get(
  '/tasks',
  ah(async (req, res) => {
    const rows = await q(
      `SELECT s.id, s.tracking_no, s.status, s.priority, s.service_type, s.payment_type, s.cod_amount, s.recipient_name, s.recipient_phone, s.recipient_phone2,
              s.recipient_city, s.recipient_district, s.recipient_address, s.recipient_lat, s.recipient_lng, s.delivery_instructions,
              s.sender_name, s.sender_phone, s.sender_address, s.sender_lat, s.sender_lng, s.pieces, s.weight_kg, s.fragile, s.content_desc,
              s.attempts, s.max_attempts, s.run_id, s.run_seq, s.last_failure_reason, r.code run_code, r.type run_type, r.status run_status, m.name merchant_name
         FROM shipments s LEFT JOIN runs r ON r.id=s.run_id LEFT JOIN merchants m ON m.id=s.merchant_id
        WHERE s.driver_id=$1 AND (s.status IN ('out_for_delivery','pickup_assigned','failed_attempt','picked_up','in_transit') OR (s.status='at_hub' AND s.run_id IS NOT NULL))
        ORDER BY CASE s.status WHEN 'out_for_delivery' THEN 0 WHEN 'pickup_assigned' THEN 1 WHEN 'picked_up' THEN 2 WHEN 'failed_attempt' THEN 3 ELSE 4 END, s.run_seq NULLS LAST, s.id`,
      [req.user!.id],
    );
    res.json(rows);
  }),
);

driverRouter.get(
  '/history',
  ah(async (req, res) => {
    res.json(
      await q(
        `SELECT s.id, s.tracking_no, s.status, s.recipient_name, s.recipient_city, s.cod_amount, s.cod_status, s.delivered_at, s.updated_at, s.rating
           FROM shipments s WHERE s.driver_id=$1 AND s.status IN ('delivered','returned') ORDER BY s.updated_at DESC LIMIT 100`,
        [req.user!.id],
      ),
    );
  }),
);

async function ownShipment(id: number, driverId: number) {
  const s = await one('SELECT * FROM shipments WHERE id=$1', [id]);
  if (!s) throw notFound('الشحنة غير موجودة');
  if (s.driver_id !== driverId) throw forbidden('هذه الشحنة غير مسندة إليك');
  return s;
}

driverRouter.get(
  '/shipments/:id',
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const s = await ownShipment(id, req.user!.id);
    const events = await q('SELECT status, title, description, created_at FROM shipment_events WHERE shipment_id=$1 ORDER BY created_at', [id]);
    const { otp_code: _otp, pod_signature: _sig, pod_photo: _ph, ...safe } = s;
    res.json({ ...safe, events });
  }),
);

driverRouter.post(
  '/shipments/:id/pickup',
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const s = await ownShipment(id, req.user!.id);
    const out = await tx((c) => transition(c, s.id, 'picked_up', { actor: req.user!, lat: num(req.body, 'lat'), lng: num(req.body, 'lng'), note: str(req.body, 'note') }));
    res.json(out);
  }),
);

driverRouter.post(
  '/shipments/:id/deliver',
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const s = await ownShipment(id, req.user!.id);
    const method = oneOf(req.body, 'method', ['otp', 'signature', 'photo'] as const, 'otp');
    const signature = str(req.body, 'signature');
    const photo = str(req.body, 'photo');
    if (signature && signature.length > MAX_IMAGE) throw bad('ملف التوقيع كبير');
    if (photo && photo.length > MAX_IMAGE * 2) throw bad('الصورة كبيرة جداً');
    if (method === 'signature' && !signature) throw bad('التوقيع مطلوب');
    if (method === 'photo' && !photo) throw bad('صورة إثبات التسليم مطلوبة');
    if (s.cod_amount > 0 && !req.body.cod_confirmed) throw bad(`يرجى تأكيد استلام مبلغ التحصيل (${s.cod_amount})`);
    const out = await tx(async (c) => {
      const u = await transition(c, id, 'delivered', {
        actor: req.user!,
        podMethod: method,
        otp: str(req.body, 'otp'),
        receivedBy: str(req.body, 'received_by', { max: 120 }),
        podSignature: signature,
        podPhoto: photo,
        lat: num(req.body, 'lat'),
        lng: num(req.body, 'lng'),
        note: str(req.body, 'note'),
      });
      await maybeCompleteRun(c, s.run_id);
      return u;
    });
    res.json({ id: out.id, status: out.status });
  }),
);

driverRouter.post(
  '/shipments/:id/fail',
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const s = await ownShipment(id, req.user!.id);
    const reason = oneOf(req.body, 'reason', FAILURE_REASONS.map((r) => r.code));
    const out = await tx(async (c) => {
      const u = await transition(c, id, 'failed_attempt', { actor: req.user!, failureReason: reason, note: str(req.body, 'note', { max: 300 }), lat: num(req.body, 'lat'), lng: num(req.body, 'lng') });
      await maybeCompleteRun(c, s.run_id);
      return u;
    });
    res.json({ id: out.id, status: out.status, attempts: out.attempts });
  }),
);

/** Re-attempt a failed shipment within the same run (e.g., recipient called back). */
driverRouter.post(
  '/shipments/:id/retry',
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const s = await ownShipment(id, req.user!.id);
    if (s.status !== 'failed_attempt') throw bad('الشحنة ليست في حالة محاولة فاشلة');
    if (s.attempts >= s.max_attempts) throw bad('تم استنفاد عدد المحاولات، أعد الشحنة للفرع');
    const out = await tx((c) => transition(c, id, 'out_for_delivery', { actor: req.user!, note: 'إعادة محاولة التسليم', silent: true }));
    res.json(out);
  }),
);

driverRouter.get('/runs/:id', ah(async (req, res) => {
  const r = await runDetail(intParam(req.params.id));
  if (r.driver_id !== req.user!.id) throw forbidden();
  res.json(r);
}));

driverRouter.post(
  '/runs/:id/start',
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const run = await one('SELECT driver_id FROM runs WHERE id=$1', [id]);
    if (!run || run.driver_id !== req.user!.id) throw forbidden();
    await tx((c) => startRun(c, id, req.user!));
    await audit(req, 'run.start', 'run', id);
    res.json({ ok: true });
  }),
);

driverRouter.post(
  '/runs/:id/complete',
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const run = await one('SELECT driver_id, type FROM runs WHERE id=$1', [id]);
    if (!run || run.driver_id !== req.user!.id) throw forbidden();
    await tx((c) => completeRun(c, id, req.user!));
    await audit(req, 'run.complete', 'run', id);
    res.json({ ok: true });
  }),
);

driverRouter.post(
  '/location',
  ah(async (req, res) => {
    const lat = num(req.body, 'lat', { required: true, min: -90, max: 90 })!;
    const lng = num(req.body, 'lng', { required: true, min: -180, max: 180 })!;
    const speed = num(req.body, 'speed');
    const heading = num(req.body, 'heading');
    await recordLocation(req.user!.id, { lat, lng, speed, heading, accuracy: num(req.body, 'accuracy'), source: 'app' });
    res.json({ ok: true });
  }),
);

export async function recordLocation(driverId: number, p: { lat: number; lng: number; speed?: number | null; heading?: number | null; accuracy?: number | null; source: string }) {
  await pool.query(
    `UPDATE drivers SET last_lat=$1, last_lng=$2, last_speed=$3, last_heading=$4, last_seen_at=now(), location_source=$5,
            status=CASE WHEN status='offline' THEN 'available' ELSE status END WHERE user_id=$6`,
    [p.lat, p.lng, p.speed ?? null, p.heading ?? null, p.source, driverId],
  );
  await pool.query('INSERT INTO location_pings(driver_id, lat, lng, speed, heading, accuracy, source) VALUES ($1,$2,$3,$4,$5,$6,$7)', [
    driverId, p.lat, p.lng, p.speed ?? null, p.heading ?? null, p.accuracy ?? null, p.source,
  ]);
  publish('location', { driver_id: driverId, lat: p.lat, lng: p.lng, speed: p.speed, heading: p.heading, at: new Date().toISOString() }, { staff: true });
}

driverRouter.post(
  '/status',
  ah(async (req, res) => {
    const status = oneOf(req.body, 'status', Object.keys(DRIVER_STATUS) as any);
    await pool.query('UPDATE drivers SET status=$1 WHERE user_id=$2', [status, req.user!.id]);
    publish('driver', { id: req.user!.id, status });
    res.json({ ok: true, status });
  }),
);

driverRouter.get(
  '/cash',
  ah(async (req, res) => {
    const [shipments, handovers] = await Promise.all([
      q(`SELECT id, tracking_no, recipient_name, cod_amount, cod_collected_at, cash_handover_id FROM shipments WHERE driver_id=$1 AND cod_status='collected' ORDER BY cod_collected_at`, [req.user!.id]),
      q('SELECT * FROM cash_handovers WHERE driver_id=$1 ORDER BY created_at DESC LIMIT 20', [req.user!.id]),
    ]);
    res.json({ shipments, handovers });
  }),
);

driverRouter.post(
  '/cash/handover',
  ah(async (req, res) => {
    const h = await tx((c) => createHandover(c, req.user!.id, req.user!, false, str(req.body, 'notes')));
    await notify({ roles: ['accountant', 'admin'] }, { title: `طلب توريد نقدية ${h.code}`, body: `${req.user!.name} — ${h.amount}`, link: '/app/finance', level: 'warning' });
    res.status(201).json(h);
  }),
);
