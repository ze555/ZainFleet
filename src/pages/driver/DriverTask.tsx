import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Camera, CheckCircle2, KeyRound, MapPin, MessageCircle, Navigation, PackageCheck, PenLine, Phone, RotateCcw, XCircle } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { post } from '../../lib/api';
import { dateTime, mapsHref, money, telHref, waHref } from '../../lib/format';
import { FAILURE_REASONS, PAYMENT_TYPES } from '../../../shared/domain';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, StatusBadge, Textarea, cx, useAction } from '../../components/ui';
import SignaturePad, { compressImage } from '../../components/SignaturePad';
import { useCompany } from '../../lib/company';
import { currentPosition } from './geo';

export default function DriverTask() {
  const { id } = useParams();
  const nav = useNavigate();
  const { info } = useCompany();
  const { data: s, error, loading, reload } = useApi<any>(`/driver/shipments/${id}`);
  const [deliverOpen, setDeliverOpen] = useState(false);
  const [failOpen, setFailOpen] = useState(false);
  const { run, busy } = useAction();
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !s) return <Loading />;
  const pickup = s.status === 'pickup_assigned';
  const phone = pickup ? s.sender_phone : s.recipient_phone;
  const lat = pickup ? s.sender_lat : s.recipient_lat;
  const lng = pickup ? s.sender_lng : s.recipient_lng;
  const msg = `مرحباً، معك مندوب ${info?.company.name || ''} بخصوص شحنتك ${s.tracking_no}، أنا في الطريق إليك.`;

  return (
    <div className="space-y-4 pb-28">
      <button onClick={() => nav('/driver')} className="flex items-center gap-1 text-sm text-slate-500"><ArrowRight className="size-4" />المهام</button>
      <Card>
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="ltr num text-right text-xs text-slate-400">{s.tracking_no}</p>
            <h1 className="text-xl font-bold text-slate-900">{pickup ? s.sender_name : s.recipient_name}</h1>
            {s.merchant_id && !pickup && <p className="text-xs text-slate-500">من: {s.sender_name}</p>}
          </div>
          <StatusBadge status={s.status} />
        </div>
        <div className="mt-4 flex items-start gap-2 text-sm text-slate-700">
          <MapPin className="mt-0.5 size-4 shrink-0 text-brand-600" />
          <span>{pickup ? `${s.sender_city || ''} — ${s.sender_address}` : `${s.recipient_city}، ${s.recipient_district || ''} — ${s.recipient_address}`}</span>
        </div>
        {s.delivery_instructions && !pickup && <p className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{s.delivery_instructions}</p>}
        <div className="mt-4 grid grid-cols-3 gap-2">
          <a href={mapsHref(lat, lng, pickup ? s.sender_address : s.recipient_address)} target="_blank" rel="noreferrer" className="flex flex-col items-center gap-1 rounded-2xl bg-brand-600 py-3 text-xs font-semibold text-white"><Navigation className="size-5" />الملاحة</a>
          <a href={telHref(phone)} className="flex flex-col items-center gap-1 rounded-2xl bg-slate-100 py-3 text-xs font-semibold text-slate-700"><Phone className="size-5" />اتصال</a>
          <a href={waHref(phone, msg)} target="_blank" rel="noreferrer" className="flex flex-col items-center gap-1 rounded-2xl bg-emerald-50 py-3 text-xs font-semibold text-emerald-700"><MessageCircle className="size-5" />واتساب</a>
        </div>
        {s.recipient_phone2 && !pickup && <p className="mt-2 text-xs text-slate-500">جوال بديل: <a href={telHref(s.recipient_phone2)} className="ltr num text-brand-700">{s.recipient_phone2}</a></p>}
      </Card>

      <Card>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-xs text-slate-500">الدفع</dt><dd className="font-semibold">{PAYMENT_TYPES[s.payment_type as keyof typeof PAYMENT_TYPES].label}</dd></div>
          <div><dt className="text-xs text-slate-500">مبلغ التحصيل</dt><dd className={cx('num text-lg font-bold', s.cod_amount > 0 ? 'text-amber-600' : 'text-slate-400')}>{s.cod_amount > 0 ? money(s.cod_amount) : 'لا يوجد'}</dd></div>
          <div><dt className="text-xs text-slate-500">القطع / الوزن</dt><dd>{s.pieces} • {s.weight_kg} كجم {s.fragile && <Badge tone="amber">قابل للكسر</Badge>}</dd></div>
          <div><dt className="text-xs text-slate-500">المحاولات</dt><dd>{s.attempts} من {s.max_attempts}</dd></div>
          {s.content_desc && <div className="col-span-2"><dt className="text-xs text-slate-500">المحتوى</dt><dd>{s.content_desc}</dd></div>}
        </dl>
      </Card>

      <Card title="السجل">
        <ol className="space-y-2 text-sm">
          {[...s.events].reverse().slice(0, 6).map((e: any, i: number) => (
            <li key={i} className="flex justify-between gap-3"><span className="text-slate-700">{e.title}{e.description && <span className="text-xs text-slate-400"> — {e.description}</span>}</span><span className="shrink-0 text-xs text-slate-400">{dateTime(e.created_at)}</span></li>
          ))}
        </ol>
      </Card>

      <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-20 border-t border-slate-200 bg-white/95 p-3 backdrop-blur">
        <div className="mx-auto flex max-w-xl gap-2">
          {pickup && <Button size="lg" className="flex-1" icon={<PackageCheck className="size-5" />} loading={busy} onClick={async () => { const pos = await currentPosition(); if (await run(() => post(`/driver/shipments/${s.id}/pickup`, pos), 'تم تأكيد الاستلام من المرسل')) nav('/driver'); }}>تم الاستلام من المرسل</Button>}
          {s.status === 'out_for_delivery' && (
            <>
              <Button size="lg" variant="success" className="flex-1" icon={<CheckCircle2 className="size-5" />} onClick={() => setDeliverOpen(true)}>تم التسليم</Button>
              <Button size="lg" variant="secondary" icon={<XCircle className="size-5 text-rose-600" />} onClick={() => setFailOpen(true)}>تعذّر</Button>
            </>
          )}
          {s.status === 'failed_attempt' && s.attempts < s.max_attempts && s.run_id && (
            <Button size="lg" className="flex-1" icon={<RotateCcw className="size-5" />} loading={busy} onClick={async () => { if (await run(() => post(`/driver/shipments/${s.id}/retry`), 'أُعيدت الشحنة لقائمة التسليم')) reload(); }}>إعادة المحاولة الآن</Button>
          )}
        </div>
      </div>

      <DeliverModal open={deliverOpen} s={s} onClose={() => setDeliverOpen(false)} onDone={() => nav('/driver')} />
      <FailModal open={failOpen} s={s} onClose={() => setFailOpen(false)} onDone={() => nav('/driver')} />
    </div>
  );
}

function DeliverModal({ open, s, onClose, onDone }: { open: boolean; s: any; onClose: () => void; onDone: () => void }) {
  const [method, setMethod] = useState<'otp' | 'signature' | 'photo'>('otp');
  const [otp, setOtp] = useState('');
  const [signature, setSignature] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [receivedBy, setReceivedBy] = useState('');
  const [cod, setCod] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { run, busy } = useAction();
  const ready = (method === 'otp' ? otp.length >= 4 : method === 'signature' ? !!signature : !!photo) && (s.cod_amount <= 0 || cod);
  const methods = [
    { v: 'otp' as const, label: 'رمز التحقق', icon: KeyRound },
    { v: 'signature' as const, label: 'توقيع', icon: PenLine },
    { v: 'photo' as const, label: 'صورة', icon: Camera },
  ];
  return (
    <Modal open={open} onClose={onClose} title="إثبات التسليم" footer={<Button size="lg" variant="success" className="w-full" loading={busy} disabled={!ready} onClick={async () => {
      const pos = await currentPosition();
      const r = await run(() => post(`/driver/shipments/${s.id}/deliver`, { method, otp: method === 'otp' ? otp : undefined, signature: method === 'signature' ? signature : undefined, photo: method === 'photo' ? photo : undefined, received_by: receivedBy || undefined, cod_confirmed: cod, ...pos }), 'تم التسليم بنجاح 🎉');
      if (r) onDone();
    }}>تأكيد التسليم</Button>}>
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          {methods.map((m) => (
            <button key={m.v} onClick={() => setMethod(m.v)} className={cx('flex flex-col items-center gap-1 rounded-2xl border p-3 text-xs font-semibold', method === m.v ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-600')}><m.icon className="size-5" />{m.label}</button>
          ))}
        </div>
        {method === 'otp' && (
          <Field label="اطلب من المستلم رمز التحقق المرسل إلى جواله" hint="يظهر الرمز أيضاً للمستلم في صفحة التتبع بعد التحقق من رقمه">
            <Input inputMode="numeric" dir="ltr" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} className="text-center text-2xl font-bold tracking-[0.5em]" placeholder="••••" />
          </Field>
        )}
        {method === 'signature' && <Field label="توقيع المستلم"><SignaturePad onChange={setSignature} /></Field>}
        {method === 'photo' && (
          <Field label="صورة الشحنة عند الباب / مع المستلم">
            {photo ? <img src={photo} alt="" className="max-h-56 w-full rounded-xl object-cover" /> : null}
            <Button variant="secondary" className="mt-2 w-full" icon={<Camera className="size-4" />} onClick={() => fileRef.current?.click()}>{photo ? 'إعادة التصوير' : 'التقاط صورة'}</Button>
            <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setPhoto(await compressImage(f)); }} />
          </Field>
        )}
        <Field label="اسم المستلم الفعلي"><Input value={receivedBy} onChange={(e) => setReceivedBy(e.target.value)} placeholder={s.recipient_name} /></Field>
        {s.cod_amount > 0 && (
          <label className={cx('flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-4', cod ? 'border-emerald-500 bg-emerald-50' : 'border-amber-300 bg-amber-50')}>
            <input type="checkbox" checked={cod} onChange={(e) => setCod(e.target.checked)} className="size-5 accent-emerald-600" />
            <span className="text-sm">استلمت مبلغ التحصيل كاملاً: <b className="num text-lg">{money(s.cod_amount)}</b></span>
          </label>
        )}
      </div>
    </Modal>
  );
}

function FailModal({ open, s, onClose, onDone }: { open: boolean; s: any; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const { run, busy } = useAction();
  return (
    <Modal open={open} onClose={onClose} title="تعذّر التسليم" footer={<Button size="lg" variant="danger" className="w-full" loading={busy} disabled={!reason} onClick={async () => {
      const pos = await currentPosition();
      if (await run(() => post(`/driver/shipments/${s.id}/fail`, { reason, note: note || undefined, ...pos }), 'تم تسجيل المحاولة وإبلاغ المستلم')) onDone();
    }}>تسجيل المحاولة الفاشلة</Button>}>
      <div className="space-y-2">
        {FAILURE_REASONS.map((r) => (
          <button key={r.code} onClick={() => setReason(r.code)} className={cx('w-full rounded-xl border px-4 py-3 text-start text-sm', reason === r.code ? 'border-rose-400 bg-rose-50 font-semibold text-rose-800' : 'border-slate-200 text-slate-700')}>{r.label}</button>
        ))}
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة (اختياري)" className="mt-2" />
        <p className="text-xs text-slate-500">المحاولة {s.attempts + 1} من {s.max_attempts}. سيصل للمستلم رابط لتحديث العنوان أو الموعد.</p>
      </div>
    </Modal>
  );
}
