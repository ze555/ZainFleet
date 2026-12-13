import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Ban, CheckCircle2, Copy, ExternalLink, Headset, Pencil, Printer, Undo2 } from 'lucide-react';
import { useApi, useLive } from '../../lib/hooks';
import { patch, post } from '../../lib/api';
import { date, dateTime, money } from '../../lib/format';
import { COD_STATUS, PAYMENT_TYPES, SERVICE_TYPES } from '../../../shared/domain';
import { Badge, Button, Card, ErrorBox, Field, Input, KV, Loading, Modal, PageHeader, StatusBadge, Textarea, useAction, useToast } from '../../components/ui';
import Timeline from '../../components/Timeline';

export default function PortalShipmentDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const { toast, confirm } = useToast();
  const { data: s, error, loading, reload } = useApi<any>(`/portal/shipments/${id}`);
  const { run } = useAction();
  const [edit, setEdit] = useState(false);
  useLive('shipment', (d) => d?.id === Number(id) && reload());
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !s) return <Loading />;
  const trackUrl = `${location.origin}/track/${s.tracking_no}`;
  const editable = !['delivered', 'returned', 'cancelled', 'returning'].includes(s.status);
  return (
    <div className="space-y-5">
      {sp.get('created') && (
        <div className="fade-up flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          <CheckCircle2 className="size-5" />تم إنشاء الشحنة. اطبع الملصق والصقه على الطرد.
          <Button size="sm" variant="success" icon={<Printer className="size-3.5" />} onClick={() => window.open(`/print/labels?ids=${s.id}`, '_blank')}>طباعة الملصق</Button>
          <Button size="sm" variant="secondary" to="/portal/shipments/new">شحنة أخرى</Button>
        </div>
      )}
      <PageHeader back="/portal/shipments" title={<span className="ltr num">{s.tracking_no}</span>} subtitle={<span className="flex items-center gap-2"><StatusBadge status={s.status} />{s.reference && <span>طلب {s.reference}</span>}</span>} actions={<>
        <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.open(`/print/labels?ids=${s.id}`, '_blank')}>الملصق</Button>
        <Button variant="secondary" icon={<Copy className="size-4" />} onClick={() => { navigator.clipboard.writeText(trackUrl); toast('تم نسخ رابط التتبع'); }}>رابط التتبع</Button>
        <Button variant="secondary" icon={<ExternalLink className="size-4" />} onClick={() => window.open(trackUrl, '_blank')}>صفحة التتبع</Button>
        {editable && <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEdit(true)}>تعديل</Button>}
        {s.status === 'created' && <Button variant="danger" icon={<Ban className="size-4" />} onClick={async () => { if (await confirm({ title: 'إلغاء الشحنة؟', danger: true })) { if (await run(() => post(`/portal/shipments/${s.id}/cancel`), 'تم الإلغاء')) reload(); } }}>إلغاء</Button>}
        {['at_hub', 'failed_attempt', 'on_hold'].includes(s.status) && <Button variant="secondary" icon={<Undo2 className="size-4" />} onClick={async () => { if (await confirm({ title: 'طلب إرجاع الشحنة إليك؟', body: 'سيتم إيقاف محاولات التسليم وإعادة الشحنة لعنوانك.' })) { if (await run(() => post(`/portal/shipments/${s.id}/return`), 'تم تسجيل طلب الإرجاع')) reload(); } }}>طلب إرجاع</Button>}
        <Button variant="ghost" icon={<Headset className="size-4" />} onClick={() => nav(`/portal/tickets?new=1&tracking=${s.tracking_no}`)}>بلاغ</Button>
      </>} />
      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <Card title="رحلة الشحنة"><Timeline events={s.events} showActor={false} /></Card>
        <div className="space-y-5">
          <Card title="المستلم">
            <div className="space-y-2.5">
              <KV label="الاسم">{s.recipient_name}</KV>
              <KV label="الهاتف"><span className="ltr num">{s.recipient_phone}</span></KV>
              <KV label="العنوان">{s.zone_name}، {s.recipient_district} — {s.recipient_address}</KV>
              {s.delivery_instructions && <KV label="تعليمات">{s.delivery_instructions}</KV>}
            </div>
          </Card>
          <Card title="التفاصيل">
            <div className="space-y-2.5">
              <KV label="الخدمة">{SERVICE_TYPES[s.service_type as keyof typeof SERVICE_TYPES].label}</KV>
              <KV label="التسليم المتوقع">{date(s.expected_delivery)}</KV>
              <KV label="الطرد">{s.pieces} قطعة • {s.weight_kg} كجم {s.content_desc && `• ${s.content_desc}`}</KV>
              <KV label="الدفع">{PAYMENT_TYPES[s.payment_type as keyof typeof PAYMENT_TYPES].label}</KV>
              {s.cod_amount > 0 && <KV label="مبلغ التحصيل"><span className="num font-bold">{money(s.cod_amount)}</span> <Badge tone={s.cod_status === 'settled' ? 'emerald' : 'amber'}>{COD_STATUS[s.cod_status as keyof typeof COD_STATUS]}</Badge></KV>}
              <KV label="رسوم الشحن">{money(s.total_fee)}{Number(s.vat_amount) > 0 && <span className="text-xs text-slate-400"> (شامل الضريبة)</span>}</KV>
              {s.driver_name && <KV label="المندوب">{s.driver_name}</KV>}
              {s.status === 'delivered' && <KV label="التسليم">{dateTime(s.delivered_at)} — {s.received_by || s.recipient_name}</KV>}
              {s.rating && <KV label="تقييم المستلم"><span className="text-amber-500">{'★'.repeat(s.rating)}</span></KV>}
            </div>
          </Card>
        </div>
      </div>
      <EditModal open={edit} s={s} onClose={() => setEdit(false)} onDone={() => { setEdit(false); reload(); }} />
    </div>
  );
}

function EditModal({ open, s, onClose, onDone }: { open: boolean; s: any; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState<Record<string, any>>({});
  const v = (k: string) => (k in f ? f[k] : s[k] ?? '');
  const set = (k: string, val: any) => setF((x) => ({ ...x, [k]: val }));
  const { run, busy } = useAction();
  return (
    <Modal open={open} onClose={onClose} title="تعديل بيانات التوصيل" footer={<Button loading={busy} disabled={!Object.keys(f).length} onClick={async () => { if (await run(() => patch(`/portal/shipments/${s.id}`, f), 'تم الحفظ')) { setF({}); onDone(); } }}>حفظ</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="اسم المستلم"><Input value={v('recipient_name')} onChange={(e) => set('recipient_name', e.target.value)} /></Field>
        <Field label="الهاتف"><Input dir="ltr" value={v('recipient_phone')} onChange={(e) => set('recipient_phone', e.target.value)} /></Field>
        <Field label="الحي"><Input value={v('recipient_district')} onChange={(e) => set('recipient_district', e.target.value)} /></Field>
        <Field label="المرجع"><Input value={v('reference')} onChange={(e) => set('reference', e.target.value)} /></Field>
        <Field label="العنوان" className="sm:col-span-2"><Textarea rows={2} value={v('recipient_address')} onChange={(e) => set('recipient_address', e.target.value)} /></Field>
        <Field label="تعليمات التوصيل" className="sm:col-span-2"><Input value={v('delivery_instructions')} onChange={(e) => set('delivery_instructions', e.target.value)} /></Field>
        {s.status === 'created' && <Field label="مبلغ التحصيل" hint="يُعاد احتساب الرسوم"><Input type="number" value={v('cod_amount')} onChange={(e) => { set('cod_amount', Number(e.target.value)); set('payment_type', Number(e.target.value) > 0 ? 'cod' : 'prepaid'); }} /></Field>}
      </div>
    </Modal>
  );
}
