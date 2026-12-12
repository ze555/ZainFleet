import { Router } from 'express';
import { one, q, tx } from '../lib/db.js';
import { ah, bad, intParam, notFound, num, oneOf, str } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { audit } from '../services/audit.js';
import { codeFor } from '../services/shipments.js';
import { notify } from '../services/notify.js';
import { publish } from '../lib/events.js';
import type pg from 'pg';
import type { AuthUser } from '../lib/auth.js';

export const financeRouter = Router();

financeRouter.get(
  '/summary',
  requirePerm('finance.view'),
  ah(async (_req, res) => {
    const s = await one(
      `SELECT
         coalesce(sum(cod_amount) FILTER (WHERE cod_status='pending' AND status NOT IN ('cancelled','returned')),0) cod_pending,
         coalesce(sum(cod_amount) FILTER (WHERE cod_status='collected'),0) cod_with_drivers,
         coalesce(sum(cod_amount) FILTER (WHERE cod_status='handed_over'),0) cod_in_treasury,
         coalesce(sum(cod_amount) FILTER (WHERE cod_status='settled'),0) cod_settled,
         coalesce(sum(total_fee) FILTER (WHERE status='delivered' AND delivered_at >= date_trunc('month', now())),0) revenue_month,
         coalesce(sum(total_fee) FILTER (WHERE status='delivered'),0) revenue_total,
         coalesce(sum(vat_amount) FILTER (WHERE status='delivered' AND delivered_at >= date_trunc('month', now())),0) vat_month
       FROM shipments`,
    );
    const pendingHandovers = await one(`SELECT count(*)::int n, coalesce(sum(amount),0) amount FROM cash_handovers WHERE status='pending'`);
    const unpaidSettlements = await one(`SELECT count(*)::int n, coalesce(sum(net_amount),0) amount FROM settlements WHERE status <> 'paid'`);
    const monthly = await q(
      `SELECT to_char(date_trunc('month', delivered_at),'YYYY-MM') AS month, coalesce(sum(total_fee),0) revenue, coalesce(sum(cod_amount),0) cod
         FROM shipments WHERE status='delivered' AND delivered_at >= date_trunc('month', now()) - interval '5 months' GROUP BY 1 ORDER BY 1`,
    );
    res.json({ ...s, pendingHandovers, unpaidSettlements, monthly });
  }),
);

/** Cash each driver currently holds (collected COD not yet handed over). */
financeRouter.get(
  '/driver-cash',
  requirePerm('finance.view'),
  ah(async (_req, res) => {
    res.json(
      await q(
        `SELECT u.id, u.name, u.phone, b.name branch_name, count(s.id)::int shipments, coalesce(sum(s.cod_amount),0) amount, min(s.cod_collected_at) oldest
           FROM shipments s JOIN users u ON u.id=s.driver_id LEFT JOIN drivers d ON d.user_id=u.id LEFT JOIN branches b ON b.id=d.branch_id
          WHERE s.cod_status='collected' GROUP BY u.id, b.name ORDER BY amount DESC`,
      ),
    );
  }),
);

export async function createHandover(c: pg.PoolClient, driverId: number, actor: AuthUser, confirm: boolean, notes?: string | null) {
  const ships = await q(`SELECT id, cod_amount FROM shipments WHERE driver_id=$1 AND cod_status='collected' AND cash_handover_id IS NULL FOR UPDATE`, [driverId], c);
  if (!ships.length) throw bad('لا توجد مبالغ تحصيل لدى المندوب');
  const amount = ships.reduce((a, s) => a + Number(s.cod_amount), 0);
  const driver = await one('SELECT branch_id FROM drivers WHERE user_id=$1', [driverId], c);
  const code = await codeFor('CH', 'handover', c);
  const h = await one(
    `INSERT INTO cash_handovers(code, driver_id, branch_id, amount, shipments_count, status, received_by, notes, confirmed_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [code, driverId, driver?.branch_id ?? null, amount, ships.length, confirm ? 'confirmed' : 'pending', confirm ? actor.id : null, notes ?? null, confirm ? new Date() : null],
    c,
  );
  await c.query(`UPDATE shipments SET cash_handover_id=$1 ${confirm ? ", cod_status='handed_over'" : ''} WHERE id = ANY($2)`, [h.id, ships.map((s) => s.id)]);
  return h;
}

financeRouter.get(
  '/handovers',
  requirePerm('finance.view'),
  ah(async (req, res) => {
    res.json(
      await q(
        `SELECT h.*, u.name driver_name, r.name received_by_name, b.name branch_name FROM cash_handovers h
           JOIN users u ON u.id=h.driver_id LEFT JOIN users r ON r.id=h.received_by LEFT JOIN branches b ON b.id=h.branch_id
          WHERE ($1::text IS NULL OR h.status=$1) ORDER BY h.created_at DESC LIMIT 300`,
        [req.query.status || null],
      ),
    );
  }),
);

financeRouter.post(
  '/handovers',
  requirePerm('finance.manage'),
  ah(async (req, res) => {
    const driverId = num(req.body, 'driver_id', { required: true, label: 'المندوب' })!;
    const h = await tx((c) => createHandover(c, driverId, req.user!, true, str(req.body, 'notes')));
    await notify({ userIds: [driverId] }, { title: `تم استلام عهدتك النقدية ${h.code}`, body: `المبلغ: ${h.amount}`, level: 'success', link: '/driver/cash' });
    await audit(req, 'handover.create', 'handover', h.id, { amount: h.amount });
    res.status(201).json(h);
  }),
);

financeRouter.post(
  '/handovers/:id/:action(confirm|reject)',
  requirePerm('finance.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const confirm = req.params.action === 'confirm';
    const h = await tx(async (c) => {
      const h = await one(`SELECT * FROM cash_handovers WHERE id=$1 FOR UPDATE`, [id], c);
      if (!h) throw notFound();
      if (h.status !== 'pending') throw bad('تمت معالجة هذا التوريد مسبقاً');
      if (confirm) {
        await c.query(`UPDATE shipments SET cod_status='handed_over' WHERE cash_handover_id=$1`, [id]);
      } else {
        await c.query(`UPDATE shipments SET cash_handover_id=NULL WHERE cash_handover_id=$1`, [id]);
      }
      return one(
        `UPDATE cash_handovers SET status=$1, received_by=$2, confirmed_at=now(), notes=COALESCE($3, notes) WHERE id=$4 RETURNING *`,
        [confirm ? 'confirmed' : 'rejected', req.user!.id, str(req.body, 'notes'), id],
        c,
      );
    });
    await notify({ userIds: [h.driver_id] }, { title: confirm ? `تم تأكيد التوريد ${h.code}` : `تم رفض التوريد ${h.code}`, level: confirm ? 'success' : 'danger', link: '/driver/cash' });
    await audit(req, `handover.${req.params.action}`, 'handover', id);
    res.json(h);
  }),
);

// ----------------------------- Merchant settlements -----------------------------
const ELIGIBLE = `s.merchant_id=$1 AND s.settlement_id IS NULL AND s.status IN ('delivered','returned')
  AND (s.cod_status IN ('handed_over','none') OR (s.cod_status='collected' AND $2::boolean))`;

financeRouter.get(
  '/settlements/eligible',
  requirePerm('finance.view'),
  ah(async (req, res) => {
    const includeCollected = req.query.include_collected === '1';
    const rows = await q(
      `SELECT m.id merchant_id, m.name, m.code, m.settlement_cycle, m.iban,
              count(s.id)::int shipments,
              coalesce(sum(s.cod_amount) FILTER (WHERE s.status='delivered'),0) cod_total,
              coalesce(sum(s.total_fee) FILTER (WHERE s.payment_type <> 'receiver_pays'),0) fees_total
         FROM merchants m JOIN shipments s ON ${ELIGIBLE.replace('$1', 'm.id').replace('$2', '$1')}
        GROUP BY m.id ORDER BY cod_total DESC`,
      [includeCollected],
    );
    res.json(rows.map((r: any) => ({ ...r, net_amount: Math.round((r.cod_total - r.fees_total) * 100) / 100 })));
  }),
);

financeRouter.post(
  '/settlements',
  requirePerm('finance.manage'),
  ah(async (req, res) => {
    const merchantId = num(req.body, 'merchant_id', { required: true, label: 'العميل' })!;
    const includeCollected = !!req.body.include_collected;
    const st = await tx(async (c) => {
      const ships = await q(`SELECT s.* FROM shipments s WHERE ${ELIGIBLE} FOR UPDATE`, [merchantId, includeCollected], c);
      if (!ships.length) throw bad('لا توجد شحنات مستحقة للتسوية');
      const cod = ships.filter((s) => s.status === 'delivered').reduce((a, s) => a + Number(s.cod_amount), 0);
      const fees = ships.filter((s) => s.payment_type !== 'receiver_pays').reduce((a, s) => a + Number(s.total_fee), 0);
      const dates = ships.map((s) => new Date(s.delivered_at || s.updated_at).getTime());
      const code = await codeFor('ST', 'settlement', c);
      const row = await one(
        `INSERT INTO settlements(code, merchant_id, period_from, period_to, shipments_count, cod_total, fees_total, net_amount, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [code, merchantId, new Date(Math.min(...dates)).toISOString().slice(0, 10), new Date(Math.max(...dates)).toISOString().slice(0, 10), ships.length,
          cod, fees, Math.round((cod - fees) * 100) / 100, req.user!.id],
        c,
      );
      await c.query(`UPDATE shipments SET settlement_id=$1, cod_status=CASE WHEN cod_status IN ('handed_over','collected') THEN 'settled' ELSE cod_status END WHERE id = ANY($2)`, [
        row.id, ships.map((s) => s.id),
      ]);
      return row;
    });
    await audit(req, 'settlement.create', 'settlement', st.id, { net: st.net_amount });
    res.status(201).json(st);
  }),
);

financeRouter.get(
  '/settlements',
  requirePerm('finance.view'),
  ah(async (req, res) => {
    res.json(
      await q(
        `SELECT st.*, m.name merchant_name, m.code merchant_code, u.name created_by_name FROM settlements st JOIN merchants m ON m.id=st.merchant_id
           LEFT JOIN users u ON u.id=st.created_by WHERE ($1::int IS NULL OR st.merchant_id=$1) ORDER BY st.created_at DESC LIMIT 300`,
        [req.query.merchant_id ? Number(req.query.merchant_id) : null],
      ),
    );
  }),
);

export async function settlementDetail(id: number, merchantId?: number) {
  const st = await one(
    `SELECT st.*, m.name merchant_name, m.code merchant_code, m.iban, m.bank_name, m.phone merchant_phone, m.address merchant_address
       FROM settlements st JOIN merchants m ON m.id=st.merchant_id WHERE st.id=$1 ${merchantId ? 'AND st.merchant_id=$2' : ''}`,
    merchantId ? [id, merchantId] : [id],
  );
  if (!st) throw notFound('التسوية غير موجودة');
  const shipments = await q(
    `SELECT id, tracking_no, reference, recipient_name, recipient_city, status, payment_type, cod_amount, total_fee, delivered_at FROM shipments WHERE settlement_id=$1 ORDER BY delivered_at`,
    [id],
  );
  return { ...st, shipments };
}

financeRouter.get('/settlements/:id', requirePerm('finance.view'), ah(async (req, res) => res.json(await settlementDetail(intParam(req.params.id)))));

financeRouter.post(
  '/settlements/:id/status',
  requirePerm('finance.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const status = oneOf(req.body, 'status', ['approved', 'paid'] as const);
    const row = await one(
      `UPDATE settlements SET status=$1, payment_ref=COALESCE($2, payment_ref), paid_at=CASE WHEN $1='paid' THEN now() ELSE paid_at END WHERE id=$3 RETURNING *`,
      [status, str(req.body, 'payment_ref'), id],
    );
    if (!row) throw notFound();
    if (status === 'paid') {
      const mu = await q('SELECT id FROM users WHERE merchant_id=$1', [row.merchant_id]);
      await notify({ userIds: mu.map((u) => u.id) }, { title: `تم تحويل مستحقاتك ${row.code}`, body: `صافي المبلغ: ${row.net_amount}`, level: 'success', link: '/portal/finance' });
      publish('settlement', { id }, { merchantId: row.merchant_id });
    }
    await audit(req, 'settlement.status', 'settlement', id, { status });
    res.json(row);
  }),
);
