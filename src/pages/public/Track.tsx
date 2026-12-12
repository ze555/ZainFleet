import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  BadgeCheck, CalendarDays, CheckCircle2, Clock, Headset, KeyRound, LocateFixed, Lock, MapPin, MessageCircle, PackageSearch, Phone, ShieldCheck, Star, Truck, Wallet,
} from 'lucide-react';
import { Brand } from '../../components/Brand';
import MapView, { type MapMarker } from '../../components/MapView';
import Timeline from '../../components/Timeline';
import { Button, Card, Field, Input, Loading, Modal, Select, StatusBadge, Textarea, cx, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { useInterval } from '../../lib/hooks';
import { date, dateTime, money, time } from '../../lib/format';
import { PAYMENT_TYPES, SERVICE_TYPES, TICKET_CATEGORIES } from '../../../shared/domain';

const STEPS = ['تم التسجيل', 'تم الاستلام', 'في مركز الفرز', 'مع المندوب', 'تم التسليم'];

export default function Track() {
  const { no } = useParams();
  const nav = useNavigate();
  const [input, setInput] = useState(no || '');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const tokenKey = `zf_track_${(no || '').toUpperCase()}`;
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem(tokenKey));

  const load = async (silent = false) => {
    if (!no) return;
    if (!silent) setLoading(true);
    try {
      const d = await api(`/public/track/${encodeURIComponent(no)}`, { headers: token ? { 'X-Track-Token': token } : {} });
      setData(d);
      setError(null);
    } catch (e: any) {
      setError(e.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    setToken(sessionStorage.getItem(`zf_track_${(no || '').toUpperCase()}`));
    setInput(no || '');
  }, [no]);
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [no, token]);
  useInterval(() => load(true), data && !['delivered', 'returned', 'cancelled'].includes(data.status) ? (data.status === 'out_for_delivery' ? 7000 : 30000) : null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (input.trim()) nav(`/track/${encodeURIComponent(input.trim().toUpperCase())}`);
  };

  const saveToken = (t: string) => {
    sessionStorage.setItem(tokenKey, t);
    setToken(t);
  };

  return (
    <div className="min-h-screen bg-surface" dir="rtl">
      <header className="bg-gradient-to-l from-ink-900 to-brand-900 pb-24 pt-5 text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4">
          <Link to="/"><Brand dark /></Link>
          <Link to="/login" className="rounded-xl px-3 py-2 text-sm text-white/80 hover:bg-white/10">دخول</Link>
        </div>
        <div className="mx-auto mt-8 max-w-5xl px-4">
          <h1 className="text-2xl font-bold md:text-3xl">تتبّع شحنتك</h1>
          <form onSubmit={submit} className="mt-4 flex max-w-2xl gap-2 rounded-2xl bg-white p-2 shadow-xl">
            <div className="relative flex-1">
              <PackageSearch className="pointer-events-none absolute right-3 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
              <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="رقم الشحنة" className="ltr h-11 w-full rounded-xl border-0 pr-11 text-right text-slate-800 focus:outline-none" />
            </div>
            <Button type="submit" size="lg">تتبّع</Button>
          </form>
        </div>
      </header>

      <main className="mx-auto -mt-16 max-w-5xl space-y-5 px-4 pb-16">
        {loading && <Card><Loading /></Card>}
        {!no && !loading && (
          <Card>
            <div className="py-10 text-center text-slate-500">
              <PackageSearch className="mx-auto mb-3 size-10 text-slate-300" />
              أدخل رقم الشحنة الموجود في رسالة الجوال أو على ملصق الطرد
            </div>
          </Card>
        )}
        {error && !loading && (
          <Card>
            <div className="py-10 text-center">
              <p className="text-lg font-semibold text-slate-800">{error}</p>
              <p className="mt-2 text-sm text-slate-500">تأكد من كتابة الرقم بشكل صحيح أو تواصل مع خدمة العملاء</p>
            </div>
          </Card>
        )}
        {data && !loading && <Result d={data} token={token} onVerified={saveToken} reload={() => load(true)} />}
      </main>
    </div>
  );
}

function Result({ d, token, onVerified, reload }: { d: any; token: string | null; onVerified: (t: string) => void; reload: () => void }) {
  const live = d.status === 'out_for_delivery' && d.driver?.location;
  const markers = useMemo<MapMarker[]>(() => {
    const m: MapMarker[] = [];
    if (d.driver?.location) m.push({ id: 'driver', kind: 'driver', lat: d.driver.location.lat, lng: d.driver.location.lng, label: d.driver.name, color: '#148478' });
    if (d.destination) m.push({ id: 'dest', kind: 'destination', lat: d.destination.lat, lng: d.destination.lng, color: '#f47230', popup: 'موقع التسليم' });
    return m;
  }, [d]);
  const step = d.step;
  return (
    <>
      <Card padded={false} className="overflow-hidden">
        <div className="p-5 md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs text-slate-500">رقم الشحنة</p>
              <p className="ltr num text-right text-2xl font-bold text-slate-900">{d.tracking_no}</p>
              <p className="mt-1 text-sm text-slate-500">من <span className="font-medium text-slate-700">{d.merchant_name}</span> إلى {d.recipient_name} — {d.recipient_city}</p>
            </div>
            <div className="text-left">
              <StatusBadge status={d.status} publicLabel />
              {d.status !== 'delivered' && d.expected_delivery && (
                <p className="mt-2 text-sm text-slate-500">
                  التسليم المتوقع: <span className="font-semibold text-slate-800">{date(d.scheduled_date || d.expected_delivery)}</span>
                </p>
              )}
              {d.status === 'delivered' && <p className="mt-2 text-sm text-emerald-700">سُلِّمت في {dateTime(d.delivered_at)}</p>}
            </div>
          </div>

          {step >= 0 ? (
            <div className="mt-8">
              <div className="relative flex justify-between">
                <div className="absolute right-4 left-4 top-4 h-1 rounded-full bg-slate-100" />
                <div className="absolute right-4 top-4 h-1 rounded-full bg-brand-500 transition-all" style={{ width: `calc(${(step / 4) * 100}% - ${step === 4 ? 32 : 16}px)` }} />
                {STEPS.map((s, i) => (
                  <div key={s} className="relative z-10 flex w-16 flex-col items-center text-center">
                    <span className={cx('flex size-9 items-center justify-center rounded-full ring-4 ring-white', i <= step ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-400')}>
                      {i < step || (i === 4 && step === 4) ? <CheckCircle2 className="size-5" /> : i === 3 ? <Truck className="size-4" /> : <span className="num text-sm font-bold">{i + 1}</span>}
                    </span>
                    <span className={cx('mt-2 text-[11px] leading-4 sm:text-xs', i <= step ? 'font-semibold text-slate-800' : 'text-slate-400')}>{s}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="mt-6 rounded-xl bg-orange-50 p-4 text-sm text-orange-800 ring-1 ring-orange-200">{d.status_label}</div>
          )}
          {d.status === 'failed_attempt' && d.last_failure_reason && (
            <div className="mt-5 rounded-xl bg-rose-50 p-4 text-sm text-rose-800 ring-1 ring-rose-200">
              تعذّر التسليم في المحاولة الأخيرة: <b>{d.last_failure_reason}</b>. يمكنك تحديث العنوان أو اختيار موعد مناسب من الأسفل.
            </div>
          )}
        </div>

        {live && (
          <div className="border-t border-slate-100">
            <div className="grid gap-0 md:grid-cols-3">
              <div className="md:col-span-2">
                <MapView markers={markers} className="h-80 w-full md:h-[22rem]" fitKey={d.tracking_no} />
              </div>
              <div className="space-y-4 p-5">
                <div className="rounded-2xl bg-brand-50 p-4 ring-1 ring-brand-200">
                  <p className="text-xs text-brand-700">الوصول المتوقع خلال</p>
                  <p className="num mt-1 text-3xl font-bold text-brand-800">{d.eta ? `${d.eta.minutes} دقيقة` : '—'}</p>
                  {d.eta && (
                    <p className="mt-1 text-xs text-brand-700">
                      {d.eta.km} كم • {d.eta.stops_before ? `${d.eta.stops_before} توصيلات قبلك` : 'أنت التوصيلة التالية 🎉'}
                    </p>
                  )}
                </div>
                <DriverCard driver={d.driver} />
                <p className="flex items-center gap-1.5 text-xs text-slate-400">
                  <span className="relative flex size-2"><span className="pulse-ring absolute inline-flex size-full rounded-full bg-emerald-400" /><span className="relative inline-flex size-2 rounded-full bg-emerald-500" /></span>
                  آخر تحديث للموقع {time(d.driver.location.seen_at)}
                </p>
              </div>
            </div>
          </div>
        )}
        {!live && d.driver && (
          <div className="border-t border-slate-100 p-5">
            <DriverCard driver={d.driver} />
          </div>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          <RecipientActions d={d} token={token} onVerified={onVerified} reload={reload} />
          <Card title="سجل الشحنة">
            <Timeline events={d.events} showActor={false} />
          </Card>
        </div>
        <div className="space-y-5 lg:col-span-2">
          <Card title="تفاصيل الشحنة">
            <dl className="divide-y divide-slate-100 text-sm">
              <Row k="نوع الخدمة" v={SERVICE_TYPES[d.service_type as keyof typeof SERVICE_TYPES]?.label} />
              <Row k="طريقة الدفع" v={PAYMENT_TYPES[d.payment_type as keyof typeof PAYMENT_TYPES]?.label} />
              {d.cod_amount > 0 && <Row k="المبلغ المطلوب عند الاستلام" v={<span className="num font-bold text-slate-900">{money(d.cod_amount)}</span>} />}
              <Row k="عدد القطع" v={d.pieces} />
              <Row k="الوزن" v={`${d.weight_kg} كجم`} />
              <Row k="المدينة" v={`${d.recipient_city}${d.recipient_district ? ` — ${d.recipient_district}` : ''}`} />
              {d.recipient_address && <Row k="العنوان" v={d.recipient_address} />}
              {d.current_branch && <Row k="الموقع الحالي" v={d.current_branch} />}
              {d.received_by && <Row k="المستلم" v={d.received_by} />}
            </dl>
          </Card>
          <Card>
            <div className="flex items-center gap-3">
              <div className="flex size-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><Headset className="size-5" /></div>
              <div className="flex-1">
                <p className="font-semibold text-slate-800">تحتاج مساعدة؟</p>
                <p className="text-sm text-slate-500">فريق {d.company.name} في خدمتك</p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <a href={`tel:${d.company.phone}`} className="flex items-center justify-center gap-2 rounded-xl bg-slate-100 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-200"><Phone className="size-4" /> اتصال</a>
              <a href={`https://wa.me/${d.company.whatsapp}?text=${encodeURIComponent(`استفسار عن الشحنة ${d.tracking_no}`)}`} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 rounded-xl bg-emerald-50 py-2.5 text-sm font-medium text-emerald-700 hover:bg-emerald-100"><MessageCircle className="size-4" /> واتساب</a>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

const Row = ({ k, v }: { k: string; v: any }) => (
  <div className="flex justify-between gap-4 py-2.5">
    <dt className="text-slate-500">{k}</dt>
    <dd className="text-left font-medium text-slate-800">{v ?? '—'}</dd>
  </div>
);

function DriverCard({ driver }: { driver: any }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex size-12 items-center justify-center rounded-full bg-slate-100 text-slate-600"><Truck className="size-6" /></div>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-slate-800">المندوب: {driver.name}</p>
        <p className="text-xs text-slate-500">{driver.vehicle} {driver.plate && `• ${driver.plate}`}</p>
      </div>
      {driver.phone && !driver.phone.includes('•') && (
        <a href={`tel:${driver.phone}`} className="flex size-10 items-center justify-center rounded-full bg-brand-600 text-white" aria-label="اتصال بالمندوب"><Phone className="size-4" /></a>
      )}
    </div>
  );
}

function RecipientActions({ d, token, onVerified, reload }: { d: any; token: string | null; onVerified: (t: string) => void; reload: () => void }) {
  const { toast, confirm } = useToast();
  const [last4, setLast4] = useState('');
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<null | 'update' | 'ticket'>(null);
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const call = async (path: string, body: any, ok: string) => {
    setBusy(true);
    try {
      await api(`/public/track/${d.tracking_no}/${path}`, { method: 'POST', body, headers: { 'X-Track-Token': token || '' } });
      toast(ok);
      setModal(null);
      reload();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!d.verified) {
    if (['delivered', 'returned', 'cancelled'].includes(d.status) && d.rating) return null;
    return (
      <Card>
        <div className="flex items-start gap-3">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700"><Lock className="size-5" /></div>
          <div className="flex-1">
            <p className="font-semibold text-slate-800">هل أنت المستلم؟</p>
            <p className="mt-1 text-sm text-slate-500">أدخل آخر 4 أرقام من جوالك لعرض رمز الاستلام، تأكيد الاستلام، تعديل العنوان أو الموعد، وتقييم الخدمة.</p>
            <form
              className="mt-3 flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                try {
                  const r = await api(`/public/track/${d.tracking_no}/verify`, { method: 'POST', body: { phone_last4: last4 } });
                  onVerified(r.token);
                  toast('تم التحقق بنجاح');
                } catch (e: any) {
                  toast(e.message, 'error');
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Input value={last4} onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="• • • •" className="ltr num w-32 text-center text-lg tracking-[0.5em]" />
              <Button type="submit" loading={busy} disabled={last4.length !== 4} icon={<ShieldCheck className="size-4" />}>تحقق</Button>
            </form>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card title={<span className="flex items-center gap-2"><BadgeCheck className="size-5 text-emerald-600" /> مرحباً {d.recipient_name.split(' ')[0]}</span>}>
      <div className="space-y-4">
        {d.otp && (
          <div className="flex items-center justify-between rounded-2xl bg-ink-900 p-4 text-white">
            <div>
              <p className="flex items-center gap-1.5 text-xs text-white/60"><KeyRound className="size-3.5" /> رمز الاستلام — أعطه للمندوب عند التسليم فقط</p>
              <p className="num mt-1 text-4xl font-bold tracking-[0.3em]">{d.otp}</p>
            </div>
            {d.cod_amount > 0 && (
              <div className="text-left">
                <p className="flex items-center gap-1 text-xs text-white/60"><Wallet className="size-3.5" /> جهّز المبلغ</p>
                <p className="num text-xl font-bold text-amber-300">{money(d.cod_amount)}</p>
              </div>
            )}
          </div>
        )}
        <div className="grid gap-2 sm:grid-cols-3">
          {d.can_confirm && (
            <Button
              variant="success"
              loading={busy}
              icon={<CheckCircle2 className="size-4" />}
              onClick={async () => {
                if (!(await confirm({ title: 'تأكيد استلام الشحنة', body: 'هل استلمت الشحنة من المندوب فعلاً؟ لا يمكن التراجع عن هذا الإجراء.', confirmText: 'نعم، استلمتها' }))) return;
                const pos = await getPosition();
                call('confirm', { lat: pos?.lat, lng: pos?.lng }, 'شكراً لك! تم تأكيد الاستلام');
              }}
            >
              استلمت الشحنة
            </Button>
          )}
          {d.can_update && (
            <Button variant="secondary" icon={<CalendarDays className="size-4" />} onClick={() => setModal('update')}>
              تعديل الموعد / العنوان
            </Button>
          )}
          <Button variant="secondary" icon={<Headset className="size-4" />} onClick={() => setModal('ticket')}>
            تقديم شكوى / استفسار
          </Button>
        </div>
        {d.can_rate && (
          <div className="rounded-2xl bg-amber-50/60 p-4 ring-1 ring-amber-200">
            <p className="font-semibold text-slate-800">كيف كانت تجربتك؟</p>
            <div className="mt-2 flex gap-1" dir="ltr">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} onClick={() => setRating(n)} aria-label={`${n} نجوم`}>
                  <Star className={cx('size-8', n <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300')} />
                </button>
              ))}
            </div>
            <Textarea className="mt-3" placeholder="ملاحظاتك (اختياري)" value={feedback} onChange={(e) => setFeedback(e.target.value)} />
            <Button className="mt-3" disabled={!rating} loading={busy} onClick={() => call('rate', { rating, feedback }, 'شكراً لتقييمك!')}>إرسال التقييم</Button>
          </div>
        )}
        {d.rating && <p className="flex items-center gap-1 text-sm text-slate-500">تقييمك: {Array.from({ length: d.rating }).map((_, i) => <Star key={i} className="size-4 fill-amber-400 text-amber-400" />)}</p>}
      </div>
      <UpdateModal open={modal === 'update'} onClose={() => setModal(null)} d={d} busy={busy} onSubmit={(b) => call('update', b, 'تم تحديث بيانات التوصيل وإبلاغ المندوب')} />
      <TicketModal open={modal === 'ticket'} onClose={() => setModal(null)} busy={busy} onSubmit={(b) => call('ticket', b, 'تم استلام طلبك وسيتواصل معك فريق الدعم')} />
    </Card>
  );
}

function getPosition(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), () => resolve(null), { timeout: 6000, enableHighAccuracy: true });
  });
}

function UpdateModal({ open, onClose, d, busy, onSubmit }: { open: boolean; onClose: () => void; d: any; busy: boolean; onSubmit: (b: any) => void }) {
  const [f, setF] = useState({ delivery_instructions: d.delivery_instructions || '', scheduled_date: '', recipient_address: '' });
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title="تعديل بيانات التوصيل" footer={<Button loading={busy} onClick={() => onSubmit({ ...f, lat: loc?.lat, lng: loc?.lng })}>حفظ التعديلات</Button>}>
      <div className="space-y-4">
        <Field label="الموعد المفضل للتسليم">
          <Input type="date" min={new Date().toISOString().slice(0, 10)} value={f.scheduled_date} onChange={(e) => setF({ ...f, scheduled_date: e.target.value })} />
        </Field>
        <Field label="تعليمات للمندوب" hint="مثال: الاتصال قبل الوصول، التسليم للحارس">
          <Textarea value={f.delivery_instructions} onChange={(e) => setF({ ...f, delivery_instructions: e.target.value })} />
        </Field>
        <Field label="تصحيح العنوان (اختياري)">
          <Input value={f.recipient_address} onChange={(e) => setF({ ...f, recipient_address: e.target.value })} placeholder="الحي، الشارع، رقم المبنى" />
        </Field>
        <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3">
          <span className="flex items-center gap-2 text-sm text-slate-600"><MapPin className="size-4 text-brand-600" /> {loc ? 'تم تحديد موقعك بدقة ✔' : 'شارك موقعك الحالي لتسهيل الوصول'}</span>
          <Button
            size="sm"
            variant="outline"
            loading={locating}
            icon={<LocateFixed className="size-4" />}
            onClick={async () => {
              setLocating(true);
              setLoc(await getPosition());
              setLocating(false);
            }}
          >
            موقعي
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function TicketModal({ open, onClose, busy, onSubmit }: { open: boolean; onClose: () => void; busy: boolean; onSubmit: (b: any) => void }) {
  const [f, setF] = useState({ category: 'delay', body: '' });
  return (
    <Modal open={open} onClose={onClose} title="تقديم شكوى أو استفسار" footer={<Button loading={busy} disabled={!f.body.trim()} onClick={() => onSubmit(f)}>إرسال</Button>}>
      <div className="space-y-4">
        <Field label="نوع الطلب">
          <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            {Object.entries(TICKET_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="التفاصيل" required>
          <Textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="اكتب تفاصيل طلبك" />
        </Field>
        <p className="flex items-center gap-1.5 text-xs text-slate-500"><Clock className="size-3.5" /> نرد عادةً خلال ساعات العمل في أقل من ساعتين</p>
      </div>
    </Modal>
  );
}
