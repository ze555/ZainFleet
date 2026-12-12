import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, Check, MapPin, Phone, Truck, X } from 'lucide-react';
import { useApi, useLive } from '../../lib/hooks';
import { post } from '../../lib/api';
import { date, dateTime, telHref } from '../../lib/format';
import { PICKUP_STATUS } from '../../../shared/domain';
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Select, Tabs, useAction, useToast } from '../../components/ui';

const TONE: Record<string, string> = { pending: 'amber', assigned: 'sky', completed: 'emerald', cancelled: 'zinc' };

export default function Pickups() {
  const [status, setStatus] = useState('pending,assigned');
  const { data, error, loading, reload } = useApi<any[]>(`/pickups?status=${status}`);
  const [assign, setAssign] = useState<any>(null);
  const { run } = useAction();
  const { confirm } = useToast();
  useLive('notification', () => reload());
  return (
    <div className="space-y-5">
      <PageHeader title="طلبات الاستلام" subtitle="طلبات العملاء لاستلام الشحنات من مواقعهم — أسند مندوباً لإنشاء جولة استلام تلقائياً" />
      <Tabs value={status} onChange={setStatus} items={[{ value: 'pending,assigned', label: 'النشطة' }, { value: 'pending', label: 'بانتظار الجدولة' }, { value: 'assigned', label: 'مُسندة' }, { value: 'completed', label: 'مكتملة' }, { value: 'cancelled', label: 'ملغاة' }]} />
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data ? <Loading /> : !data?.length ? <Card><Empty icon={<CalendarClock className="size-8" />} title="لا توجد طلبات" /></Card> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((p) => (
            <Card key={p.id}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="ltr num text-xs text-slate-400">{p.code}</p>
                  <Link to={`/app/merchants/${p.merchant_id}`} className="font-semibold text-slate-900 hover:underline">{p.merchant_name}</Link>
                </div>
                <Badge tone={TONE[p.status]} dot>{PICKUP_STATUS[p.status as keyof typeof PICKUP_STATUS]}</Badge>
              </div>
              <div className="mt-3 space-y-1.5 text-sm text-slate-600">
                <p className="flex items-center gap-2"><CalendarClock className="size-4 text-slate-400" />{date(p.pickup_date)} {p.time_window && <span className="text-slate-400">({p.time_window})</span>}</p>
                <p className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 shrink-0 text-slate-400" />{p.city} — {p.address}</p>
                <p className="flex items-center gap-2"><Phone className="size-4 text-slate-400" /><a href={telHref(p.contact_phone)} className="ltr num hover:text-brand-700">{p.contact_phone}</a></p>
                <p className="flex items-center gap-2"><Truck className="size-4 text-slate-400" />تقديري {p.est_pieces} قطعة • {p.waiting_shipments} شحنة مسجلة بانتظار الاستلام</p>
                {p.driver_name && <p className="text-brand-700">المندوب: {p.driver_name}</p>}
                {p.notes && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{p.notes}</p>}
                <p className="text-xs text-slate-400">طُلب {dateTime(p.created_at)}</p>
              </div>
              {['pending', 'assigned'].includes(p.status) && (
                <div className="mt-4 flex gap-2">
                  <Button size="sm" className="flex-1" onClick={() => setAssign(p)}>{p.status === 'pending' ? 'إسناد مندوب' : 'تغيير المندوب'}</Button>
                  {p.status === 'assigned' && <Button size="sm" variant="success" icon={<Check className="size-3.5" />} onClick={async () => { if (await run(() => post(`/pickups/${p.id}/status`, { status: 'completed' }), 'تم إغلاق الطلب')) reload(); }}>تم</Button>}
                  <Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={async () => { if (await confirm({ title: 'إلغاء طلب الاستلام؟', danger: true })) { if (await run(() => post(`/pickups/${p.id}/status`, { status: 'cancelled' }), 'تم الإلغاء')) reload(); } }} />
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
      <AssignModal p={assign} onClose={() => setAssign(null)} onDone={() => { setAssign(null); reload(); }} />
    </div>
  );
}

function AssignModal({ p, onClose, onDone }: { p: any; onClose: () => void; onDone: () => void }) {
  const { data: drivers } = useApi<any[]>(p ? '/dispatch/board' : null);
  const [driver, setDriver] = useState('');
  const { run, busy } = useAction();
  return (
    <Modal open={!!p} onClose={onClose} title={`إسناد طلب ${p?.code || ''}`} footer={<Button loading={busy} disabled={!driver} onClick={async () => { const r = await run(() => post(`/pickups/${p.id}/assign`, { driver_id: Number(driver) })); if (r) { onDone(); } }}>إسناد</Button>}>
      <div className="space-y-3">
        <Field label="المندوب">
          <Select value={driver} onChange={(e) => setDriver(e.target.value)}>
            <option value="">اختر…</option>
            {(drivers as any)?.drivers?.map((d: any) => <option key={d.id} value={d.id}>{d.name} — {d.branch_name} ({d.active_count} نشطة)</option>)}
          </Select>
        </Field>
        <p className="text-xs text-slate-500">سيتم إنشاء جولة استلام بالشحنات المسجلة للعميل ({p?.waiting_shipments || 0}) وإشعار العميل بالموعد.</p>
      </div>
    </Modal>
  );
}
