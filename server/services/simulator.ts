/**
 * Demo-mode simulator — brings the platform to life for presentations:
 *  • moves drivers that are on an active run (unless the real driver app is sharing GPS)
 *  • performs deliveries / failed attempts when a driver reaches a stop
 *  • keeps a steady flow: starts planned runs, auto-plans ready shipments, creates new orders
 * Disable in production with DEMO_MODE=false.
 */
import { one, q, tx } from '../lib/db.js';
import { haversineKm, FAILURE_REASONS } from '../../shared/domain.js';
import { recordLocation } from '../routes/driver.js';
import { transition, maybeCompleteRun, createShipment } from './shipments.js';
import { completeRun, startRun, createRun } from '../routes/dispatch.js';
import type { AuthUser } from '../lib/auth.js';

const TICK_MS = 4000;
const STEP_KM = Number(process.env.SIM_STEP_KM || 0.18); // distance per tick (accelerated time)
const dwell = new Map<number, number>(); // driverId → ticks spent at a stop

let systemUser: AuthUser | null = null;
async function sysUser(): Promise<AuthUser> {
  if (systemUser) return systemUser;
  const u = await one(`SELECT id, name, email, phone, role, branch_id, merchant_id FROM users WHERE role IN ('dispatcher','manager','admin') AND active ORDER BY CASE role WHEN 'dispatcher' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END LIMIT 1`);
  systemUser = u;
  return u;
}

function moveTowards(lat: number, lng: number, tLat: number, tLng: number, km: number) {
  const dist = haversineKm(lat, lng, tLat, tLng);
  if (dist <= km) return { lat: tLat, lng: tLng, arrived: true, heading: 0 };
  const f = km / dist;
  // a little lateral noise makes the path look like real streets
  const noise = (Math.random() - 0.5) * 0.0006;
  const nLat = lat + (tLat - lat) * f + noise;
  const nLng = lng + (tLng - lng) * f - noise;
  const heading = (Math.atan2(tLng - lng, tLat - lat) * 180) / Math.PI;
  return { lat: nLat, lng: nLng, arrived: false, heading: (heading + 360) % 360 };
}

async function tick() {
  const runs = await q(
    `SELECT r.id, r.type, r.driver_id, r.branch_id, b.lat blat, b.lng blng, d.last_lat, d.last_lng, d.last_seen_at, d.location_source
       FROM runs r JOIN drivers d ON d.user_id=r.driver_id LEFT JOIN branches b ON b.id=r.branch_id
      WHERE r.status='in_progress'`,
  );
  for (const r of runs) {
    // a real phone is reporting → never override it
    if (r.location_source === 'app' && r.last_seen_at && Date.now() - new Date(r.last_seen_at).getTime() < 90_000) continue;
    const next = await one(
      `SELECT s.id, s.status, s.run_seq, s.recipient_lat, s.recipient_lng, s.sender_lat, s.sender_lng, s.cod_amount, s.recipient_name, s.attempts
         FROM shipments s WHERE s.run_id=$1 AND s.status IN ('out_for_delivery','pickup_assigned','in_transit')
        ORDER BY s.run_seq NULLS LAST, s.id LIMIT 1`,
      [r.id],
    );
    let lat = r.last_lat ?? r.blat;
    let lng = r.last_lng ?? r.blng;
    if (lat == null) continue;
    let target: { lat: number; lng: number } | null = null;
    if (next) {
      if (r.type === 'transfer') {
        const tb = await one('SELECT b.lat, b.lng FROM runs r JOIN branches b ON b.id=r.to_branch_id WHERE r.id=$1', [r.id]);
        target = tb?.lat != null ? { lat: tb.lat, lng: tb.lng } : null;
      } else if (next.status === 'pickup_assigned') target = next.sender_lat != null ? { lat: next.sender_lat, lng: next.sender_lng } : null;
      else target = next.recipient_lat != null ? { lat: next.recipient_lat, lng: next.recipient_lng } : null;
    } else if (r.blat != null) {
      target = { lat: r.blat, lng: r.blng }; // head back to branch
    }
    if (!target) continue;
    const km = r.type === 'transfer' ? STEP_KM * 6 : STEP_KM * (0.7 + Math.random() * 0.6);
    const m = moveTowards(lat, lng, target.lat, target.lng, km);
    lat = m.lat;
    lng = m.lng;
    await recordLocation(r.driver_id, { lat, lng, speed: m.arrived ? 0 : Math.round(25 + Math.random() * 30), heading: m.heading, source: 'simulator' });
    if (!m.arrived) continue;

    const waited = (dwell.get(r.driver_id) || 0) + 1;
    dwell.set(r.driver_id, waited);
    if (waited < 3) continue; // spend a few ticks at the door
    dwell.delete(r.driver_id);
    const actor = (await one(`SELECT id, name, email, phone, role, branch_id, merchant_id FROM users WHERE id=$1`, [r.driver_id])) as AuthUser;
    try {
      await tx(async (c) => {
        if (!next) {
          await completeRun(c, r.id, actor);
          return;
        }
        if (r.type === 'transfer') {
          await completeRun(c, r.id, actor);
        } else if (next.status === 'pickup_assigned') {
          await transition(c, next.id, 'picked_up', { actor, lat, lng });
        } else if (Math.random() < 0.88) {
          await transition(c, next.id, 'delivered', { actor, podMethod: 'otp', otp: (await one('SELECT otp_code FROM shipments WHERE id=$1', [next.id], c))?.otp_code, lat, lng, receivedBy: next.recipient_name });
          if (Math.random() < 0.45) await c.query('UPDATE shipments SET rating=$1 WHERE id=$2', [Math.random() < 0.8 ? 5 : 4, next.id]);
        } else {
          const reason = FAILURE_REASONS[Math.floor(Math.random() * 4)].code;
          await transition(c, next.id, 'failed_attempt', { actor, failureReason: reason, lat, lng });
        }
        await maybeCompleteRun(c, r.id);
      });
    } catch (e) {
      console.warn('[sim] action failed', (e as Error).message);
    }
  }
}

/** Every few minutes keep the operation flowing so dashboards never go stale. */
async function heartbeat() {
  const actor = await sysUser();
  if (!actor) return;
  const active = await one<{ n: number }>(`SELECT count(*)::int n FROM runs WHERE status='in_progress'`);
  if ((active?.n || 0) < 4) {
    const planned = await one(`SELECT id FROM runs WHERE status='planned' AND type IN ('delivery','pickup') AND planned_date <= CURRENT_DATE ORDER BY created_at LIMIT 1`);
    if (planned) {
      await tx((c) => startRun(c, planned.id, actor)).catch((e) => console.warn('[sim] start', e.message));
    } else {
      // plan a new delivery run from the busiest branch
      const ready = await one(
        `SELECT s.current_branch_id bid, array_agg(s.id ORDER BY s.created_at) ids FROM shipments s
          WHERE s.status='at_hub' AND s.run_id IS NULL AND s.current_branch_id IS NOT NULL AND (s.destination_branch_id IS NULL OR s.destination_branch_id=s.current_branch_id)
          GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`,
      );
      const driver = ready
        ? await one(`SELECT d.user_id FROM drivers d JOIN users u ON u.id=d.user_id WHERE d.branch_id=$1 AND d.status='available' AND u.active ORDER BY random() LIMIT 1`, [ready.bid])
        : null;
      if (ready && driver) {
        const run = await tx((c) => createRun(c, actor, { type: 'delivery', driverId: driver.user_id, branchId: ready.bid, shipmentIds: ready.ids.slice(0, 8) })).catch(() => null);
        if (run) await tx((c) => startRun(c, run.id, actor)).catch(() => {});
      }
    }
  }
  // receive picked-up / in-transit parcels into their branches
  const toReceive = await q(`SELECT id, destination_branch_id, origin_branch_id, status FROM shipments WHERE status='picked_up' AND run_id IS NULL LIMIT 10`);
  for (const s of toReceive) {
    await tx((c) => transition(c, s.id, 'at_hub', { actor, branchId: s.origin_branch_id ?? s.destination_branch_id })).catch(() => {});
  }
  // new orders trickle in from merchants
  if (Math.random() < 0.6) {
    const m = await one(`SELECT * FROM merchants WHERE status='active' ORDER BY random() LIMIT 1`);
    const z = await one(`SELECT id FROM zones WHERE active ORDER BY random() LIMIT 1`);
    if (m && z) {
      const names = ['سارة الطرابلسي', 'محمد المصراتي', 'فاطمة الزاوي', 'علي الغرياني', 'ريم الفيتوري', 'خالد الترهوني', 'هاجر الشريف', 'عبدالسلام القماطي'];
      const cod = Math.random() < 0.6 ? Math.round(80 + Math.random() * 600) : 0;
      await createShipment(
        {
          merchant_id: m.id, sender_name: m.name, sender_phone: m.phone, sender_city: m.city, sender_address: m.address, sender_lat: m.lat, sender_lng: m.lng,
          recipient_name: names[Math.floor(Math.random() * names.length)], recipient_phone: `09${[1, 2, 3, 4][Math.floor(Math.random() * 4)]}${Math.floor(1000000 + Math.random() * 8999999)}`, zone_id: z.id,
          recipient_address: 'شارع رئيسي، منزل 8، بجوار المسجد', service_type: Math.random() < 0.2 ? 'express' : 'standard', payment_type: cod ? 'cod' : 'prepaid',
          cod_amount: cod, declared_value: cod || 150, weight_kg: Math.round((0.5 + Math.random() * 5) * 10) / 10, pieces: 1, fragile: false,
          content_desc: 'طلب متجر إلكتروني', reference: `WEB-${Math.floor(Math.random() * 900000 + 100000)}`,
        },
        null,
      ).catch((e) => console.warn('[sim] create', e.message));
    }
  }
}

export function startSimulator() {
  console.log('[sim] demo simulator enabled (set DEMO_MODE=false to disable)');
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await tick();
    } catch (e) {
      console.warn('[sim] tick error', (e as Error).message);
    } finally {
      busy = false;
    }
  }, TICK_MS).unref();
  setInterval(() => heartbeat().catch((e) => console.warn('[sim] heartbeat', e.message)), Number(process.env.SIM_HEARTBEAT_MS || 150_000)).unref();
  setTimeout(() => heartbeat().catch(() => {}), 8000).unref();
}
