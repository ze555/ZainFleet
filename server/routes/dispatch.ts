import { Router } from 'express';
import type pg from 'pg';
import { one, q, tx } from '../lib/db.js';
import { ah, bad, intParam, notFound, num, oneOf, str } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { audit } from '../services/audit.js';
import { codeFor, maybeCompleteRun, transition } from '../services/shipments.js';
import { notify } from '../services/notify.js';
import { publish } from '../lib/events.js';
import { haversineKm, RUN_TYPES, type RunType } from '../../shared/domain.js';
import { SHIPMENT_JOINS, SHIPMENT_LIST_COLUMNS } from '../services/queries.js';
import type { AuthUser } from '../lib/auth.js';

export const dispatchRouter = Router();

/** Nearest-neighbour ordering of stops starting from a point; returns ordered ids and total km. */
export function orderStops<T extends { id: number; lat: number | null; lng: number | null }>(start: { lat: number; lng: number } | null, stops: T[]) {
  const withCoords = stops.filter((s) => s.lat != null && s.lng != null);
  const without = stops.filter((s) => s.lat == null || s.lng == null);
  const ordered: T[] = [];
  let cur = start ?? (withCoords[0] ? { lat: withCoords[0].lat!, lng: withCoords[0].lng! } : null);
  let km = 0;
  const pool = [...withCoords];
  while (pool.length && cur) {
    let best = 0;
    let bestD = Infinity;
    pool.forEach((s, i) => {
      const d = haversineKm(cur!.lat, cur!.lng, s.lat!, s.lng!);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    const [next] = pool.splice(best, 1);
    km += bestD;
    ordered.push(next);
    cur = { lat: next.lat!, lng: next.lng! };
  }
  return { ordered: [...ordered, ...without], km: Math.round(km * 1.3 * 10) / 10 }; // 1.3 = road factor
}

dispatchRouter.get(
  '/board',
  requirePerm('dispatch.manage'),
  ah(async (req, res) => {
    const branchId = req.query.branch_id ? Number(req.query.branch_id) : null;
    const branchCond = branchId ? 'AND (s.current_branch_id = $1 OR (s.current_branch_id IS NULL AND s.origin_branch_id = $1))' : '';
    const params = branchId ? [branchId] : [];
    const [readyDelivery, readyPickup, readyTransfer, drivers] = await Promise.all([
      q(
        `SELECT ${SHIPMENT_LIST_COLUMNS} ${SHIPMENT_JOINS}
          WHERE s.status IN ('at_hub','failed_attempt') AND s.run_id IS NULL
            AND (s.destination_branch_id IS NULL OR s.current_branch_id IS NULL OR s.destination_branch_id = s.current_branch_id)
            ${branchCond}
          ORDER BY CASE s.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, CASE s.service_type WHEN 'same_day' THEN 0 WHEN 'express' THEN 1 ELSE 2 END, s.expected_delivery NULLS LAST, s.created_at
          LIMIT 500`,
        params,
      ),
      q(
        `SELECT ${SHIPMENT_LIST_COLUMNS}, s.sender_address, s.sender_city, s.sender_lat, s.sender_lng ${SHIPMENT_JOINS}
          WHERE s.status = 'created' AND s.run_id IS NULL ${branchId ? 'AND s.origin_branch_id = $1' : ''}
          ORDER BY s.created_at LIMIT 500`,
        params,
      ),
      q(
        `SELECT ${SHIPMENT_LIST_COLUMNS}, db.name destination_branch_name ${SHIPMENT_JOINS} LEFT JOIN branches db ON db.id = s.destination_branch_id
          WHERE s.status = 'at_hub' AND s.run_id IS NULL AND s.destination_branch_id IS NOT NULL AND s.current_branch_id IS NOT NULL
            AND s.destination_branch_id <> s.current_branch_id ${branchId ? 'AND s.current_branch_id = $1' : ''}
          ORDER BY s.created_at LIMIT 500`,
        params,
      ),
      driverBoard(branchId),
    ]);
    res.json({ readyDelivery, readyPickup, readyTransfer, drivers });
  }),
);

export async function driverBoard(branchId: number | null) {
  return q(
    `SELECT u.id, u.name, u.phone, d.status, d.branch_id, b.name branch_name, d.vehicle_id, v.plate, v.type vehicle_type, v.capacity_kg,
            d.last_lat, d.last_lng, d.last_seen_at, d.last_speed,
            (SELECT count(*)::int FROM shipments s WHERE s.driver_id=u.id AND s.status IN ('out_for_delivery','pickup_assigned')) active_count,
            (SELECT count(*)::int FROM shipments s WHERE s.driver_id=u.id AND s.status='at_hub') planned_count,
            (SELECT count(*)::int FROM shipments s WHERE s.driver_id=u.id AND s.status='delivered' AND s.delivered_at::date = CURRENT_DATE) delivered_today,
            (SELECT coalesce(sum(s.cod_amount),0) FROM shipments s WHERE s.driver_id=u.id AND s.cod_status='collected') cash_on_hand
       FROM users u JOIN drivers d ON d.user_id=u.id
       LEFT JOIN vehicles v ON v.id=d.vehicle_id LEFT JOIN branches b ON b.id=d.branch_id
      WHERE u.role='driver' AND u.active ${branchId ? 'AND d.branch_id=$1' : ''}
      ORDER BY CASE d.status WHEN 'available' THEN 0 WHEN 'on_route' THEN 1 WHEN 'on_break' THEN 2 ELSE 3 END, u.name`,
    branchId ? [branchId] : [],
  );
}

/** Create a run and attach shipments. Used by manual dispatch and auto-planning. */
export async function createRun(
  c: pg.PoolClient,
  actor: AuthUser,
  p: { type: RunType; driverId: number; vehicleId?: number | null; branchId?: number | null; toBranchId?: number | null; shipmentIds: number[]; plannedDate?: string | null; notes?: string | null },
) {
  const driver = await one(
    `SELECT u.id, u.name, d.vehicle_id, d.branch_id FROM users u JOIN drivers d ON d.user_id=u.id WHERE u.id=$1 AND u.role='driver' AND u.active`,
    [p.driverId],
    c,
  );
  if (!driver) throw bad('المندوب غير موجود أو غير نشط');
  if (!p.shipmentIds.length) throw bad('اختر شحنة واحدة على الأقل');
  if (p.type === 'transfer' && !p.toBranchId) throw bad('حدد الفرع المستلم للنقل');
  const branchId = p.branchId ?? driver.branch_id ?? actor.branch_id ?? null;
  const branch = branchId ? await one('SELECT lat, lng FROM branches WHERE id=$1', [branchId], c) : null;
  const code = await codeFor(p.type === 'pickup' ? 'PU' : p.type === 'transfer' ? 'TR' : p.type === 'return' ? 'RT' : 'DR', `run_${p.type}`, c);
  const run = await one(
    `INSERT INTO runs(code, type, driver_id, vehicle_id, branch_id, to_branch_id, planned_date, notes, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::date, CURRENT_DATE),$8,$9) RETURNING *`,
    [code, p.type, driver.id, p.vehicleId ?? driver.vehicle_id, branchId, p.toBranchId ?? null, p.plannedDate ?? null, p.notes ?? null, actor.id],
    c,
  );

  const shipments = await q('SELECT * FROM shipments WHERE id = ANY($1) FOR UPDATE', [p.shipmentIds], c);
  if (shipments.length !== p.shipmentIds.length) throw bad('بعض الشحنات غير موجودة');
  for (const s of shipments) {
    if (s.run_id) throw bad(`الشحنة ${s.tracking_no} مرتبطة بجولة أخرى (${s.run_id})`);
    const allowed: Record<RunType, string[]> = {
      pickup: ['created'],
      delivery: ['at_hub', 'failed_attempt'],
      transfer: ['at_hub'],
      return: ['returning', 'at_hub'],
    };
    if (!allowed[p.type].includes(s.status)) throw bad(`الشحنة ${s.tracking_no} ليست جاهزة لـ${RUN_TYPES[p.type]}`);
  }
  const stops = shipments.map((s) =>
    p.type === 'pickup' ? { id: s.id, lat: s.sender_lat, lng: s.sender_lng } : { id: s.id, lat: s.recipient_lat, lng: s.recipient_lng },
  );
  const { ordered, km } = orderStops(branch?.lat != null ? { lat: branch.lat, lng: branch.lng } : null, stops);
  await c.query('UPDATE runs SET distance_km=$1 WHERE id=$2', [km, run.id]);

  for (let i = 0; i < ordered.length; i++) {
    const sid = ordered[i].id;
    if (p.type === 'pickup') {
      await transition(c, sid, 'pickup_assigned', { actor, driverId: driver.id, runId: run.id });
    } else {
      await c.query('UPDATE shipments SET run_id=$1, driver_id=$2, vehicle_id=$3, updated_at=now() WHERE id=$4', [run.id, driver.id, run.vehicle_id, sid]);
      await c.query(
        `INSERT INTO shipment_events(shipment_id, status, title, description, user_id, actor_name, is_public)
         SELECT id, status, 'إسناد إلى جولة', $2, $3, $4, false FROM shipments WHERE id=$1`,
        [sid, `${run.code} — المندوب ${driver.name}`, actor.id, actor.name],
      );
    }
    await c.query('UPDATE shipments SET run_seq=$1 WHERE id=$2', [i + 1, sid]);
  }
  await notify({ userIds: [driver.id] }, { title: `جولة جديدة ${run.code}`, body: `${RUN_TYPES[p.type]} — ${ordered.length} شحنة`, link: '/driver', level: 'info' }, c);
  publish('run', { id: run.id, status: 'planned' }, { staff: true, userIds: [driver.id] });
  return { ...run, distance_km: km, count: ordered.length };
}

dispatchRouter.post(
  '/runs',
  requirePerm('dispatch.manage'),
  ah(async (req, res) => {
    const type = oneOf(req.body, 'type', Object.keys(RUN_TYPES) as RunType[], 'delivery');
    const ids: number[] = (req.body.shipment_ids || []).map(Number).filter(Boolean);
    const run = await tx((c) =>
      createRun(c, req.user!, {
        type,
        driverId: num(req.body, 'driver_id', { required: true, label: 'المندوب' })!,
        vehicleId: num(req.body, 'vehicle_id'),
        branchId: num(req.body, 'branch_id'),
        toBranchId: num(req.body, 'to_branch_id'),
        shipmentIds: ids,
        plannedDate: str(req.body, 'planned_date'),
        notes: str(req.body, 'notes', { max: 500 }),
      }),
    );
    if (req.body.start_now) await tx((c) => startRun(c, run.id, req.user!));
    await audit(req, 'run.create', 'run', run.id, { code: run.code, count: ids.length });
    res.status(201).json(run);
  }),
);

/** Smart auto-plan: distribute ready shipments of a branch across available drivers by zone clusters. */
dispatchRouter.post(
  '/auto-plan',
  requirePerm('dispatch.manage'),
  ah(async (req, res) => {
    const branchId = num(req.body, 'branch_id', { required: true, label: 'الفرع' })!;
    const maxPerDriver = num(req.body, 'max_per_driver', { def: 25, min: 1, max: 200 })!;
    const dryRun = !!req.body.dry_run;
    const ready = await q(
      `SELECT s.id, s.zone_id, s.weight_kg, s.recipient_lat lat, s.recipient_lng lng, s.priority, s.service_type
         FROM shipments s WHERE s.status IN ('at_hub','failed_attempt') AND s.run_id IS NULL
          AND s.current_branch_id=$1 AND (s.destination_branch_id IS NULL OR s.destination_branch_id=s.current_branch_id)
          AND s.attempts < s.max_attempts
        ORDER BY CASE s.service_type WHEN 'same_day' THEN 0 WHEN 'express' THEN 1 ELSE 2 END, s.created_at`,
      [branchId],
    );
    const drivers = (await driverBoard(branchId)).filter((d: any) => d.status === 'available' || d.status === 'on_route');
    if (!drivers.length) throw bad('لا يوجد مندوبون متاحون في هذا الفرع');
    if (!ready.length) throw bad('لا توجد شحنات جاهزة للتوزيع في هذا الفرع');
    // cluster by zone, then hand clusters to the least-loaded driver with capacity left
    const byZone = new Map<number, any[]>();
    for (const s of ready) byZone.set(s.zone_id, [...(byZone.get(s.zone_id) || []), s]);
    const clusters = [...byZone.values()].sort((a, b) => b.length - a.length);
    const plan = drivers.map((d: any) => ({ driver: d, ids: [] as number[], kg: 0 }));
    for (const cluster of clusters) {
      for (const s of cluster) {
        const candidates = plan
          .filter((p) => p.ids.length + d0(p.driver) < maxPerDriver && p.kg + s.weight_kg <= (p.driver.capacity_kg || 1000))
          .sort((a, b) => {
            // prefer a driver already serving this zone, then lowest load
            const az = a.ids.length && cluster.some((x) => a.ids.includes(x.id)) ? -1 : 0;
            const bz = b.ids.length && cluster.some((x) => b.ids.includes(x.id)) ? -1 : 0;
            return az - bz || a.ids.length + d0(a.driver) - (b.ids.length + d0(b.driver));
          });
        if (!candidates.length) continue;
        candidates[0].ids.push(s.id);
        candidates[0].kg += s.weight_kg;
      }
    }
    const proposals = plan.filter((p) => p.ids.length).map((p) => ({ driver_id: p.driver.id, driver_name: p.driver.name, count: p.ids.length, weight: p.kg, shipment_ids: p.ids }));
    if (dryRun) return res.json({ proposals, unassigned: ready.length - proposals.reduce((a, p) => a + p.count, 0) });
    const runs = [];
    for (const p of proposals) {
      runs.push(await tx((c) => createRun(c, req.user!, { type: 'delivery', driverId: p.driver_id, branchId, shipmentIds: p.shipment_ids })));
    }
    await audit(req, 'run.auto_plan', 'branch', branchId, { runs: runs.length });
    res.json({ runs, proposals });
  }),
);
const d0 = (d: any) => d.active_count + d.planned_count;

dispatchRouter.get(
  '/runs',
  requirePerm('dispatch.manage'),
  ah(async (req, res) => {
    const where: string[] = ['1=1'];
    const vals: unknown[] = [];
    if (req.query.status) {
      vals.push(String(req.query.status).split(','));
      where.push(`r.status = ANY($${vals.length})`);
    }
    if (req.query.type) {
      vals.push(req.query.type);
      where.push(`r.type = $${vals.length}`);
    }
    if (req.query.date) {
      vals.push(req.query.date);
      where.push(`r.planned_date = $${vals.length}`);
    }
    if (req.query.driver_id) {
      vals.push(Number(req.query.driver_id));
      where.push(`r.driver_id = $${vals.length}`);
    }
    const rows = await q(
      `SELECT r.*, u.name driver_name, v.plate, b.name branch_name, tb.name to_branch_name,
              count(s.id)::int total,
              count(s.id) FILTER (WHERE s.status='delivered')::int delivered,
              count(s.id) FILTER (WHERE s.status='failed_attempt')::int failed,
              count(s.id) FILTER (WHERE s.status IN ('out_for_delivery','pickup_assigned','in_transit'))::int pending,
              coalesce(sum(s.cod_amount),0) cod_total
         FROM runs r LEFT JOIN users u ON u.id=r.driver_id LEFT JOIN vehicles v ON v.id=r.vehicle_id
         LEFT JOIN branches b ON b.id=r.branch_id LEFT JOIN branches tb ON tb.id=r.to_branch_id
         LEFT JOIN shipments s ON s.run_id=r.id
        WHERE ${where.join(' AND ')}
        GROUP BY r.id, u.name, v.plate, b.name, tb.name
        ORDER BY r.created_at DESC LIMIT 300`,
      vals,
    );
    res.json(rows);
  }),
);

dispatchRouter.get(
  '/runs/:id',
  requirePerm('dispatch.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    res.json(await runDetail(id));
  }),
);

export async function runDetail(id: number) {
  const run = await one(
    `SELECT r.*, u.name driver_name, u.phone driver_phone, v.plate, v.type vehicle_type, b.name branch_name, b.lat branch_lat, b.lng branch_lng,
            tb.name to_branch_name, cu.name created_by_name, d.last_lat, d.last_lng, d.last_seen_at
       FROM runs r LEFT JOIN users u ON u.id=r.driver_id LEFT JOIN drivers d ON d.user_id=r.driver_id LEFT JOIN vehicles v ON v.id=r.vehicle_id
       LEFT JOIN branches b ON b.id=r.branch_id LEFT JOIN branches tb ON tb.id=r.to_branch_id LEFT JOIN users cu ON cu.id=r.created_by
      WHERE r.id=$1`,
    [id],
  );
  if (!run) throw notFound('الجولة غير موجودة');
  // shipments that were part of the run but have since been detached still show via events; list current members
  const shipments = await q(
    `SELECT ${SHIPMENT_LIST_COLUMNS}, s.sender_address, s.sender_lat, s.sender_lng, s.otp_code IS NOT NULL has_otp, s.delivery_instructions, s.recipient_phone2
       ${SHIPMENT_JOINS} WHERE s.run_id=$1 ORDER BY s.run_seq NULLS LAST, s.id`,
    [id],
  );
  const track = run.started_at
    ? await q(
        `SELECT lat, lng, speed, recorded_at FROM location_pings WHERE driver_id=$1 AND recorded_at >= $2 AND recorded_at <= COALESCE($3, now()) ORDER BY recorded_at LIMIT 3000`,
        [run.driver_id, run.started_at, run.completed_at],
      )
    : [];
  return { ...run, shipments, track };
}

export async function startRun(c: pg.PoolClient, id: number, actor: AuthUser) {
  const run = await one('SELECT * FROM runs WHERE id=$1 FOR UPDATE', [id], c);
  if (!run) throw notFound('الجولة غير موجودة');
  if (run.status !== 'planned') throw bad('الجولة ليست في حالة مخططة');
  const shipments = await q('SELECT id, status FROM shipments WHERE run_id=$1 ORDER BY run_seq', [id], c);
  if (!shipments.length) throw bad('لا توجد شحنات في الجولة');
  for (const s of shipments) {
    if (run.type === 'delivery' || run.type === 'return') {
      if (run.type === 'delivery' && ['at_hub', 'failed_attempt'].includes(s.status)) await transition(c, s.id, 'out_for_delivery', { actor, runId: id });
      if (run.type === 'return' && s.status === 'at_hub') await transition(c, s.id, 'returning', { actor, silent: true });
    } else if (run.type === 'transfer' && s.status === 'at_hub') {
      await transition(c, s.id, 'in_transit', { actor, runId: id, driverId: run.driver_id, note: 'شحن بين الفروع' });
    }
  }
  if (run.type === 'return') {
    // returning clears run binding in transition — keep them attached to this run
    await c.query('UPDATE shipments SET run_id=$1, driver_id=$2 WHERE id = ANY($3)', [id, run.driver_id, shipments.map((s) => s.id)]);
  }
  await c.query(`UPDATE runs SET status='in_progress', started_at=now() WHERE id=$1`, [id]);
  await c.query(`UPDATE drivers SET status='on_route' WHERE user_id=$1`, [run.driver_id]);
  publish('run', { id, status: 'in_progress' }, { staff: true, userIds: [run.driver_id] });
  return run;
}

dispatchRouter.post(
  '/runs/:id/start',
  requirePerm('dispatch.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    await tx((c) => startRun(c, id, req.user!));
    await audit(req, 'run.start', 'run', id);
    res.json(await runDetail(id));
  }),
);

export async function completeRun(c: pg.PoolClient, id: number, actor: AuthUser) {
  const run = await one('SELECT * FROM runs WHERE id=$1 FOR UPDATE', [id], c);
  if (!run) throw notFound('الجولة غير موجودة');
  if (run.status !== 'in_progress') throw bad('الجولة ليست قيد التنفيذ');
  const shipments = await q('SELECT id, status FROM shipments WHERE run_id=$1', [id], c);
  for (const s of shipments) {
    if (run.type === 'transfer' && s.status === 'in_transit') await transition(c, s.id, 'at_hub', { actor, branchId: run.to_branch_id });
    else if (run.type === 'delivery' && ['out_for_delivery', 'failed_attempt'].includes(s.status))
      await transition(c, s.id, 'at_hub', { actor, branchId: run.branch_id, note: 'عادت مع المندوب في نهاية الجولة' });
    else if (run.type === 'return' && s.status === 'returning') await transition(c, s.id, 'returned', { actor });
    else if (run.type === 'pickup' && s.status === 'pickup_assigned') await transition(c, s.id, 'created', { actor, note: 'لم يتم الاستلام خلال الجولة' });
    else if (run.type === 'pickup' && s.status === 'picked_up') await transition(c, s.id, 'at_hub', { actor, branchId: run.branch_id });
  }
  await c.query(`UPDATE runs SET status='completed', completed_at=now() WHERE id=$1`, [id]);
  await c.query(`UPDATE drivers SET status='available' WHERE user_id=$1 AND status='on_route'`, [run.driver_id]);
  publish('run', { id, status: 'completed' }, { staff: true, userIds: [run.driver_id] });
}

dispatchRouter.post(
  '/runs/:id/complete',
  requirePerm('dispatch.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    await tx((c) => completeRun(c, id, req.user!));
    await audit(req, 'run.complete', 'run', id);
    res.json(await runDetail(id));
  }),
);

dispatchRouter.post(
  '/runs/:id/cancel',
  requirePerm('dispatch.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    await tx(async (c) => {
      const run = await one('SELECT * FROM runs WHERE id=$1 FOR UPDATE', [id], c);
      if (!run) throw notFound();
      if (run.status !== 'planned') throw bad('يمكن إلغاء الجولات المخططة فقط');
      const ships = await q('SELECT id, status FROM shipments WHERE run_id=$1', [id], c);
      for (const s of ships) {
        if (s.status === 'pickup_assigned') await transition(c, s.id, 'created', { actor: req.user!, note: 'إلغاء جولة الاستلام' });
      }
      await c.query('UPDATE shipments SET run_id=NULL, run_seq=NULL, driver_id=NULL WHERE run_id=$1', [id]);
      await c.query(`UPDATE runs SET status='cancelled' WHERE id=$1`, [id]);
    });
    await audit(req, 'run.cancel', 'run', id);
    res.json({ ok: true });
  }),
);

dispatchRouter.post(
  '/runs/:id/remove',
  requirePerm('dispatch.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const sid = num(req.body, 'shipment_id', { required: true })!;
    await tx(async (c) => {
      const s = await one('SELECT * FROM shipments WHERE id=$1 AND run_id=$2 FOR UPDATE', [sid, id], c);
      if (!s) throw notFound('الشحنة ليست في هذه الجولة');
      if (s.status === 'pickup_assigned') await transition(c, sid, 'created', { actor: req.user!, note: 'أُزيلت من جولة الاستلام' });
      else if (s.status === 'out_for_delivery') await transition(c, sid, 'at_hub', { actor: req.user!, note: 'أُزيلت من الجولة' });
      else await c.query('UPDATE shipments SET run_id=NULL, run_seq=NULL, driver_id=NULL WHERE id=$1', [sid]);
      await maybeCompleteRun(c, id);
    });
    res.json(await runDetail(id));
  }),
);

dispatchRouter.post(
  '/runs/:id/reorder',
  requirePerm('dispatch.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const order: number[] = (req.body.order || []).map(Number);
    await tx(async (c) => {
      for (let i = 0; i < order.length; i++) await c.query('UPDATE shipments SET run_seq=$1 WHERE id=$2 AND run_id=$3', [i + 1, order[i], id]);
    });
    res.json(await runDetail(id));
  }),
);
