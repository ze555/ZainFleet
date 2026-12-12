import { Router } from 'express';
import { one, q, pool } from '../lib/db.js';
import { ah, bad, bool, intParam, notFound, num, oneOf, str } from '../lib/http.js';
import { requireAuth, requirePerm } from '../lib/auth.js';
import { audit } from '../services/audit.js';

export const networkRouter = Router();

const dup = (e: any) => {
  if (e.code === '23505') throw bad('الرمز مستخدم مسبقاً');
  if (e.code === '23503') throw bad('لا يمكن الحذف لوجود بيانات مرتبطة، يمكنك تعطيله بدلاً من ذلك');
  throw e;
};

// Branches / hubs
networkRouter.get(
  '/branches',
  requireAuth,
  ah(async (_req, res) => {
    res.json(
      await q(
        `SELECT b.*,
           (SELECT count(*)::int FROM shipments s WHERE s.current_branch_id=b.id AND s.status='at_hub') in_stock,
           (SELECT count(*)::int FROM drivers d JOIN users u ON u.id=d.user_id WHERE d.branch_id=b.id AND u.active) drivers,
           (SELECT count(*)::int FROM zones z WHERE z.branch_id=b.id) zones
         FROM branches b ORDER BY b.active DESC, b.type, b.name`,
      ),
    );
  }),
);

const branchParams = (b: any) => [
  str(b, 'code', { required: true, max: 20, label: 'الرمز' })!.toUpperCase(),
  str(b, 'name', { required: true, label: 'الاسم' }),
  str(b, 'city', { required: true, label: 'المدينة' }),
  oneOf(b, 'type', ['hub', 'branch'] as const, 'branch'),
  str(b, 'address'),
  str(b, 'phone'),
  str(b, 'manager_name'),
  num(b, 'lat', { min: -90, max: 90 }),
  num(b, 'lng', { min: -180, max: 180 }),
  bool(b, 'active', true),
];

networkRouter.post(
  '/branches',
  requirePerm('network.manage'),
  ah(async (req, res) => {
    const row = await one(
      `INSERT INTO branches(code,name,city,type,address,phone,manager_name,lat,lng,active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      branchParams(req.body),
    ).catch(dup);
    await audit(req, 'branch.create', 'branch', row.id);
    res.status(201).json(row);
  }),
);

networkRouter.patch(
  '/branches/:id',
  requirePerm('network.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await one(
      `UPDATE branches SET code=$1,name=$2,city=$3,type=$4,address=$5,phone=$6,manager_name=$7,lat=$8,lng=$9,active=$10 WHERE id=$11 RETURNING *`,
      [...branchParams(req.body), id],
    ).catch(dup);
    if (!row) throw notFound();
    await audit(req, 'branch.update', 'branch', id);
    res.json(row);
  }),
);

networkRouter.delete(
  '/branches/:id',
  requirePerm('network.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    await pool.query('DELETE FROM branches WHERE id=$1', [id]).catch(dup);
    await audit(req, 'branch.delete', 'branch', id);
    res.json({ ok: true });
  }),
);

// Zones / cities & rate card
networkRouter.get(
  '/zones',
  requireAuth,
  ah(async (_req, res) => {
    res.json(
      await q(
        `SELECT z.*, b.name branch_name,
           (SELECT count(*)::int FROM shipments s WHERE s.zone_id=z.id AND s.status NOT IN ('delivered','returned','cancelled')) open_shipments
         FROM zones z LEFT JOIN branches b ON b.id=z.branch_id ORDER BY z.active DESC, z.name`,
      ),
    );
  }),
);

const zoneParams = (b: any) => [
  str(b, 'code', { required: true, max: 20, label: 'الرمز' })!.toUpperCase(),
  str(b, 'name', { required: true, label: 'الاسم' }),
  str(b, 'region'),
  num(b, 'branch_id'),
  num(b, 'base_price', { required: true, min: 0, label: 'السعر الأساسي' }),
  num(b, 'included_kg', { def: 3, min: 0 }),
  num(b, 'per_kg', { def: 0, min: 0 }),
  num(b, 'express_extra', { def: 0, min: 0 }),
  num(b, 'same_day_extra', { def: 0, min: 0 }),
  num(b, 'cod_fee_pct', { def: 0, min: 0, max: 100 }),
  num(b, 'cod_fee_min', { def: 0, min: 0 }),
  num(b, 'sla_days', { def: 2, min: 0, max: 30 }),
  num(b, 'lat'),
  num(b, 'lng'),
  bool(b, 'active', true),
];

networkRouter.post(
  '/zones',
  requirePerm('network.manage'),
  ah(async (req, res) => {
    const row = await one(
      `INSERT INTO zones(code,name,region,branch_id,base_price,included_kg,per_kg,express_extra,same_day_extra,cod_fee_pct,cod_fee_min,sla_days,lat,lng,active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      zoneParams(req.body),
    ).catch(dup);
    await audit(req, 'zone.create', 'zone', row.id);
    res.status(201).json(row);
  }),
);

networkRouter.patch(
  '/zones/:id',
  requirePerm('network.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await one(
      `UPDATE zones SET code=$1,name=$2,region=$3,branch_id=$4,base_price=$5,included_kg=$6,per_kg=$7,express_extra=$8,same_day_extra=$9,
              cod_fee_pct=$10,cod_fee_min=$11,sla_days=$12,lat=$13,lng=$14,active=$15 WHERE id=$16 RETURNING *`,
      [...zoneParams(req.body), id],
    ).catch(dup);
    if (!row) throw notFound();
    await audit(req, 'zone.update', 'zone', id);
    res.json(row);
  }),
);

networkRouter.delete(
  '/zones/:id',
  requirePerm('network.manage'),
  ah(async (req, res) => {
    const id = intParam(req.params.id);
    await pool.query('DELETE FROM zones WHERE id=$1', [id]).catch(dup);
    await audit(req, 'zone.delete', 'zone', id);
    res.json({ ok: true });
  }),
);
