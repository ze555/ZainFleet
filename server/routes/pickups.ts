import { Router } from 'express';
import { one, q, tx } from '../lib/db.js';
import { ah, bad, intParam, notFound, num } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { audit } from '../services/audit.js';
import { notify } from '../services/notify.js';
import { createRun } from './dispatch.js';

export const pickupsRouter = Router();

pickupsRouter.get(
  '/',
  requirePerm('pickups.manage'),
  ah(async (req, res) => {
    const status = req.query.status ? String(req.query.status).split(',') : null;
    res.json(
      await q(
        `SELECT p.*, m.name merchant_name, m.phone merchant_phone, u.name driver_name,
           (SELECT count(*)::int FROM shipments s WHERE s.merchant_id=p.merchant_id AND s.status='created') waiting_shipments
         FROM pickup_requests p JOIN merchants m ON m.id=p.merchant_id LEFT JOIN users u ON u.id=p.driver_id
         WHERE ($1::text[] IS NULL OR p.status = ANY($1)) ORDER BY p.pickup_date DESC, p.created_at DESC LIMIT 300`,
        [status],
      ),
    );
  }),
);

/** Assign a driver: creates a pickup run with the merchant's waiting shipments. */
pickupsRouter.post(
  '/:id/assign',
  requirePerm('pickups.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const driverId = num(req.body, 'driver_id', { required: true, label: 'المندوب' })!;
    const out = await tx(async (c) => {
      const p = await one('SELECT * FROM pickup_requests WHERE id=$1 FOR UPDATE', [id], c);
      if (!p) throw notFound('الطلب غير موجود');
      if (!['pending', 'assigned'].includes(p.status)) throw bad('لا يمكن تعديل هذا الطلب');
      const ships = await q(`SELECT id FROM shipments WHERE merchant_id=$1 AND status='created' AND run_id IS NULL`, [p.merchant_id], c);
      let run = null;
      if (ships.length) {
        run = await createRun(c, req.user!, { type: 'pickup', driverId, shipmentIds: ships.map((s) => s.id), notes: `طلب استلام ${p.code}` });
        await c.query('UPDATE shipments SET pickup_request_id=$1 WHERE id = ANY($2)', [id, ships.map((s) => s.id)]);
      }
      await c.query(`UPDATE pickup_requests SET status='assigned', driver_id=$1 WHERE id=$2`, [driverId, id]);
      const mu = await q('SELECT id FROM users WHERE merchant_id=$1', [p.merchant_id], c);
      await notify({ userIds: mu.map((u) => u.id) }, { title: `تم جدولة طلب الاستلام ${p.code}`, body: 'المندوب في طريقه إليك في الموعد المحدد', link: '/portal/pickups', level: 'success' }, c);
      return { run, count: ships.length };
    });
    await audit(req, 'pickup.assign', 'pickup', id, { driverId });
    res.json(out);
  }),
);

pickupsRouter.post(
  '/:id/status',
  requirePerm('pickups.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const status = String(req.body.status);
    if (!['completed', 'cancelled', 'pending'].includes(status)) throw bad('حالة غير صالحة');
    const row = await one(
      `UPDATE pickup_requests SET status=$1, completed_at=CASE WHEN $1='completed' THEN now() ELSE completed_at END WHERE id=$2 RETURNING *`,
      [status, id],
    );
    if (!row) throw notFound();
    await audit(req, 'pickup.status', 'pickup', id, { status });
    res.json(row);
  }),
);
