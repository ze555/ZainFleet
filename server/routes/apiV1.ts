import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { one, q } from '../lib/db.js';
import { ah, bad, HttpError, num, oneOf, str } from '../lib/http.js';
import { rateLimit } from '../lib/auth.js';
import { createShipment, quote } from '../services/shipments.js';
import { parseShipmentInput } from './shipments.js';
import { recordLocation } from './driver.js';
import { STATUS_META, SERVICE_TYPES, type ShipmentStatus, zoneKey } from '../../shared/domain.js';

/** Public REST API for merchants' e-commerce integrations (header: X-API-Key). */
export const apiV1Router = Router();

async function merchantKey(req: Request, _res: Response, next: NextFunction) {
  try {
    const key = String(req.headers['x-api-key'] || '');
    if (!key) throw new HttpError(401, 'X-API-Key header is required');
    rateLimit(`api:${key.slice(0, 16)}`, 300, 60_000);
    const m = await one(`SELECT * FROM merchants WHERE api_key=$1 AND status='active'`, [key]);
    if (!m) throw new HttpError(401, 'Invalid API key');
    (req as any).merchant = m;
    next();
  } catch (e) {
    next(e);
  }
}

apiV1Router.get('/zones', merchantKey, ah(async (_req, res) => res.json(await q('SELECT id, code, name, region, sla_days FROM zones WHERE active ORDER BY name'))));

apiV1Router.post(
  '/quote',
  merchantKey,
  ah(async (req, res) => {
    const m = (req as any).merchant;
    const r = await quote({
      zoneId: num(req.body, 'zone_id', { required: true })!,
      merchantId: m.id,
      weightKg: num(req.body, 'weight_kg', { def: 1 })!,
      service: oneOf(req.body, 'service_type', Object.keys(SERVICE_TYPES) as any, 'standard'),
      codAmount: num(req.body, 'cod_amount', { def: 0 })!,
    });
    const { zone: _z, ...rest } = r;
    res.json(rest);
  }),
);

apiV1Router.post(
  '/shipments',
  merchantKey,
  ah(async (req, res) => {
    const m = (req as any).merchant;
    const b = { ...req.body };
    if (!b.zone_id && b.city) {
      const key = zoneKey(String(b.city));
      const z = (await q<{ id: number; name: string; code: string }>('SELECT id, name, code FROM zones WHERE active')).find((z) => zoneKey(z.name) === key || zoneKey(z.code) === key);
      if (!z) throw bad(`City "${b.city}" is not covered`);
      b.zone_id = z.id;
    }
    if (b.reference) {
      const dupe = await one('SELECT tracking_no FROM shipments WHERE merchant_id=$1 AND reference=$2', [m.id, b.reference]);
      if (dupe) return res.status(200).json({ tracking_no: dupe.tracking_no, duplicate: true });
    }
    const input = parseShipmentInput(
      { ...b, sender_name: b.sender_name || m.name, sender_phone: b.sender_phone || m.phone, sender_city: b.sender_city || m.city, sender_address: b.sender_address || m.address, sender_lat: m.lat, sender_lng: m.lng },
      { merchantId: m.id },
    );
    const s = await createShipment(input, null);
    res.status(201).json({ id: s.id, tracking_no: s.tracking_no, status: s.status, total_fee: s.total_fee, expected_delivery: s.expected_delivery, tracking_url: `/track/${s.tracking_no}` });
  }),
);

apiV1Router.get(
  '/shipments/:tracking',
  merchantKey,
  ah(async (req, res) => {
    const m = (req as any).merchant;
    const s = await one('SELECT * FROM shipments WHERE tracking_no=$1 AND merchant_id=$2', [req.params.tracking, m.id]);
    if (!s) throw new HttpError(404, 'Shipment not found');
    const events = await q('SELECT status, title, description, created_at FROM shipment_events WHERE shipment_id=$1 AND is_public ORDER BY created_at', [s.id]);
    res.json({
      tracking_no: s.tracking_no, reference: s.reference, status: s.status, status_label: STATUS_META[s.status as ShipmentStatus].label,
      cod_amount: s.cod_amount, cod_status: s.cod_status, delivered_at: s.delivered_at, received_by: s.received_by, attempts: s.attempts, events,
    });
  }),
);

/** Hardware GPS trackers (e.g. Teltonika via a gateway) push vehicle positions here. Header: X-Device-Key. */
apiV1Router.post(
  '/gps',
  ah(async (req, res) => {
    const expected = process.env.GPS_INGEST_KEY;
    const key = String(req.headers['x-device-key'] || '');
    if (!expected || key.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(expected))) throw new HttpError(401, 'Invalid device key');
    const imei = str(req.body, 'imei', { required: true })!;
    const lat = num(req.body, 'lat', { required: true, min: -90, max: 90 })!;
    const lng = num(req.body, 'lng', { required: true, min: -180, max: 180 })!;
    const v = await one('UPDATE vehicles SET last_lat=$1, last_lng=$2, last_speed=$3, last_seen_at=now() WHERE device_imei=$4 RETURNING id', [lat, lng, num(req.body, 'speed'), imei]);
    if (!v) throw new HttpError(404, 'Unknown device');
    const d = await one(`SELECT user_id FROM drivers WHERE vehicle_id=$1 AND status IN ('on_route','available')`, [v.id]);
    if (d) await recordLocation(d.user_id, { lat, lng, speed: num(req.body, 'speed'), heading: num(req.body, 'heading'), source: 'gps_device' });
    res.json({ ok: true });
  }),
);
