import { Router } from 'express';
import { one, q } from '../lib/db.js';
import { ah, sendCsv } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { STATUS_META, type ShipmentStatus } from '../../shared/domain.js';

export const reportsRouter = Router();

function range(query: any) {
  const to = /^\d{4}-\d{2}-\d{2}$/.test(String(query.to || '')) ? String(query.to) : new Date().toISOString().slice(0, 10);
  const fromDefault = new Date(Date.now() - 29 * 86400_000).toISOString().slice(0, 10);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(String(query.from || '')) ? String(query.from) : fromDefault;
  return { from, to };
}
const RANGE = `s.created_at >= $1::date AND s.created_at < $2::date + interval '1 day'`;

/** Live operational dashboard: today's numbers + pipeline + alerts. */
reportsRouter.get(
  '/dashboard',
  requirePerm('dashboard.view'),
  ah(async (req, res) => {
    const branchId = req.user!.role === 'warehouse' ? req.user!.branch_id : null;
    const bc = branchId ? `AND (current_branch_id=${Number(branchId)} OR origin_branch_id=${Number(branchId)})` : '';
    const [today, pipeline, trend, drivers, alerts, activity, cities] = await Promise.all([
      one(
        `SELECT
           count(*) FILTER (WHERE created_at::date = CURRENT_DATE)::int created_today,
           count(*) FILTER (WHERE delivered_at::date = CURRENT_DATE)::int delivered_today,
           count(*) FILTER (WHERE status='out_for_delivery')::int out_for_delivery,
           count(*) FILTER (WHERE status='failed_attempt')::int failed_open,
           count(*) FILTER (WHERE status NOT IN ('delivered','returned','cancelled'))::int open_total,
           count(*) FILTER (WHERE expected_delivery < CURRENT_DATE AND status NOT IN ('delivered','returned','cancelled'))::int late,
           coalesce(sum(cod_amount) FILTER (WHERE cod_status='collected'),0) cod_with_drivers,
           coalesce(sum(total_fee) FILTER (WHERE delivered_at::date = CURRENT_DATE),0) revenue_today,
           coalesce(sum(total_fee) FILTER (WHERE delivered_at >= date_trunc('month', now())),0) revenue_month,
           count(*) FILTER (WHERE delivered_at >= now() - interval '30 days')::int delivered_30,
           count(*) FILTER (WHERE status IN ('delivered','returned') AND updated_at >= now() - interval '30 days')::int closed_30,
           count(*) FILTER (WHERE status='delivered' AND delivered_at >= now() - interval '30 days' AND delivered_at::date <= expected_delivery)::int ontime_30,
           round(avg(rating) FILTER (WHERE rating IS NOT NULL)::numeric, 2) avg_rating
         FROM shipments WHERE true ${bc}`,
      ),
      q(`SELECT status, count(*)::int n FROM shipments WHERE status NOT IN ('delivered','returned','cancelled') ${bc} GROUP BY status`),
      q(
        `SELECT to_char(d::date,'YYYY-MM-DD') AS day,
           (SELECT count(*)::int FROM shipments WHERE created_at::date=d::date ${bc}) created,
           (SELECT count(*)::int FROM shipments WHERE delivered_at::date=d::date ${bc}) delivered,
           (SELECT count(*)::int FROM shipment_events e WHERE e.status='failed_attempt' AND e.created_at::date=d::date) failed
         FROM generate_series(CURRENT_DATE - 13, CURRENT_DATE, interval '1 day') d ORDER BY d`,
      ),
      one(
        `SELECT count(*) FILTER (WHERE d.status='available')::int available, count(*) FILTER (WHERE d.status='on_route')::int on_route,
                count(*) FILTER (WHERE d.status='on_break')::int on_break, count(*) FILTER (WHERE d.status='offline')::int offline,
                count(*) FILTER (WHERE d.last_seen_at > now() - interval '5 minutes')::int live
           FROM drivers d JOIN users u ON u.id=d.user_id WHERE u.active`,
      ),
      q(
        `SELECT id, tracking_no, recipient_name, recipient_city, status, expected_delivery, attempts, max_attempts, priority,
                CASE WHEN attempts >= max_attempts AND status NOT IN ('returning','returned') THEN 'max_attempts'
                     WHEN expected_delivery < CURRENT_DATE THEN 'late' ELSE 'urgent' END reason
           FROM shipments
          WHERE status NOT IN ('delivered','returned','cancelled') ${bc}
            AND (expected_delivery < CURRENT_DATE OR (attempts >= max_attempts AND status NOT IN ('returning','returned')) OR priority='urgent')
          ORDER BY expected_delivery NULLS LAST LIMIT 8`,
      ),
      q(
        `SELECT e.id, e.status, e.title, e.description, e.actor_name, e.created_at, s.id shipment_id, s.tracking_no
           FROM shipment_events e JOIN shipments s ON s.id=e.shipment_id ORDER BY e.id DESC LIMIT 12`,
      ),
      q(
        `SELECT coalesce(recipient_city,'—') city, count(*)::int n FROM shipments WHERE status NOT IN ('delivered','returned','cancelled') ${bc}
          GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
      ),
    ]);
    const handovers = await one(`SELECT count(*)::int n FROM cash_handovers WHERE status='pending'`);
    const tickets = await one(`SELECT count(*)::int n FROM tickets WHERE status IN ('open','in_progress')`);
    const pickups = await one(`SELECT count(*)::int n FROM pickup_requests WHERE status='pending'`);
    res.json({ today, pipeline, trend, drivers, alerts, activity, cities, pending: { handovers: handovers?.n, tickets: tickets?.n, pickups: pickups?.n } });
  }),
);

reportsRouter.get(
  '/overview',
  requirePerm('reports.view'),
  ah(async (req, res) => {
    const { from, to } = range(req.query);
    const p = [from, to];
    const [kpi, daily, statuses, services, zones, failures, hours, payment] = await Promise.all([
      one(
        `SELECT count(*)::int total,
           count(*) FILTER (WHERE status='delivered')::int delivered,
           count(*) FILTER (WHERE status IN ('returned','returning'))::int returned,
           count(*) FILTER (WHERE status='cancelled')::int cancelled,
           count(*) FILTER (WHERE status NOT IN ('delivered','returned','returning','cancelled'))::int open,
           count(*) FILTER (WHERE status='delivered' AND delivered_at::date <= expected_delivery)::int on_time,
           count(*) FILTER (WHERE status='delivered' AND attempts = 0)::int first_attempt,
           coalesce(sum(total_fee) FILTER (WHERE status='delivered'),0) revenue,
           coalesce(sum(cod_amount) FILTER (WHERE status='delivered'),0) cod_collected,
           coalesce(sum(weight_kg),0) weight,
           round(avg(extract(epoch FROM (delivered_at - created_at))/3600) FILTER (WHERE status='delivered')::numeric, 1) avg_hours,
           round(avg(rating)::numeric, 2) avg_rating, count(rating)::int ratings
         FROM shipments s WHERE ${RANGE}`,
        p,
      ),
      q(
        `SELECT to_char(d::date,'YYYY-MM-DD') AS day,
           (SELECT count(*)::int FROM shipments s WHERE s.created_at::date=d::date) created,
           (SELECT count(*)::int FROM shipments s WHERE s.delivered_at::date=d::date) delivered,
           (SELECT coalesce(sum(total_fee),0) FROM shipments s WHERE s.delivered_at::date=d::date) revenue
         FROM generate_series($1::date, $2::date, interval '1 day') d ORDER BY d`,
        p,
      ),
      q(`SELECT status, count(*)::int n FROM shipments s WHERE ${RANGE} GROUP BY status ORDER BY n DESC`, p),
      q(`SELECT service_type k, count(*)::int n, coalesce(sum(total_fee),0) revenue FROM shipments s WHERE ${RANGE} GROUP BY 1 ORDER BY 2 DESC`, p),
      q(
        `SELECT coalesce(z.name,'—') zone, count(s.id)::int total, count(s.id) FILTER (WHERE s.status='delivered')::int delivered,
                count(s.id) FILTER (WHERE s.status IN ('returned','returning'))::int returned, coalesce(sum(s.total_fee) FILTER (WHERE s.status='delivered'),0) revenue,
                round(avg(extract(epoch FROM (s.delivered_at - s.created_at))/3600) FILTER (WHERE s.status='delivered')::numeric,1) avg_hours
           FROM shipments s LEFT JOIN zones z ON z.id=s.zone_id WHERE ${RANGE} GROUP BY z.name ORDER BY total DESC`,
        p,
      ),
      q(
        `SELECT coalesce(split_part(e.description,' — ',1),'غير محدد') reason, count(*)::int n FROM shipment_events e
          WHERE e.status='failed_attempt' AND e.created_at >= $1::date AND e.created_at < $2::date + interval '1 day' GROUP BY 1 ORDER BY 2 DESC`,
        p,
      ),
      q(
        `SELECT extract(hour FROM delivered_at)::int h, count(*)::int n FROM shipments s WHERE status='delivered' AND ${RANGE} GROUP BY 1 ORDER BY 1`,
        p,
      ),
      q(`SELECT payment_type k, count(*)::int n FROM shipments s WHERE ${RANGE} GROUP BY 1`, p),
    ]);
    res.json({ from, to, kpi, daily, statuses, services, zones, failures, hours, payment });
  }),
);

reportsRouter.get(
  '/drivers',
  requirePerm('reports.view'),
  ah(async (req, res) => {
    const { from, to } = range(req.query);
    const rows = await q(
      `SELECT u.id, u.name, b.name branch_name, v.plate,
         count(s.id) FILTER (WHERE s.status='delivered' AND s.delivered_at >= $1::date AND s.delivered_at < $2::date + interval '1 day')::int delivered,
         (SELECT count(*)::int FROM shipment_events e WHERE e.user_id=u.id AND e.status='failed_attempt' AND e.created_at >= $1::date AND e.created_at < $2::date + interval '1 day') failed,
         (SELECT count(*)::int FROM shipment_events e WHERE e.user_id=u.id AND e.status='picked_up' AND e.created_at >= $1::date AND e.created_at < $2::date + interval '1 day') picked,
         coalesce(sum(s.cod_amount) FILTER (WHERE s.status='delivered' AND s.delivered_at >= $1::date AND s.delivered_at < $2::date + interval '1 day'),0) cod,
         round(avg(extract(epoch FROM (s.delivered_at - s.out_for_delivery_at))/60) FILTER (WHERE s.status='delivered' AND s.delivered_at >= $1::date AND s.delivered_at < $2::date + interval '1 day')::numeric,0) avg_minutes,
         round(avg(s.rating) FILTER (WHERE s.delivered_at >= $1::date AND s.delivered_at < $2::date + interval '1 day')::numeric,2) rating,
         (SELECT coalesce(sum(r.distance_km),0) FROM runs r WHERE r.driver_id=u.id AND r.planned_date BETWEEN $1::date AND $2::date) distance_km,
         d.commission_per_delivery
       FROM users u JOIN drivers d ON d.user_id=u.id LEFT JOIN branches b ON b.id=d.branch_id LEFT JOIN vehicles v ON v.id=d.vehicle_id
       LEFT JOIN shipments s ON s.driver_id=u.id
      WHERE u.role='driver' GROUP BY u.id, b.name, v.plate, d.commission_per_delivery ORDER BY delivered DESC`,
      [from, to],
    );
    const out = rows.map((r: any) => ({
      ...r,
      success_rate: r.delivered + r.failed ? Math.round((r.delivered / (r.delivered + r.failed)) * 1000) / 10 : null,
      commission: Math.round(r.delivered * Number(r.commission_per_delivery || 0) * 100) / 100,
    }));
    if (req.query.format === 'csv')
      return sendCsv(res, `drivers-${from}-${to}.csv`, ['المندوب', 'الفرع', 'المركبة', 'تم التسليم', 'محاولات فاشلة', 'استلام', 'نسبة النجاح %', 'التحصيل', 'متوسط زمن التسليم (د)', 'التقييم', 'المسافة كم', 'العمولة'],
        out.map((r: any) => [r.name, r.branch_name, r.plate, r.delivered, r.failed, r.picked, r.success_rate, r.cod, r.avg_minutes, r.rating, r.distance_km, r.commission]));
    res.json({ from, to, rows: out });
  }),
);

reportsRouter.get(
  '/merchants',
  requirePerm('reports.view'),
  ah(async (req, res) => {
    const { from, to } = range(req.query);
    const rows = await q(
      `SELECT m.id, m.code, m.name, count(s.id)::int total,
         count(s.id) FILTER (WHERE s.status='delivered')::int delivered,
         count(s.id) FILTER (WHERE s.status IN ('returned','returning'))::int returned,
         coalesce(sum(s.total_fee) FILTER (WHERE s.status IN ('delivered','returned')),0) revenue,
         coalesce(sum(s.cod_amount) FILTER (WHERE s.status='delivered'),0) cod
       FROM merchants m LEFT JOIN shipments s ON s.merchant_id=m.id AND ${RANGE}
      GROUP BY m.id ORDER BY total DESC`,
      [from, to],
    );
    const out = rows.map((r: any) => ({ ...r, success_rate: r.total ? Math.round((r.delivered / r.total) * 1000) / 10 : null }));
    if (req.query.format === 'csv')
      return sendCsv(res, `merchants-${from}-${to}.csv`, ['الرمز', 'العميل', 'الشحنات', 'تم التسليم', 'مرتجع', 'نسبة التسليم %', 'الإيراد', 'التحصيل'],
        out.map((r: any) => [r.code, r.name, r.total, r.delivered, r.returned, r.success_rate, r.revenue, r.cod]));
    res.json({ from, to, rows: out });
  }),
);

reportsRouter.get(
  '/branches',
  requirePerm('reports.view'),
  ah(async (req, res) => {
    const { from, to } = range(req.query);
    const rows = await q(
      `SELECT b.id, b.code, b.name, b.type,
         count(s.id) FILTER (WHERE s.origin_branch_id=b.id)::int originated,
         count(s.id) FILTER (WHERE s.destination_branch_id=b.id AND s.status='delivered')::int delivered,
         (SELECT count(*)::int FROM shipments x WHERE x.current_branch_id=b.id AND x.status='at_hub') in_stock,
         coalesce(sum(s.total_fee) FILTER (WHERE s.destination_branch_id=b.id AND s.status='delivered'),0) revenue
       FROM branches b LEFT JOIN shipments s ON (s.origin_branch_id=b.id OR s.destination_branch_id=b.id) AND ${RANGE}
      GROUP BY b.id ORDER BY originated DESC`,
      [from, to],
    );
    res.json({ from, to, rows });
  }),
);

reportsRouter.get(
  '/statuses.csv',
  requirePerm('reports.view'),
  ah(async (req, res) => {
    const { from, to } = range(req.query);
    const rows = await q(`SELECT status, count(*)::int n FROM shipments s WHERE ${RANGE} GROUP BY status ORDER BY n DESC`, [from, to]);
    sendCsv(res, `statuses-${from}-${to}.csv`, ['الحالة', 'العدد'], rows.map((r: any) => [STATUS_META[r.status as ShipmentStatus]?.label || r.status, r.n]));
  }),
);
