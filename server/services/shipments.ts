import crypto from 'node:crypto';
import type pg from 'pg';
import { one, q, nextCounter, pool, tx, type Queryable } from '../lib/db.js';
import { bad, notFound, HttpError } from '../lib/http.js';
import { publish } from '../lib/events.js';
import type { AuthUser } from '../lib/auth.js';
import { companySettings } from './settings.js';
import { notify, sendMessage } from './notify.js';
import {
  STATUS_META,
  SHIPMENT_STATUSES,
  canTransition,
  computePrice,
  FAILURE_REASONS,
  type ServiceType,
  type ShipmentStatus,
} from '../../shared/domain.js';

export const newOtp = () => String(crypto.randomInt(1000, 10000));

export async function generateTrackingNo(client: Queryable = pool, prefix?: string) {
  const tp = prefix ?? (await companySettings()).tracking_prefix;
  const n = await nextCounter('tracking', client);
  const yy = String(new Date().getFullYear()).slice(-2);
  const body = `${yy}${String(n).padStart(7, '0')}`;
  // Luhn-style check digit keeps typos from matching another shipment
  const digits = body.split('').map(Number);
  const sum = digits.reverse().reduce((acc, d, i) => acc + (i % 2 === 0 ? ((d * 2) % 10) + Math.floor((d * 2) / 10) : d), 0);
  const check = (10 - (sum % 10)) % 10;
  return `${tp}${body}${check}`;
}

export async function codeFor(prefix: string, counter: string, client: Queryable = pool, pad = 5) {
  const n = await nextCounter(counter, client);
  return `${prefix}-${String(n).padStart(pad, '0')}`;
}

export async function quote(params: { zoneId: number; merchantId?: number | null; weightKg: number; service: ServiceType; codAmount: number }, client: Queryable = pool) {
  const zone = await one('SELECT * FROM zones WHERE id=$1 AND active', [params.zoneId], client);
  if (!zone) throw bad('منطقة التوصيل غير متاحة');
  let discountPct = 0;
  if (params.merchantId) {
    const m = await one<{ discount_pct: number }>('SELECT discount_pct FROM merchants WHERE id=$1', [params.merchantId], client);
    discountPct = m?.discount_pct || 0;
  }
  const s = await companySettings();
  const price = computePrice({
    basePrice: zone.base_price,
    perKg: zone.per_kg,
    includedKg: zone.included_kg,
    expressExtra: zone.express_extra,
    sameDayExtra: zone.same_day_extra,
    codFeePct: zone.cod_fee_pct,
    codFeeMin: zone.cod_fee_min,
    weightKg: params.weightKg,
    service: params.service,
    codAmount: params.codAmount,
    discountPct,
    vatPct: s.vat_pct,
  });
  const slaDays = params.service === 'same_day' ? 0 : params.service === 'express' ? 1 : zone.sla_days;
  return { ...price, zone, slaDays, currency: s.currency };
}

export function addBusinessDays(from: Date, days: number) {
  const d = new Date(from);
  let added = 0;
  while (added < days) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 5) added++; // Friday off
  }
  return d.toISOString().slice(0, 10);
}

export interface ShipmentInput {
  reference?: string | null;
  merchant_id?: number | null;
  sender_name: string;
  sender_phone: string;
  sender_city?: string | null;
  sender_address?: string | null;
  sender_lat?: number | null;
  sender_lng?: number | null;
  recipient_name: string;
  recipient_phone: string;
  recipient_phone2?: string | null;
  zone_id: number;
  recipient_district?: string | null;
  recipient_address: string;
  recipient_lat?: number | null;
  recipient_lng?: number | null;
  delivery_instructions?: string | null;
  origin_branch_id?: number | null;
  service_type: ServiceType;
  payment_type: 'prepaid' | 'cod' | 'receiver_pays';
  cod_amount: number;
  declared_value: number;
  weight_kg: number;
  pieces: number;
  dimensions?: string | null;
  content_desc?: string | null;
  fragile: boolean;
  notes?: string | null;
  priority?: 'normal' | 'high' | 'urgent';
  scheduled_date?: string | null;
  initial_status?: 'created' | 'at_hub';
}

export async function createShipment(input: ShipmentInput, actor: AuthUser | null, client?: pg.PoolClient) {
  const run = async (c: pg.PoolClient) => {
    const zone = await one('SELECT * FROM zones WHERE id=$1', [input.zone_id], c);
    if (!zone) throw bad('منطقة التوصيل غير موجودة');
    const codAmount = input.payment_type === 'cod' ? input.cod_amount : 0;
    const price = await quote({ zoneId: zone.id, merchantId: input.merchant_id, weightKg: input.weight_kg, service: input.service_type, codAmount }, c);
    const tracking = await generateTrackingNo(c);
    const s = await companySettings();
    const origin = input.origin_branch_id ?? actor?.branch_id ?? null;
    // jitter missing coordinates around the zone centre so maps stay useful
    const rLat = input.recipient_lat ?? (zone.lat != null ? zone.lat + (Math.random() - 0.5) * 0.06 : null);
    const rLng = input.recipient_lng ?? (zone.lng != null ? zone.lng + (Math.random() - 0.5) * 0.06 : null);
    const initial = input.initial_status === 'at_hub' ? 'at_hub' : 'created';
    const row = await one(
      `INSERT INTO shipments(
        tracking_no, reference, merchant_id, sender_name, sender_phone, sender_city, sender_address, sender_lat, sender_lng,
        recipient_name, recipient_phone, recipient_phone2, zone_id, recipient_city, recipient_district, recipient_address,
        recipient_lat, recipient_lng, delivery_instructions, origin_branch_id, current_branch_id, destination_branch_id,
        service_type, payment_type, cod_amount, shipping_fee, cod_fee, vat_amount, total_fee, declared_value, weight_kg,
        pieces, dimensions, content_desc, fragile, notes, status, priority, max_attempts, otp_code, expected_delivery,
        scheduled_date, cod_status, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,
              $31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44)
      RETURNING *`,
      [
        tracking, input.reference ?? null, input.merchant_id ?? null, input.sender_name, input.sender_phone, input.sender_city ?? null,
        input.sender_address ?? null, input.sender_lat ?? null, input.sender_lng ?? null, input.recipient_name, input.recipient_phone,
        input.recipient_phone2 ?? null, zone.id, zone.name, input.recipient_district ?? null, input.recipient_address, rLat, rLng,
        input.delivery_instructions ?? null, origin, initial === 'at_hub' ? origin : null, zone.branch_id, input.service_type,
        input.payment_type, codAmount, price.shipping, price.codFee, price.vat, price.total, input.declared_value || 0,
        input.weight_kg, input.pieces, input.dimensions ?? null, input.content_desc ?? null, input.fragile, input.notes ?? null,
        initial, input.priority || 'normal', s.max_attempts, newOtp(), addBusinessDays(new Date(), price.slaDays),
        input.scheduled_date ?? null, codAmount > 0 ? 'pending' : 'none', actor?.id ?? null,
      ],
      c,
    );
    await addEvent(c, row.id, 'created', {
      title: STATUS_META.created.publicLabel,
      description: input.merchant_id ? 'تم إنشاء الشحنة بواسطة المتجر' : undefined,
      actor,
      branchId: origin,
    });
    if (initial === 'at_hub') {
      await addEvent(c, row.id, 'at_hub', { title: STATUS_META.at_hub.publicLabel, actor, branchId: origin });
    }
    await sendMessage(row, 'created', {}, c);
    return row;
  };
  const row = client ? await run(client) : await tx(run);
  publish('shipment', { id: row.id, tracking_no: row.tracking_no, status: row.status }, { staff: true, merchantId: row.merchant_id });
  return row;
}

export async function addEvent(
  c: Queryable,
  shipmentId: number,
  status: string,
  e: { title: string; description?: string | null; actor?: AuthUser | null; actorName?: string; branchId?: number | null; lat?: number | null; lng?: number | null; isPublic?: boolean },
) {
  await c.query(
    `INSERT INTO shipment_events(shipment_id, status, title, description, branch_id, user_id, actor_name, lat, lng, is_public)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [shipmentId, status, e.title, e.description ?? null, e.branchId ?? null, e.actor?.id ?? null, e.actorName ?? e.actor?.name ?? null, e.lat ?? null, e.lng ?? null, e.isPublic ?? true],
  );
}

export interface TransitionOptions {
  actor: AuthUser | null;
  actorName?: string;
  note?: string | null;
  force?: boolean;
  branchId?: number | null;
  lat?: number | null;
  lng?: number | null;
  failureReason?: string | null;
  receivedBy?: string | null;
  podMethod?: string | null;
  podSignature?: string | null;
  podPhoto?: string | null;
  otp?: string | null;
  driverId?: number | null;
  runId?: number | null;
  silent?: boolean;
}

/** The single place where shipment status changes happen. Enforces the state machine and side-effects. */
export async function transition(c: pg.PoolClient, shipmentId: number, to: ShipmentStatus, o: TransitionOptions) {
  if (!SHIPMENT_STATUSES.includes(to)) throw bad('حالة غير معروفة');
  const s = await one('SELECT * FROM shipments WHERE id=$1 FOR UPDATE', [shipmentId], c);
  if (!s) throw notFound('الشحنة غير موجودة');
  const from = s.status as ShipmentStatus;
  if (from === to && to !== 'at_hub') throw bad(`الشحنة ${s.tracking_no} بالفعل في حالة "${STATUS_META[to].label}"`);
  if (!canTransition(from, to) && from !== to && !o.force) {
    throw new HttpError(409, `لا يمكن تحويل الشحنة ${s.tracking_no} من "${STATUS_META[from].label}" إلى "${STATUS_META[to].label}"`);
  }
  const settings = await companySettings();
  const sets: string[] = ['status=$2', 'updated_at=now()'];
  const vals: unknown[] = [shipmentId, to];
  const set = (col: string, v: unknown) => {
    vals.push(v);
    sets.push(`${col}=$${vals.length}`);
  };
  let description = o.note || null;
  let driverName: string | null = null;
  const driverId = o.driverId !== undefined ? o.driverId : s.driver_id;
  if (driverId) {
    const d = await one<{ name: string }>('SELECT name FROM users WHERE id=$1', [driverId], c);
    driverName = d?.name ?? null;
  }

  switch (to) {
    case 'pickup_assigned':
      if (!driverId) throw bad('يجب تحديد المندوب للاستلام');
      set('driver_id', driverId);
      if (o.runId !== undefined) set('run_id', o.runId);
      description = description || `تم تعيين المندوب ${driverName} لاستلام الشحنة`;
      break;
    case 'picked_up':
      set('picked_up_at', new Date());
      break;
    case 'created':
      set('driver_id', null);
      set('run_id', null);
      break;
    case 'at_hub': {
      const branch = o.branchId ?? o.actor?.branch_id ?? s.current_branch_id ?? s.destination_branch_id ?? s.origin_branch_id;
      set('current_branch_id', branch);
      set('driver_id', null);
      set('run_id', null);
      if (branch) {
        const b = await one<{ name: string }>('SELECT name FROM branches WHERE id=$1', [branch], c);
        description = description || (b ? `وصلت الشحنة إلى ${b.name}` : null);
      }
      o.branchId = branch;
      break;
    }
    case 'in_transit':
      if (o.runId !== undefined) set('run_id', o.runId);
      if (o.driverId !== undefined) set('driver_id', o.driverId);
      break;
    case 'out_for_delivery':
      if (!driverId) throw bad('يجب تعيين مندوب قبل خروج الشحنة للتوصيل');
      set('driver_id', driverId);
      if (o.runId !== undefined) set('run_id', o.runId);
      set('out_for_delivery_at', new Date());
      if (!s.otp_code) set('otp_code', newOtp());
      description = description || `الشحنة مع المندوب ${driverName}`;
      break;
    case 'delivered': {
      if (o.podMethod === 'otp') {
        if (!o.otp || String(o.otp).trim() !== String(s.otp_code)) throw bad('رمز الاستلام غير صحيح');
      } else if (settings.require_otp && !o.force && o.podMethod !== 'recipient') {
        throw bad('سياسة الشركة تتطلب رمز الاستلام (OTP) لإتمام التسليم');
      }
      set('delivered_at', new Date());
      set('received_by', o.receivedBy || s.recipient_name);
      set('pod_method', o.podMethod || 'manual');
      if (o.podSignature) set('pod_signature', o.podSignature);
      if (o.podPhoto) set('pod_photo', o.podPhoto);
      if (o.lat != null) set('delivered_lat', o.lat);
      if (o.lng != null) set('delivered_lng', o.lng);
      if (s.cod_amount > 0 && s.cod_status === 'pending') {
        set('cod_status', 'collected');
        set('cod_collected_at', new Date());
      }
      description = description || `استلمها: ${o.receivedBy || s.recipient_name}`;
      break;
    }
    case 'failed_attempt': {
      const reason = FAILURE_REASONS.find((r) => r.code === o.failureReason)?.label || o.failureReason || 'غير محدد';
      set('attempts', s.attempts + 1);
      set('last_failure_reason', reason);
      description = [reason, o.note].filter(Boolean).join(' — ');
      o.note = null;
      break;
    }
    case 'returning':
      set('driver_id', null);
      set('run_id', null);
      break;
    case 'returned':
    case 'cancelled':
      if (s.cod_status === 'pending') set('cod_status', 'none');
      set('driver_id', null);
      set('run_id', null);
      break;
  }

  const updated = await one(`UPDATE shipments SET ${sets.join(', ')} WHERE id=$1 RETURNING *`, vals, c);
  await addEvent(c, shipmentId, to, {
    title: STATUS_META[to].publicLabel,
    description: o.force && !canTransition(from, to) ? `${description || ''} (تعديل إداري)`.trim() : description,
    actor: o.actor,
    actorName: o.actorName,
    branchId: o.branchId ?? null,
    lat: o.lat ?? null,
    lng: o.lng ?? null,
  });

  // --- side effects ---
  if (!o.silent) {
    if (to === 'out_for_delivery') await sendMessage(updated, 'out_for_delivery', { driver: driverName?.split(' ')[0] }, c);
    if (to === 'delivered') await sendMessage(updated, 'delivered', {}, c);
    if (to === 'failed_attempt') await sendMessage(updated, 'failed_attempt', { reason: updated.last_failure_reason }, c);
    if (to === 'returned') await sendMessage(updated, 'returned', {}, c);
  }
  if (updated.merchant_id && ['delivered', 'failed_attempt', 'returned'].includes(to)) {
    const merchantUsers = await q<{ id: number }>('SELECT id FROM users WHERE merchant_id=$1 AND active', [updated.merchant_id], c);
    await notify(
      { userIds: merchantUsers.map((u) => u.id) },
      {
        title: `${STATUS_META[to].label}: ${updated.tracking_no}`,
        body: `${updated.recipient_name} — ${updated.recipient_city || ''}`,
        link: `/portal/shipments/${updated.id}`,
        level: to === 'delivered' ? 'success' : 'warning',
      },
      c,
    );
  }
  if (to === 'failed_attempt' && updated.attempts >= updated.max_attempts) {
    await notify(
      { roles: ['manager', 'dispatcher'] },
      {
        title: `استنفدت محاولات التسليم: ${updated.tracking_no}`,
        body: settings.auto_return_after_max_attempts ? 'ستُحوَّل الشحنة للإرجاع عند وصولها للفرع' : 'يرجى اتخاذ قرار بشأن الشحنة',
        link: `/app/shipments/${updated.id}`,
        level: 'danger',
      },
      c,
    );
  }
  publish('shipment', { id: updated.id, tracking_no: updated.tracking_no, status: to, driver_id: updated.driver_id }, { staff: true, merchantId: updated.merchant_id, userIds: updated.driver_id ? [updated.driver_id] : [] });
  return updated;
}

/** Close a run automatically once nothing is left in motion. */
export async function maybeCompleteRun(c: pg.PoolClient, runId: number | null) {
  if (!runId) return;
  const run = await one('SELECT * FROM runs WHERE id=$1', [runId], c);
  if (!run || run.status !== 'in_progress') return;
  const open = await one<{ n: number }>(
    `SELECT count(*)::int n FROM shipments WHERE run_id=$1 AND status IN ('pickup_assigned','out_for_delivery','in_transit','picked_up')`,
    [runId],
    c,
  );
  if (open && open.n === 0) {
    await c.query(`UPDATE runs SET status='completed', completed_at=now() WHERE id=$1`, [runId]);
    if (run.driver_id) await c.query(`UPDATE drivers SET status='available' WHERE user_id=$1 AND status='on_route'`, [run.driver_id]);
    publish('run', { id: runId, status: 'completed' });
  }
}
