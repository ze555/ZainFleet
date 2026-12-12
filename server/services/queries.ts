import { q, one } from '../lib/db.js';
import { paging } from '../lib/http.js';
import { SHIPMENT_STATUSES } from '../../shared/domain.js';

export const SHIPMENT_LIST_COLUMNS = `
  s.id, s.tracking_no, s.reference, s.status, s.priority, s.service_type, s.payment_type,
  s.sender_name, s.recipient_name, s.recipient_phone, s.recipient_city, s.recipient_district, s.recipient_address,
  s.recipient_lat, s.recipient_lng, s.cod_amount, s.total_fee, s.cod_status, s.weight_kg, s.pieces, s.attempts,
  s.expected_delivery, s.created_at, s.updated_at, s.delivered_at, s.driver_id, s.run_id, s.run_seq, s.merchant_id, s.zone_id,
  s.current_branch_id, s.destination_branch_id, s.fragile, s.last_failure_reason,
  m.name AS merchant_name, d.name AS driver_name, z.name AS zone_name, cb.name AS current_branch_name, r.code AS run_code`;

export const SHIPMENT_JOINS = `
  FROM shipments s
  LEFT JOIN merchants m ON m.id = s.merchant_id
  LEFT JOIN users d ON d.id = s.driver_id
  LEFT JOIN zones z ON z.id = s.zone_id
  LEFT JOIN branches cb ON cb.id = s.current_branch_id
  LEFT JOIN runs r ON r.id = s.run_id`;

export interface ShipmentFilters {
  q?: string;
  status?: string;
  merchant_id?: string | number;
  zone_id?: string;
  branch_id?: string;
  driver_id?: string;
  service_type?: string;
  payment_type?: string;
  cod_status?: string;
  from?: string;
  to?: string;
  unassigned?: string;
  late?: string;
  sort?: string;
  page?: string;
  size?: string;
}

export function buildShipmentWhere(f: ShipmentFilters) {
  const where: string[] = ['1=1'];
  const vals: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    vals.push(v);
    where.push(sql.replace('?', `$${vals.length}`));
  };
  if (f.q) {
    vals.push(`%${f.q.trim()}%`);
    const i = vals.length;
    where.push(`(s.tracking_no ILIKE $${i} OR s.reference ILIKE $${i} OR s.recipient_name ILIKE $${i} OR s.recipient_phone ILIKE $${i} OR s.sender_name ILIKE $${i})`);
  }
  if (f.status) {
    const list = String(f.status).split(',').filter((x) => (SHIPMENT_STATUSES as readonly string[]).includes(x));
    if (list.length) add('s.status = ANY(?)', list);
  }
  if (f.merchant_id) add('s.merchant_id = ?', Number(f.merchant_id));
  if (f.zone_id) add('s.zone_id = ?', Number(f.zone_id));
  if (f.branch_id) {
    vals.push(Number(f.branch_id));
    const i = vals.length;
    where.push(`(s.current_branch_id = $${i} OR (s.current_branch_id IS NULL AND s.origin_branch_id = $${i}))`);
  }
  if (f.driver_id) add('s.driver_id = ?', Number(f.driver_id));
  if (f.service_type) add('s.service_type = ?', f.service_type);
  if (f.payment_type) add('s.payment_type = ?', f.payment_type);
  if (f.cod_status) add('s.cod_status = ?', f.cod_status);
  if (f.from) add('s.created_at >= ?::date', f.from);
  if (f.to) add(`s.created_at < (?::date + interval '1 day')`, f.to);
  if (f.unassigned === '1') where.push('s.driver_id IS NULL');
  if (f.late === '1') where.push(`s.expected_delivery < CURRENT_DATE AND s.status NOT IN ('delivered','returned','cancelled')`);
  return { where: where.join(' AND '), vals };
}

const SORTS: Record<string, string> = {
  newest: 's.created_at DESC',
  oldest: 's.created_at ASC',
  updated: 's.updated_at DESC',
  expected: 's.expected_delivery ASC NULLS LAST',
  cod: 's.cod_amount DESC',
  run: 's.run_seq ASC NULLS LAST, s.id',
};

export async function listShipments(f: ShipmentFilters, opts: { export?: boolean } = {}) {
  const { where, vals } = buildShipmentWhere(f);
  const order = SORTS[f.sort || 'newest'] || SORTS.newest;
  const { page, size, offset } = paging(f, 25);
  const limit = opts.export ? 20000 : size;
  const rows = await q(`SELECT ${SHIPMENT_LIST_COLUMNS} ${SHIPMENT_JOINS} WHERE ${where} ORDER BY ${order} LIMIT ${limit} OFFSET ${opts.export ? 0 : offset}`, vals);
  const totals = await one<{ total: number; cod: number; fees: number }>(
    `SELECT count(*)::int total, coalesce(sum(s.cod_amount),0) cod, coalesce(sum(s.total_fee),0) fees FROM shipments s WHERE ${where}`,
    vals,
  );
  return { rows, total: totals?.total || 0, sums: { cod: totals?.cod || 0, fees: totals?.fees || 0 }, page, size };
}

export async function shipmentDetail(id: number) {
  const s = await one(
    `SELECT s.*, m.name merchant_name, m.code merchant_code, m.phone merchant_phone, d.name driver_name, d.phone driver_phone,
            z.name zone_name, ob.name origin_branch_name, cb.name current_branch_name, db.name destination_branch_name,
            v.plate vehicle_plate, v.type vehicle_type, r.code run_code, r.status run_status, cu.name created_by_name,
            dr.last_lat driver_lat, dr.last_lng driver_lng, dr.last_seen_at driver_seen_at, dr.last_speed driver_speed
       FROM shipments s
       LEFT JOIN merchants m ON m.id=s.merchant_id
       LEFT JOIN users d ON d.id=s.driver_id
       LEFT JOIN drivers dr ON dr.user_id=s.driver_id
       LEFT JOIN vehicles v ON v.id=COALESCE(s.vehicle_id, dr.vehicle_id)
       LEFT JOIN zones z ON z.id=s.zone_id
       LEFT JOIN branches ob ON ob.id=s.origin_branch_id
       LEFT JOIN branches cb ON cb.id=s.current_branch_id
       LEFT JOIN branches db ON db.id=s.destination_branch_id
       LEFT JOIN runs r ON r.id=s.run_id
       LEFT JOIN users cu ON cu.id=s.created_by
      WHERE s.id=$1`,
    [id],
  );
  if (!s) return null;
  const events = await q(
    `SELECT e.*, b.name branch_name FROM shipment_events e LEFT JOIN branches b ON b.id=e.branch_id
      WHERE e.shipment_id=$1 ORDER BY e.created_at ASC, e.id ASC`,
    [id],
  );
  return { ...s, events };
}
