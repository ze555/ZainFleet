import { Router } from 'express';
import { one, tx } from '../lib/db.js';
import { ah, bad, num, oneOf, str } from '../lib/http.js';
import { requirePerm } from '../lib/auth.js';
import { audit } from '../services/audit.js';
import { maybeCompleteRun, transition } from '../services/shipments.js';
import { companySettings } from '../services/settings.js';
import { STATUS_META, type ShipmentStatus } from '../../shared/domain.js';

export const scanRouter = Router();

type ScanAction = 'receive' | 'hold' | 'return' | 'lookup';

/** Warehouse barcode scanning: process one code per request (fast feedback per beep). */
scanRouter.post(
  '/',
  requirePerm('scan.use'),
  ah(async (req, res) => {
    const code = str(req.body, 'code', { required: true, max: 60, label: 'الرمز' })!.toUpperCase();
    const action = oneOf<ScanAction>(req.body, 'action', ['receive', 'hold', 'return', 'lookup'], 'receive');
    const branchId = num(req.body, 'branch_id') ?? req.user!.branch_id;
    const s = await one('SELECT id, tracking_no, status, run_id, attempts, max_attempts, recipient_name, recipient_city, destination_branch_id FROM shipments WHERE upper(tracking_no)=$1 OR upper(reference)=$1', [code]);
    if (!s) throw bad(`لا توجد شحنة بالرقم ${code}`);
    if (action === 'lookup') return res.json({ shipment: s, message: STATUS_META[s.status as ShipmentStatus].label });
    if (!branchId && action === 'receive') throw bad('حدد الفرع الذي يتم الاستلام فيه');
    const settings = await companySettings();
    const result = await tx(async (c) => {
      let messages: string[] = [];
      let updated: any;
      if (action === 'receive') {
        updated = await transition(c, s.id, 'at_hub', {
          actor: req.user!,
          branchId,
          force: ['created', 'pickup_assigned', 'returning'].includes(s.status) ? true : false,
          note: str(req.body, 'note'),
        });
        messages.push('تم الاستلام في الفرع');
        if (updated.destination_branch_id && updated.destination_branch_id !== branchId) messages.push('⚠️ الشحنة تحتاج نقل إلى فرع الوجهة');
        if (settings.auto_return_after_max_attempts && updated.attempts >= updated.max_attempts) {
          updated = await transition(c, s.id, 'returning', { actor: req.user!, note: 'استنفاد محاولات التسليم', silent: false });
          messages.push('↩️ حُوِّلت للإرجاع لاستنفاد المحاولات');
        }
      } else if (action === 'hold') {
        updated = await transition(c, s.id, 'on_hold', { actor: req.user!, note: str(req.body, 'note') || 'تعليق من المستودع', force: true });
        messages.push('تم تعليق الشحنة');
      } else {
        updated = await transition(c, s.id, 'returning', { actor: req.user!, note: str(req.body, 'note') || 'قرار إرجاع', force: true });
        messages.push('تم تحويلها للإرجاع');
      }
      await maybeCompleteRun(c, s.run_id);
      return { updated, messages };
    });
    await audit(req, `scan.${action}`, 'shipment', s.id, { code });
    res.json({ shipment: { ...s, ...result.updated }, message: result.messages.join(' • ') });
  }),
);
