import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Copy, ExternalLink, MessageSquare, Pencil, Phone, Printer, RefreshCcw, Shuffle, StickyNote, Trash2 } from 'lucide-react';
import { useApi, useLive } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { del, patch, post } from '../../lib/api';
import { date, dateTime, money, telHref, waHref } from '../../lib/format';
import { COD_STATUS, FAILURE_REASONS, PAYMENT_TYPES, SERVICE_TYPES, SHIPMENT_STATUSES, STATUS_META, STATUS_TRANSITIONS, TICKET_STATUS, type ShipmentStatus } from '../../../shared/domain';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, KV, Loading, Modal, PageHeader, Select, StatusBadge, Tabs, Textarea, Toggle, useAction, useToast } from '../../components/ui';
import Timeline from '../../components/Timeline';
import MapView, { type MapMarker } from '../../components/MapView';
import { Code128 } from '../../components/Barcode';

export default function ShipmentDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const { can } = useAuth();
  const { toast, confirm } = useToast();
  const { data: s, error, loading, reload } = useApi<any>(`/shipments/${id}`);
  const [tab, setTab] = useState('timeline');
  const [statusOpen, setStatusOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [note, setNote] = useState('');
  const { run, busy } = useAction();
  useLive('shipment', (d) => d?.id === Number(id) && reload());
  useLive('location', (d) => s && d?.driver_id === s.driver_id && s.status === 'out_for_delivery' && reload());

  const markers = useMemo<MapMarker[]>(() => {
    if (!s) return [];
    const m: MapMarker[] = [];
    if (s.recipient_lat) m.push({ id: 'dest', kind: 'destination', lat: s.recipient_lat, lng: s.recipient_lng, label: s.recipient_name, popup: s.recipient_address });
    if (s.driver_lat && ['out_for_delivery', 'pickup_assigned'].includes(s.status)) m.push({ id: 'drv', kind: 'driver', lat: s.driver_lat, lng: s.driver_lng, label: s.driver_name });
    if (s.delivered_lat) m.push({ id: 'pod', kind: 'stop', lat: s.delivered_lat, lng: s.delivered_lng, label: 'موقع التسليم', color: '#059669' });
    return m;
  }, [s]);

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !s) return <Loading />;
  const meta = STATUS_META[s.status as ShipmentStatus];
  const trackUrl = `${location.origin}/track/${s.tracking_no}`;

  return (
    <div className="space-y-5">
      {sp.get('created') && (
        <div className="fade-up flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          <CheckCircle2 className="size-5" />
          تم إنشاء الشحنة وإرسال رابط التتبع للمستلم.
          <Button size="sm" variant="success" icon={<Printer className="size-3.5" />} onClick={() => window.open(`/print/labels?ids=${s.id}`, '_blank')}>طباعة الملصق</Button>
          <Button size="sm" variant="secondary" to="/app/shipments/new">شحنة أخرى</Button>
        </div>
      )}
      <PageHeader
        back="/app/shipments"
        title={<span className="ltr num">{s.tracking_no}</span>}
        subtitle={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={s.status} />{s.reference && <span>مرجع: {s.reference}</span>}<span>• أُنشئت {dateTime(s.created_at)}</span></span>}
        actions={
          <>
            <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.open(`/print/labels?ids=${s.id}`, '_blank')}>الملصق</Button>
            <Button variant="secondary" icon={<ExternalLink className="size-4" />} onClick={() => window.open(trackUrl, '_blank')}>صفحة التتبع</Button>
            {can('shipments.edit') && !meta.final && <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEditOpen(true)}>تعديل</Button>}
            {can('shipments.status') && (!meta.final || can('shipments.force')) && <Button icon={<Shuffle className="size-4" />} onClick={() => setStatusOpen(true)}>تغيير الحالة</Button>}
          </>
        }
      />

      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <div className="grid gap-5 md:grid-cols-2">
            <Card title="المرسل">
              <div className="space-y-2.5">
                <KV label="الاسم">{s.merchant_id ? <Link className="text-brand-700 hover:underline" to={`/app/merchants/${s.merchant_id}`}>{s.sender_name}</Link> : s.sender_name}</KV>
                <KV label="الهاتف"><PhoneLinks phone={s.sender_phone} /></KV>
                <KV label="المدينة">{s.sender_city || '—'}</KV>
                <KV label="العنوان">{s.sender_address || '—'}</KV>
              </div>
            </Card>
            <Card title="المستلم">
              <div className="space-y-2.5">
                <KV label="الاسم">{s.recipient_name}</KV>
                <KV label="الهاتف"><PhoneLinks phone={s.recipient_phone} text={`مرحباً ${s.recipient_name}، معك ${'خدمة العملاء'} بخصوص شحنتك ${s.tracking_no}`} /></KV>
                {s.recipient_phone2 && <KV label="هاتف بديل"><PhoneLinks phone={s.recipient_phone2} /></KV>}
                <KV label="المدينة">{s.zone_name} {s.recipient_district && `— ${s.recipient_district}`}</KV>
                <KV label="العنوان">{s.recipient_address}</KV>
                {s.delivery_instructions && <KV label="تعليمات"><span className="text-amber-700">{s.delivery_instructions}</span></KV>}
              </div>
            </Card>
          </div>

          <Card padded={false}>
            <div className="border-b border-slate-100 px-4 pt-3">
              <Tabs value={tab} onChange={setTab} items={[
                { value: 'timeline', label: 'سجل التتبع', count: s.events.length },
                { value: 'map', label: 'الخريطة' },
                { value: 'messages', label: 'الرسائل', count: s.messages.length },
                { value: 'tickets', label: 'التذاكر', count: s.tickets.length },
              ]} />
            </div>
            <div className="p-5">
              {tab === 'timeline' && (
                <div className="space-y-5">
                  {can('shipments.view') && (
                    <div className="flex gap-2">
                      <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="أضف ملاحظة داخلية (لا تظهر للعميل)" icon={<StickyNote className="size-4" />} />
                      <Button variant="secondary" loading={busy} disabled={!note.trim()} onClick={async () => { if (await run(() => post(`/shipments/${s.id}/note`, { note }), 'تمت إضافة الملاحظة')) { setNote(''); reload(); } }}>إضافة</Button>
                    </div>
                  )}
                  <Timeline events={s.events} />
                </div>
              )}
              {tab === 'map' && (markers.length ? <MapView markers={markers} className="h-96 rounded-xl" fitKey={s.id} /> : <Empty title="لا توجد إحداثيات لهذه الشحنة" />)}
              {tab === 'messages' && (
                s.messages.length ? (
                  <ul className="space-y-3">
                    {s.messages.map((m: any) => (
                      <li key={m.id} className="rounded-xl bg-slate-50 p-3 text-sm">
                        <div className="mb-1 flex items-center justify-between text-xs text-slate-500">
                          <span className="flex items-center gap-1.5"><MessageSquare className="size-3.5" />{m.channel.toUpperCase()} إلى <span className="ltr">{m.to_phone}</span></span>
                          <span>{dateTime(m.created_at)} • <Badge tone={m.status === 'sent' ? 'emerald' : m.status === 'failed' ? 'rose' : 'slate'}>{m.status === 'simulated' ? 'تجريبي' : m.status === 'sent' ? 'أُرسلت' : m.status === 'failed' ? 'فشل' : 'بالانتظار'}</Badge></span>
                        </div>
                        <p className="text-slate-700">{m.body}</p>
                      </li>
                    ))}
                  </ul>
                ) : <Empty title="لم تُرسل رسائل" />
              )}
              {tab === 'tickets' && (
                <div className="space-y-3">
                  {s.tickets.map((t: any) => (
                    <Link key={t.id} to={`/app/tickets/${t.id}`} className="flex items-center justify-between rounded-xl border border-slate-100 p-3 text-sm hover:bg-slate-50">
                      <span><span className="ltr num ml-2 text-slate-400">{t.code}</span>{t.subject}</span>
                      <Badge tone={t.status === 'open' ? 'rose' : t.status === 'in_progress' ? 'amber' : 'emerald'}>{TICKET_STATUS[t.status as keyof typeof TICKET_STATUS]}</Badge>
                    </Link>
                  ))}
                  {!s.tickets.length && <Empty title="لا توجد تذاكر مرتبطة" />}
                </div>
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <Code128 value={s.tracking_no} height={48} className="mx-auto" />
            <div className="mt-3 flex items-center justify-center gap-2">
              <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => { navigator.clipboard.writeText(trackUrl); toast('تم نسخ رابط التتبع'); }}>نسخ رابط التتبع</Button>
            </div>
          </Card>

          <Card title="التشغيل">
            <div className="space-y-2.5">
              <KV label="الخدمة">{SERVICE_TYPES[s.service_type as keyof typeof SERVICE_TYPES].label} {s.priority !== 'normal' && <Badge tone="rose">{s.priority === 'urgent' ? 'عاجل' : 'مرتفع'}</Badge>}</KV>
              <KV label="التسليم المتوقع">{date(s.expected_delivery)}{s.scheduled_date && <span className="text-xs text-slate-500"> (موعد العميل {date(s.scheduled_date)})</span>}</KV>
              <KV label="الفرع الحالي">{s.current_branch_name || '—'}</KV>
              <KV label="فرع الوجهة">{s.destination_branch_name || '—'}</KV>
              <KV label="المندوب">{s.driver_id ? <Link className="text-brand-700 hover:underline" to={`/app/drivers/${s.driver_id}`}>{s.driver_name}</Link> : '—'} {s.vehicle_plate && <span className="text-xs text-slate-400">({s.vehicle_plate})</span>}</KV>
              <KV label="الجولة">{s.run_id ? <Link className="ltr num text-brand-700 hover:underline" to={`/app/runs/${s.run_id}`}>{s.run_code}</Link> : '—'}{s.run_seq && <span className="text-xs text-slate-400"> • توقف #{s.run_seq}</span>}</KV>
              <KV label="المحاولات">{s.attempts} / {s.max_attempts}{s.last_failure_reason && <div className="text-xs text-rose-600">{FAILURE_REASONS.find((r) => r.code === s.last_failure_reason)?.label || s.last_failure_reason}</div>}</KV>
              <KV label="رمز التسليم OTP">
                <span className="flex items-center gap-2"><span className="ltr num font-mono font-bold tracking-widest">{s.otp_code}</span>
                  {can('shipments.edit') && !meta.final && <button title="توليد رمز جديد" className="text-slate-400 hover:text-brand-600" onClick={async () => { if (await run(() => post(`/shipments/${s.id}/otp`), 'تم توليد رمز جديد')) reload(); }}><RefreshCcw className="size-3.5" /></button>}
                </span>
              </KV>
            </div>
          </Card>

          <Card title="الطرد">
            <div className="space-y-2.5">
              <KV label="الوزن / القطع">{s.weight_kg} كجم • {s.pieces} قطعة {s.fragile && <Badge tone="amber">قابل للكسر</Badge>}</KV>
              {s.dimensions && <KV label="الأبعاد">{s.dimensions}</KV>}
              <KV label="المحتوى">{s.content_desc || '—'}</KV>
              {Number(s.declared_value) > 0 && <KV label="القيمة المصرّح بها">{money(s.declared_value)}</KV>}
              {s.notes && <KV label="ملاحظات">{s.notes}</KV>}
            </div>
          </Card>

          <Card title="المالية">
            <div className="space-y-2.5">
              <KV label="طريقة الدفع">{PAYMENT_TYPES[s.payment_type as keyof typeof PAYMENT_TYPES].label}</KV>
              {s.cod_amount > 0 && <KV label="مبلغ التحصيل"><span className="num font-bold">{money(s.cod_amount)}</span> <Badge tone={s.cod_status === 'settled' ? 'emerald' : s.cod_status === 'collected' ? 'amber' : 'slate'}>{COD_STATUS[s.cod_status as keyof typeof COD_STATUS]}</Badge></KV>}
              <KV label="رسوم الشحن">{money(s.shipping_fee)}</KV>
              {s.cod_fee > 0 && <KV label="رسوم التحصيل">{money(s.cod_fee)}</KV>}
              {Number(s.vat_amount) > 0 && <KV label="الضريبة">{money(s.vat_amount)}</KV>}
              <KV label="إجمالي الرسوم"><span className="font-bold">{money(s.total_fee)}</span></KV>
              {s.settlement_id && <KV label="التسوية"><Link className="text-brand-700 hover:underline" to={`/print/settlement/${s.settlement_id}`} target="_blank">كشف #{s.settlement_id}</Link></KV>}
            </div>
          </Card>

          {s.status === 'delivered' && (
            <Card title="إثبات التسليم">
              <div className="space-y-2.5">
                <KV label="وقت التسليم">{dateTime(s.delivered_at)}</KV>
                <KV label="المستلم الفعلي">{s.received_by || '—'}</KV>
                <KV label="طريقة الإثبات">{{ otp: 'رمز التحقق OTP', signature: 'توقيع', photo: 'صورة', manual: 'يدوي', recipient: 'تأكيد المستلم' }[s.pod_method as string] || s.pod_method || '—'}</KV>
                {s.rating && <KV label="تقييم العميل"><span className="text-amber-500">{'★'.repeat(s.rating)}<span className="text-slate-200">{'★'.repeat(5 - s.rating)}</span></span>{s.feedback && <p className="text-xs text-slate-500">"{s.feedback}"</p>}</KV>}
                {s.pod_signature && <img src={s.pod_signature} alt="التوقيع" className="mt-2 h-24 rounded-lg border border-slate-100 bg-white object-contain" />}
                {s.pod_photo && <a href={s.pod_photo} target="_blank" rel="noreferrer"><img src={s.pod_photo} alt="صورة التسليم" className="mt-2 max-h-48 rounded-lg object-cover" /></a>}
              </div>
            </Card>
          )}

          {can('shipments.delete') && ['created', 'cancelled'].includes(s.status) && (
            <Button variant="ghost" className="w-full text-rose-600" icon={<Trash2 className="size-4" />} onClick={async () => {
              if (!(await confirm({ title: 'حذف الشحنة نهائياً؟', body: 'لا يمكن التراجع عن هذا الإجراء.', danger: true, confirmText: 'حذف' }))) return;
              if (await run(() => del(`/shipments/${s.id}`), 'تم حذف الشحنة')) nav('/app/shipments');
            }}>حذف الشحنة</Button>
          )}
        </div>
      </div>

      <StatusModal open={statusOpen} s={s} onClose={() => setStatusOpen(false)} onDone={() => { setStatusOpen(false); reload(); }} />
      <EditModal open={editOpen} s={s} onClose={() => setEditOpen(false)} onDone={() => { setEditOpen(false); reload(); }} />
    </div>
  );
}

function PhoneLinks({ phone, text }: { phone: string; text?: string }) {
  if (!phone) return <>—</>;
  return (
    <span className="flex items-center gap-2">
      <span className="ltr num">{phone}</span>
      <a href={telHref(phone)} className="text-slate-400 hover:text-brand-600" title="اتصال"><Phone className="size-3.5" /></a>
      <a href={waHref(phone, text)} target="_blank" rel="noreferrer" className="text-slate-400 hover:text-emerald-600" title="واتساب"><MessageSquare className="size-3.5" /></a>
    </span>
  );
}

function StatusModal({ open, s, onClose, onDone }: { open: boolean; s: any; onClose: () => void; onDone: () => void }) {
  const { can } = useAuth();
  const [force, setForce] = useState(false);
  const allowed = force ? SHIPMENT_STATUSES.filter((x) => x !== s.status) : STATUS_TRANSITIONS[s.status as ShipmentStatus];
  const [to, setTo] = useState<string>('');
  const [noteText, setNote] = useState('');
  const [driverId, setDriver] = useState('');
  const [branchId, setBranch] = useState('');
  const [reason, setReason] = useState('');
  const [receivedBy, setReceivedBy] = useState('');
  const { run, busy } = useAction();
  const target = to || allowed[0] || '';
  const needDriver = ['out_for_delivery', 'pickup_assigned'].includes(target);
  const { data: drivers } = useApi<any[]>(open && needDriver ? '/fleet/drivers' : null);
  const { data: branches } = useApi<any[]>(open && ['at_hub', 'in_transit'].includes(target) ? '/network/branches' : null);

  const submit = async () => {
    const r = await run(() => post(`/shipments/${s.id}/status`, {
      status: target, note: noteText || undefined, force: force || undefined,
      driver_id: needDriver ? Number(driverId) || undefined : undefined,
      branch_id: branchId ? Number(branchId) : undefined,
      failure_reason: target === 'failed_attempt' ? reason : undefined,
      received_by: target === 'delivered' ? receivedBy : undefined,
    }), 'تم تحديث الحالة');
    if (r) onDone();
  };

  return (
    <Modal open={open} onClose={onClose} title="تغيير حالة الشحنة" footer={<Button loading={busy} disabled={!target || (needDriver && !driverId) || (target === 'failed_attempt' && !reason)} onClick={submit}>حفظ</Button>}>
      <div className="space-y-4">
        <p className="text-sm text-slate-500">الحالة الحالية: <StatusBadge status={s.status} size="sm" /></p>
        {allowed.length === 0 && !force ? (
          <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">هذه حالة نهائية. {can('shipments.force') ? 'فعّل التعديل الإداري لتغييرها.' : ''}</p>
        ) : (
          <Field label="الحالة الجديدة">
            <Select value={target} onChange={(e) => setTo(e.target.value)}>
              {allowed.map((x) => <option key={x} value={x}>{STATUS_META[x].label}</option>)}
            </Select>
          </Field>
        )}
        {needDriver && (
          <Field label="المندوب" required>
            <Select value={driverId} onChange={(e) => setDriver(e.target.value)}>
              <option value="">اختر مندوباً…</option>
              {drivers?.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.name} — {d.branch_name} ({d.active_count} نشطة)</option>)}
            </Select>
          </Field>
        )}
        {branches && (
          <Field label="الفرع">
            <Select value={branchId} onChange={(e) => setBranch(e.target.value)}>
              <option value="">{target === 'in_transit' ? 'الفرع الوجهة تلقائياً' : 'الفرع الحالي / فرع الوجهة'}</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </Field>
        )}
        {target === 'failed_attempt' && (
          <Field label="سبب الفشل" required>
            <Select value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">اختر…</option>
              {FAILURE_REASONS.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
            </Select>
          </Field>
        )}
        {target === 'delivered' && <Field label="اسم المستلم الفعلي"><Input value={receivedBy} onChange={(e) => setReceivedBy(e.target.value)} placeholder={s.recipient_name} /></Field>}
        <Field label="ملاحظة"><Textarea rows={2} value={noteText} onChange={(e) => setNote(e.target.value)} /></Field>
        {can('shipments.force') && <Toggle checked={force} onChange={(v) => { setForce(v); setTo(''); }} label="تعديل إداري (تجاوز مسار الحالات)" hint="يُسجّل في سجل التدقيق — للاستخدام في تصحيح الأخطاء فقط" />}
      </div>
    </Modal>
  );
}

function EditModal({ open, s, onClose, onDone }: { open: boolean; s: any; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState<Record<string, any>>({});
  const v = (k: string) => (k in f ? f[k] : s[k] ?? '');
  const set = (k: string, val: any) => setF((x) => ({ ...x, [k]: val }));
  const { data: zones } = useApi<any[]>(open ? '/network/zones' : null);
  const { run, busy } = useAction();
  const pricingLocked = !['created', 'pickup_assigned', 'picked_up', 'at_hub', 'on_hold', 'failed_attempt'].includes(s.status) || !['pending', 'none'].includes(s.cod_status);
  return (
    <Modal open={open} onClose={() => { setF({}); onClose(); }} size="lg" title="تعديل بيانات الشحنة"
      footer={<Button loading={busy} disabled={!Object.keys(f).length} onClick={async () => { if (await run(() => patch(`/shipments/${s.id}`, f), 'تم حفظ التعديلات')) { setF({}); onDone(); } }}>حفظ التعديلات</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="اسم المستلم"><Input value={v('recipient_name')} onChange={(e) => set('recipient_name', e.target.value)} /></Field>
        <Field label="هاتف المستلم"><Input dir="ltr" value={v('recipient_phone')} onChange={(e) => set('recipient_phone', e.target.value)} /></Field>
        <Field label="هاتف بديل"><Input dir="ltr" value={v('recipient_phone2')} onChange={(e) => set('recipient_phone2', e.target.value)} /></Field>
        <Field label="المرجع"><Input value={v('reference')} onChange={(e) => set('reference', e.target.value)} /></Field>
        <Field label="المدينة" hint={pricingLocked ? 'لا يمكن تغييرها في هذه المرحلة' : 'يُعاد احتساب الرسوم'}>
          <Select disabled={pricingLocked} value={v('zone_id')} onChange={(e) => set('zone_id', Number(e.target.value))}>
            {zones?.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
          </Select>
        </Field>
        <Field label="الحي"><Input value={v('recipient_district')} onChange={(e) => set('recipient_district', e.target.value)} /></Field>
        <Field label="العنوان" className="sm:col-span-2"><Textarea rows={2} value={v('recipient_address')} onChange={(e) => set('recipient_address', e.target.value)} /></Field>
        <Field label="تعليمات التوصيل" className="sm:col-span-2"><Input value={v('delivery_instructions')} onChange={(e) => set('delivery_instructions', e.target.value)} /></Field>
        <Field label="طريقة الدفع">
          <Select disabled={pricingLocked} value={v('payment_type')} onChange={(e) => set('payment_type', e.target.value)}>
            {Object.entries(PAYMENT_TYPES).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
          </Select>
        </Field>
        <Field label="مبلغ التحصيل"><Input type="number" disabled={pricingLocked || v('payment_type') !== 'cod'} value={v('cod_amount')} onChange={(e) => set('cod_amount', Number(e.target.value))} /></Field>
        <Field label="الخدمة">
          <Select disabled={pricingLocked} value={v('service_type')} onChange={(e) => set('service_type', e.target.value)}>
            {Object.entries(SERVICE_TYPES).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
          </Select>
        </Field>
        <Field label="الوزن (كجم)"><Input type="number" step="0.1" disabled={pricingLocked} value={v('weight_kg')} onChange={(e) => set('weight_kg', Number(e.target.value))} /></Field>
        <Field label="الأولوية">
          <Select value={v('priority')} onChange={(e) => set('priority', e.target.value)}>
            <option value="normal">عادية</option><option value="high">مرتفعة</option><option value="urgent">عاجلة</option>
          </Select>
        </Field>
        <Field label="موعد التسليم المفضل"><Input type="date" value={v('scheduled_date')?.slice?.(0, 10) || ''} onChange={(e) => set('scheduled_date', e.target.value)} /></Field>
        <Field label="المحتوى"><Input value={v('content_desc')} onChange={(e) => set('content_desc', e.target.value)} /></Field>
        <Field label="عدد القطع"><Input type="number" value={v('pieces')} onChange={(e) => set('pieces', Number(e.target.value))} /></Field>
        <Field label="ملاحظات" className="sm:col-span-2"><Textarea rows={2} value={v('notes')} onChange={(e) => set('notes', e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
