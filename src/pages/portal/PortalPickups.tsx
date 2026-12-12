import { useState } from 'react';
import { CalendarClock, Plus, Truck } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { post } from '../../lib/api';
import { date, dateTime, today } from '../../lib/format';
import { PICKUP_STATUS } from '../../../shared/domain';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, Table, Td, Textarea, Th, useAction } from '../../components/ui';

const TONE: Record<string, string> = { pending: 'amber', assigned: 'sky', completed: 'emerald', cancelled: 'zinc' };

export default function PortalPickups() {
  const { data, reload } = useApi<any[]>('/portal/pickups');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ pickup_date: today(), time_window: '9 ص – 12 م', est_pieces: 1, notes: '', address: '', contact_phone: '' });
  const { run, busy } = useAction();
  return (
    <div className="space-y-5">
      <PageHeader title="طلبات الاستلام" subtitle="اطلب مندوباً لاستلام شحناتك من موقعك" actions={<Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>طلب استلام</Button>} />
      <Card padded={false}>
        {!data ? <Loading /> : !data.length ? <Empty icon={<CalendarClock className="size-8" />} title="لا توجد طلبات" action={<Button onClick={() => setOpen(true)}>اطلب أول استلام</Button>} /> : (
          <Table>
            <thead><tr><Th>الطلب</Th><Th>الموعد</Th><Th>العنوان</Th><Th>القطع</Th><Th>المندوب</Th><Th>الحالة</Th><Th></Th></tr></thead>
            <tbody>{data.map((p) => (
              <tr key={p.id}>
                <Td className="ltr num">{p.code}<div className="text-[11px] text-slate-400">{dateTime(p.created_at)}</div></Td>
                <Td>{date(p.pickup_date)}<div className="text-xs text-slate-400">{p.time_window}</div></Td>
                <Td className="max-w-60 truncate">{p.address}</Td>
                <Td>{p.est_pieces}</Td>
                <Td>{p.driver_name ? <span className="flex items-center gap-1.5"><Truck className="size-3.5 text-slate-400" />{p.driver_name}</span> : '—'}</Td>
                <Td><Badge tone={TONE[p.status]} dot>{PICKUP_STATUS[p.status as keyof typeof PICKUP_STATUS]}</Badge></Td>
                <Td>{p.status === 'pending' && <Button size="sm" variant="ghost" onClick={async () => { if (await run(() => post(`/portal/pickups/${p.id}/cancel`), 'تم الإلغاء')) reload(); }}>إلغاء</Button>}</Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="طلب مندوب استلام" footer={<Button loading={busy} onClick={async () => { if (await run(() => post('/portal/pickups', f), 'تم إرسال الطلب، سيتم إشعارك عند تعيين المندوب')) { setOpen(false); reload(); } }}>إرسال الطلب</Button>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="تاريخ الاستلام" required><Input type="date" min={today()} value={f.pickup_date} onChange={(e) => setF({ ...f, pickup_date: e.target.value })} /></Field>
          <Field label="الفترة"><Select value={f.time_window} onChange={(e) => setF({ ...f, time_window: e.target.value })}><option>9 ص – 12 م</option><option>12 م – 4 م</option><option>4 م – 8 م</option></Select></Field>
          <Field label="عدد القطع التقريبي"><Input type="number" min="1" value={f.est_pieces} onChange={(e) => setF({ ...f, est_pieces: Number(e.target.value) })} /></Field>
          <Field label="جوال التواصل" hint="الافتراضي: جوال الحساب"><Input dir="ltr" value={f.contact_phone} onChange={(e) => setF({ ...f, contact_phone: e.target.value })} /></Field>
          <Field label="عنوان الاستلام" hint="اتركه فارغاً لاستخدام عنوانك المسجل" className="sm:col-span-2"><Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
          <Field label="ملاحظات" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
