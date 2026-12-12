import { Router } from 'express';
import { q } from '../lib/db.js';
import { ah } from '../lib/http.js';
import { requireAuth, requirePerm } from '../lib/auth.js';
import { addClient } from '../lib/events.js';

export const liveRouter = Router();

liveRouter.get('/stream', requireAuth, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.write(`event: hello\ndata: {"ok":true}\n\n`);
  const remove = addClient(res, req.user!);
  req.on('close', remove);
});

liveRouter.get(
  '/map',
  requireAuth,
  requirePerm('livemap.view'),
  ah(async (_req, res) => {
    const [drivers, shipments, branches] = await Promise.all([
      q(
        `SELECT u.id, u.name, u.phone, d.status, d.last_lat lat, d.last_lng lng, d.last_speed speed, d.last_heading heading, d.last_seen_at,
                d.location_source, v.plate, v.type vehicle_type, b.name branch_name,
                (SELECT r.code FROM runs r WHERE r.driver_id=u.id AND r.status='in_progress' ORDER BY r.started_at DESC LIMIT 1) run_code,
                (SELECT count(*)::int FROM shipments s WHERE s.driver_id=u.id AND s.status IN ('out_for_delivery','pickup_assigned')) active_count,
                (SELECT count(*)::int FROM shipments s WHERE s.driver_id=u.id AND s.status='delivered' AND s.delivered_at::date=CURRENT_DATE) delivered_today
           FROM users u JOIN drivers d ON d.user_id=u.id LEFT JOIN vehicles v ON v.id=d.vehicle_id LEFT JOIN branches b ON b.id=d.branch_id
          WHERE u.role='driver' AND u.active AND d.last_lat IS NOT NULL`,
      ),
      q(
        `SELECT s.id, s.tracking_no, s.status, s.recipient_name, s.recipient_city, s.recipient_address, s.recipient_lat lat, s.recipient_lng lng,
                s.driver_id, s.cod_amount, s.priority, s.run_seq
           FROM shipments s WHERE s.status IN ('out_for_delivery','failed_attempt','pickup_assigned') AND s.recipient_lat IS NOT NULL LIMIT 1500`,
      ),
      q('SELECT id, code, name, type, lat, lng, city FROM branches WHERE active AND lat IS NOT NULL'),
    ]);
    res.json({ drivers, shipments, branches });
  }),
);
