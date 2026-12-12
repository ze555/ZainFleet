import { Router } from 'express';
import { one, q, tx, pool } from '../lib/db.js';
import { ah, bad, intParam, notFound, num, oneOf, str, normalizePhone } from '../lib/http.js';
import { hashPassword, requirePerm } from '../lib/auth.js';
import { audit } from '../services/audit.js';
import { DRIVER_STATUS, VEHICLE_TYPES } from '../../shared/domain.js';

export const fleetRouter = Router();

// ------------------------------ Drivers ------------------------------
fleetRouter.get(
  '/drivers',
  requirePerm('fleet.view', 'finance.view', 'livemap.view'),
  ah(async (req, res) => {
    const rows = await q(
      `SELECT u.id, u.name, u.email, u.phone, u.active, u.last_login_at, d.*, b.name branch_name, v.plate, v.type vehicle_type,
              (SELECT count(*)::int FROM shipments s WHERE s.driver_id=u.id AND s.status IN ('out_for_delivery','pickup_assigned')) active_count,
              (SELECT count(*)::int FROM shipments s WHERE s.driver_id=u.id AND s.status='delivered' AND s.delivered_at >= date_trunc('month', now())) delivered_month,
              (SELECT round(avg(s.rating)::numeric,2) FROM shipments s WHERE s.driver_id=u.id AND s.rating IS NOT NULL) rating,
              (SELECT coalesce(sum(s.cod_amount),0) FROM shipments s WHERE s.driver_id=u.id AND s.cod_status='collected') cash_on_hand
         FROM users u JOIN drivers d ON d.user_id=u.id LEFT JOIN branches b ON b.id=d.branch_id LEFT JOIN vehicles v ON v.id=d.vehicle_id
        WHERE u.role='driver' ORDER BY u.active DESC, u.name`,
    );
    res.json(rows);
  }),
);

fleetRouter.get(
  '/drivers/:id',
  requirePerm('fleet.view'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const d = await one(
      `SELECT u.id, u.name, u.email, u.phone, u.active, u.last_login_at, u.created_at joined_at, d.*, b.name branch_name, v.plate, v.type vehicle_type, v.model vehicle_model
         FROM users u JOIN drivers d ON d.user_id=u.id LEFT JOIN branches b ON b.id=d.branch_id LEFT JOIN vehicles v ON v.id=d.vehicle_id WHERE u.id=$1`,
      [id],
    );
    if (!d) throw notFound('المندوب غير موجود');
    const stats = await one(
      `SELECT count(*) FILTER (WHERE s.status='delivered')::int delivered,
              count(*) FILTER (WHERE s.status='delivered' AND s.delivered_at >= date_trunc('month', now()))::int delivered_month,
              (SELECT count(*)::int FROM shipment_events e WHERE e.user_id=$1 AND e.status='failed_attempt') failed,
              (SELECT count(*)::int FROM shipment_events e WHERE e.user_id=$1 AND e.status='picked_up') picked,
              round(avg(extract(epoch FROM (s.delivered_at - s.out_for_delivery_at))/60) FILTER (WHERE s.status='delivered' AND s.out_for_delivery_at IS NOT NULL)::numeric, 0) avg_minutes,
              round(avg(s.rating)::numeric, 2) rating,
              coalesce(sum(s.cod_amount) FILTER (WHERE s.cod_status='collected'),0) cash_on_hand
         FROM shipments s WHERE s.driver_id=$1`,
      [id],
    );
    const daily = await q(
      `SELECT to_char(d::date,'YYYY-MM-DD') AS day,
              (SELECT count(*)::int FROM shipments s WHERE s.driver_id=$1 AND s.status='delivered' AND s.delivered_at::date=d::date) delivered,
              (SELECT count(*)::int FROM shipment_events e WHERE e.user_id=$1 AND e.status='failed_attempt' AND e.created_at::date=d::date) failed
         FROM generate_series(CURRENT_DATE - 13, CURRENT_DATE, interval '1 day') d ORDER BY d`,
      [id],
    );
    const runs = await q(
      `SELECT r.id, r.code, r.type, r.status, r.planned_date, r.started_at, r.completed_at, r.distance_km,
              (SELECT count(*)::int FROM shipments s WHERE s.run_id=r.id) shipments
         FROM runs r WHERE r.driver_id=$1 ORDER BY r.created_at DESC LIMIT 15`,
      [id],
    );
    const handovers = await q('SELECT * FROM cash_handovers WHERE driver_id=$1 ORDER BY created_at DESC LIMIT 10', [id]);
    res.json({ ...d, stats, daily, runs, handovers });
  }),
);

fleetRouter.get(
  '/drivers/:id/track',
  requirePerm('fleet.view', 'livemap.view'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const date = String(req.query.date || new Date().toISOString().slice(0, 10));
    const points = await q(
      `SELECT lat, lng, speed, heading, recorded_at FROM location_pings WHERE driver_id=$1 AND recorded_at >= $2::date AND recorded_at < $2::date + interval '1 day' ORDER BY recorded_at LIMIT 5000`,
      [id, date],
    );
    const stops = await q(
      `SELECT e.status, e.title, e.lat, e.lng, e.created_at, s.tracking_no FROM shipment_events e JOIN shipments s ON s.id=e.shipment_id
        WHERE e.user_id=$1 AND e.created_at >= $2::date AND e.created_at < $2::date + interval '1 day' AND e.lat IS NOT NULL ORDER BY e.created_at`,
      [id, date],
    );
    res.json({ points, stops });
  }),
);

fleetRouter.post(
  '/drivers',
  requirePerm('fleet.manage'),
  ah(async (req, res) => {
    const b = req.body;
    const email = str(b, 'email', { required: true, label: 'البريد / اسم الدخول' })!.toLowerCase();
    const password = str(b, 'password', { required: true, label: 'كلمة المرور' })!;
    if (password.length < 6) throw bad('كلمة المرور قصيرة');
    const exists = await one('SELECT id FROM users WHERE lower(email)=$1', [email]);
    if (exists) throw bad('البريد مستخدم مسبقاً');
    const id = await tx(async (c) => {
      const u = await one(
        `INSERT INTO users(name, email, phone, password_hash, role, branch_id) VALUES ($1,$2,$3,$4,'driver',$5) RETURNING id`,
        [str(b, 'name', { required: true, label: 'الاسم' }), email, normalizePhone(str(b, 'phone') || ''), hashPassword(password), num(b, 'branch_id')],
        c,
      );
      await c.query(
        `INSERT INTO drivers(user_id, branch_id, vehicle_id, employee_no, national_id, license_no, license_expiry, commission_per_delivery, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'offline')`,
        [u.id, num(b, 'branch_id'), num(b, 'vehicle_id'), str(b, 'employee_no'), str(b, 'national_id'), str(b, 'license_no'), str(b, 'license_expiry'), num(b, 'commission_per_delivery', { def: 0 })],
      );
      return u.id;
    });
    await audit(req, 'driver.create', 'user', id);
    res.status(201).json({ id });
  }),
);

fleetRouter.patch(
  '/drivers/:id',
  requirePerm('fleet.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const b = req.body;
    await tx(async (c) => {
      await c.query(`UPDATE users SET name=COALESCE($1,name), phone=COALESCE($2,phone), branch_id=$3, active=COALESCE($4,active) WHERE id=$5 AND role='driver'`, [
        str(b, 'name'), str(b, 'phone'), num(b, 'branch_id'), typeof b.active === 'boolean' ? b.active : null, id,
      ]);
      await c.query(
        `UPDATE drivers SET branch_id=$1, vehicle_id=$2, employee_no=$3, national_id=$4, license_no=$5, license_expiry=$6, commission_per_delivery=COALESCE($7,commission_per_delivery),
                status=COALESCE($8,status) WHERE user_id=$9`,
        [num(b, 'branch_id'), num(b, 'vehicle_id'), str(b, 'employee_no'), str(b, 'national_id'), str(b, 'license_no'), str(b, 'license_expiry'), num(b, 'commission_per_delivery'),
          b.status ? oneOf(b, 'status', Object.keys(DRIVER_STATUS) as any) : null, id],
      );
      if (b.password) {
        if (String(b.password).length < 6) throw bad('كلمة المرور قصيرة');
        await c.query('UPDATE users SET password_hash=$1, token_version=token_version+1 WHERE id=$2', [hashPassword(String(b.password)), id]);
      }
    });
    await audit(req, 'driver.update', 'user', id);
    res.json({ ok: true });
  }),
);

// ------------------------------ Vehicles ------------------------------
fleetRouter.get(
  '/vehicles',
  requirePerm('fleet.view'),
  ah(async (_req, res) => {
    const rows = await q(
      `SELECT v.*, b.name branch_name, u.name driver_name, u.id driver_id
         FROM vehicles v LEFT JOIN branches b ON b.id=v.branch_id
         LEFT JOIN drivers d ON d.vehicle_id=v.id LEFT JOIN users u ON u.id=d.user_id
        ORDER BY v.status, v.plate`,
    );
    res.json(rows);
  }),
);

function vehicleParams(b: any) {
  return [
    str(b, 'plate', { required: true, label: 'رقم اللوحة' }),
    oneOf(b, 'type', Object.keys(VEHICLE_TYPES) as any, 'van'),
    str(b, 'model'),
    num(b, 'year'),
    str(b, 'color'),
    num(b, 'capacity_kg', { def: 500 }),
    num(b, 'branch_id'),
    oneOf(b, 'status', ['active', 'maintenance', 'inactive'] as const, 'active'),
    str(b, 'device_imei'),
    num(b, 'odometer_km', { def: 0 }),
    str(b, 'insurance_expiry'),
    str(b, 'license_expiry'),
    str(b, 'last_service_at'),
  ];
}

fleetRouter.post(
  '/vehicles',
  requirePerm('fleet.manage'),
  ah(async (req, res) => {
    const row = await one(
      `INSERT INTO vehicles(plate, type, model, year, color, capacity_kg, branch_id, status, device_imei, odometer_km, insurance_expiry, license_expiry, last_service_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      vehicleParams(req.body),
    ).catch((e) => {
      if (e.code === '23505') throw bad('رقم اللوحة أو رقم الجهاز مستخدم مسبقاً');
      throw e;
    });
    await audit(req, 'vehicle.create', 'vehicle', row.id);
    res.status(201).json(row);
  }),
);

fleetRouter.patch(
  '/vehicles/:id',
  requirePerm('fleet.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await one(
      `UPDATE vehicles SET plate=$1, type=$2, model=$3, year=$4, color=$5, capacity_kg=$6, branch_id=$7, status=$8, device_imei=$9, odometer_km=$10,
              insurance_expiry=$11, license_expiry=$12, last_service_at=$13 WHERE id=$14 RETURNING *`,
      [...vehicleParams(req.body), id],
    ).catch((e) => {
      if (e.code === '23505') throw bad('رقم اللوحة أو رقم الجهاز مستخدم مسبقاً');
      throw e;
    });
    if (!row) throw notFound();
    await audit(req, 'vehicle.update', 'vehicle', id);
    res.json(row);
  }),
);

fleetRouter.delete(
  '/vehicles/:id',
  requirePerm('fleet.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    await pool.query('DELETE FROM vehicles WHERE id=$1', [id]);
    await audit(req, 'vehicle.delete', 'vehicle', id);
    res.json({ ok: true });
  }),
);
