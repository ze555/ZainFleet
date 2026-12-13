import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, Calculator, Clock, Headset, MapPin, Navigation, PackageSearch, Phone, ShieldCheck, Store, Timer, Truck, Wallet, Zap } from 'lucide-react';
import { Brand } from '../../components/Brand';
import { Button, Field, Input, Select, cx } from '../../components/ui';
import { useCompany } from '../../lib/company';
import { post } from '../../lib/api';
import { money, num } from '../../lib/format';
import { SERVICE_TYPES } from '../../../shared/domain';

export default function Landing() {
  const { info } = useCompany();
  const nav = useNavigate();
  const [no, setNo] = useState('');
  const c = info?.company;

  const track = (e: FormEvent) => {
    e.preventDefault();
    if (no.trim()) nav(`/track/${encodeURIComponent(no.trim())}`);
  };

  return (
    <div className="min-h-screen bg-white" dir="rtl">
      {/* nav */}
      <header className="absolute inset-x-0 top-0 z-20">
        <div className="mx-auto flex h-20 max-w-7xl items-center justify-between px-5">
          <Brand dark />
          <nav className="hidden items-center gap-7 text-sm text-white/80 md:flex">
            <a href="#services" className="hover:text-white">خدماتنا</a>
            <a href="#pricing" className="hover:text-white">احسب السعر</a>
            <a href="#merchants" className="hover:text-white">للمتاجر</a>
            <a href="#branches" className="hover:text-white">فروعنا</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link to="/track" className="hidden rounded-xl px-4 py-2 text-sm font-medium text-white/90 hover:bg-white/10 sm:block">تتبع شحنة</Link>
            <Button to="/login" variant="secondary" size="md">تسجيل الدخول</Button>
          </div>
        </div>
      </header>

      {/* hero */}
      <section className="relative overflow-hidden bg-gradient-to-bl from-ink-900 via-[#0c3b3d] to-brand-800 pb-24 pt-28 text-white sm:pb-28 sm:pt-36">
        <div className="pointer-events-none absolute -left-40 top-10 size-[38rem] rounded-full bg-brand-400/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 right-0 size-[30rem] rounded-full bg-amber-300/10 blur-3xl" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-5 lg:grid-cols-2">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-brand-100 ring-1 ring-white/15">
              <Zap className="size-3.5 text-amber-300" /> تتبع مباشر للمندوب على الخريطة
            </span>
            <h1 className="mt-5 text-4xl font-bold leading-[1.25] md:text-5xl">
              {c?.tagline || 'شحنتك في أمان… من الباب إلى الباب'}
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-8 text-white/70">
              توصيل سريع وموثوق داخل المدن وبينها، مع تتبع لحظي لموقع المندوب، تحصيل عند الاستلام، وتسويات أسبوعية شفافة للمتاجر.
            </p>
            <form onSubmit={track} className="mt-8 flex max-w-xl flex-col gap-2 rounded-2xl bg-white p-2 shadow-2xl shadow-black/20 sm:flex-row">
              <div className="relative flex-1">
                <PackageSearch className="pointer-events-none absolute right-3 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
                <input
                  value={no}
                  onChange={(e) => setNo(e.target.value)}
                  placeholder="أدخل رقم الشحنة مثل ZF260000123"
                  className="ltr h-12 w-full rounded-xl border-0 bg-transparent pr-11 pl-3 text-right text-base text-slate-800 placeholder:text-slate-400 focus:outline-none"
                />
              </div>
              <Button type="submit" size="lg" icon={<Navigation className="size-4" />}>تتبّع الآن</Button>
            </form>
            <div className="mt-8 flex flex-wrap gap-8 text-sm">
              <div>
                <div className="num text-2xl font-bold text-white">{num(info?.stats.delivered)}+</div>
                <div className="text-white/60">شحنة تم تسليمها</div>
              </div>
              <div>
                <div className="num text-2xl font-bold text-white">{info?.zones.length || 0}</div>
                <div className="text-white/60">مدينة ومنطقة تغطية</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-white">24/7</div>
                <div className="text-white/60">تتبع ومتابعة</div>
              </div>
            </div>
          </div>
          <HeroVisual />
        </div>
      </section>

      {/* features */}
      <section id="services" className="relative z-10 mx-auto -mt-16 max-w-7xl px-5">
        <div className="grid gap-4 md:grid-cols-3">
          {[
            { icon: Timer, title: 'توصيل في نفس اليوم', body: 'داخل المدينة للطلبات قبل الساعة 12 ظهراً، مع إشعارات فورية للمستلم.' },
            { icon: Wallet, title: 'الدفع عند الاستلام', body: 'نحصّل المبالغ نيابةً عنك ونحوّلها بتسويات دورية مع كشف تفصيلي.' },
            { icon: ShieldCheck, title: 'إثبات تسليم موثّق', body: 'رمز استلام OTP، توقيع إلكتروني وصورة توثّق كل عملية تسليم.' },
          ].map((f) => (
            <div key={f.title} className="rounded-2xl bg-white p-6 shadow-xl shadow-slate-900/5 ring-1 ring-slate-200/70">
              <div className="flex size-12 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <f.icon className="size-6" />
              </div>
              <h3 className="mt-4 text-lg font-semibold text-slate-900">{f.title}</h3>
              <p className="mt-2 text-sm leading-7 text-slate-600">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* how it works */}
      <section className="mx-auto max-w-7xl px-5 py-20">
        <h2 className="text-center text-3xl font-bold text-slate-900">كيف تعمل الخدمة؟</h2>
        <p className="mt-3 text-center text-slate-500">رحلة شحنتك واضحة في كل خطوة</p>
        <div className="mt-12 grid gap-6 md:grid-cols-4">
          {[
            { icon: Store, t: 'إنشاء الشحنة', d: 'من بوابة المتجر أو عبر الربط البرمجي API أو رفع ملف Excel.' },
            { icon: Truck, t: 'الاستلام والفرز', d: 'يستلم المندوب الشحنة وتُفرز في المستودع خلال ساعات.' },
            { icon: Navigation, t: 'التوصيل المباشر', d: 'يتابع المستلم موقع المندوب لحظياً والوقت المتوقع للوصول.' },
            { icon: BadgeCheck, t: 'التسليم والتسوية', d: 'تأكيد الاستلام برمز OTP، ثم تحويل المبالغ للمتجر.' },
          ].map((s, i) => (
            <div key={s.t} className="relative rounded-2xl bg-surface p-6 ring-1 ring-slate-200/60">
              <span className="num absolute left-5 top-5 text-4xl font-bold text-slate-200">0{i + 1}</span>
              <s.icon className="size-7 text-brand-600" />
              <h3 className="mt-4 font-semibold text-slate-900">{s.t}</h3>
              <p className="mt-2 text-sm leading-7 text-slate-600">{s.d}</p>
            </div>
          ))}
        </div>
      </section>

      <PriceCalculator />

      {/* merchants CTA */}
      <section id="merchants" className="mx-auto max-w-7xl px-5 py-20">
        <div className="grid items-center gap-10 overflow-hidden rounded-3xl bg-ink-900 p-8 text-white md:grid-cols-2 md:p-12">
          <div>
            <h2 className="text-3xl font-bold">هل لديك متجر إلكتروني؟</h2>
            <p className="mt-4 leading-8 text-white/70">
              افتح حساب أعمال واحصل على بوابة خاصة لإدارة شحناتك، طلب الاستلام من مستودعك، متابعة مبالغ التحصيل، وتسويات أسبوعية. اربط متجرك عبر واجهة API خلال دقائق.
            </p>
            <ul className="mt-6 space-y-2 text-sm text-white/80">
              {['أسعار تفضيلية حسب حجم الشحنات', 'لوحة تحكم وتقارير لحظية', 'رفع آلاف الشحنات دفعة واحدة', 'دعم فني مخصص'].map((x) => (
                <li key={x} className="flex items-center gap-2">
                  <BadgeCheck className="size-4 text-brand-300" /> {x}
                </li>
              ))}
            </ul>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button to="/login" size="lg" icon={<ArrowLeft className="size-4" />}>دخول بوابة المتاجر</Button>
              {c?.whatsapp && (
                <a href={`https://wa.me/${c.whatsapp}`} target="_blank" rel="noreferrer" className="inline-flex h-12 items-center gap-2 rounded-xl px-6 text-white ring-1 ring-white/25 hover:bg-white/10">
                  <Headset className="size-4" /> تواصل مع المبيعات
                </a>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[
              { k: 'نسبة التسليم الناجح', v: '96%' },
              { k: 'متوسط زمن التوصيل', v: '< 24 س' },
              { k: 'تسوية المبالغ', v: 'أسبوعية' },
              { k: 'المدن المغطاة', v: `${info?.zones.length || 0}+` },
            ].map((s) => (
              <div key={s.k} className="rounded-2xl bg-white/6 p-5 ring-1 ring-white/10">
                <div className="num text-3xl font-bold text-brand-300">{s.v}</div>
                <div className="mt-1 text-sm text-white/60">{s.k}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* branches */}
      <section id="branches" className="bg-surface py-20">
        <div className="mx-auto max-w-7xl px-5">
          <h2 className="text-3xl font-bold text-slate-900">فروعنا ومراكز الفرز</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {info?.branches.map((b) => (
              <div key={b.name} className="rounded-2xl bg-white p-5 ring-1 ring-slate-200/70">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-slate-900">{b.name}</h3>
                  {b.type === 'hub' && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-700 ring-1 ring-amber-200">مركز رئيسي</span>}
                </div>
                <p className="mt-2 flex items-start gap-2 text-sm text-slate-600">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-brand-600" /> {b.address}
                </p>
                {b.phone && (
                  <p className="mt-1 flex items-center gap-2 text-sm text-slate-600">
                    <Phone className="size-4 text-brand-600" /> <span className="ltr">{b.phone}</span>
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="bg-ink-900 py-10 text-white/70">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-5 md:flex-row md:items-center">
          <Brand dark />
          <div className="flex flex-wrap gap-6 text-sm">
            <span className="flex items-center gap-2"><Phone className="size-4" /> <span className="ltr">{c?.phone}</span></span>
            <span className="flex items-center gap-2"><Clock className="size-4" /> {c?.working_hours}</span>
            <span className="flex items-center gap-2"><MapPin className="size-4" /> {c?.address}</span>
          </div>
          <p className="text-xs text-white/40">© {new Date().getFullYear()} {c?.name}</p>
        </div>
      </footer>
    </div>
  );
}

function HeroVisual() {
  return (
    <div className="relative hidden lg:block">
      <div className="rounded-3xl bg-white/8 p-5 ring-1 ring-white/15 backdrop-blur">
        <div className="rounded-2xl bg-white p-5 text-slate-800 shadow-2xl">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">رقم الشحنة</p>
              <p className="ltr num font-bold">ZF2600004821</p>
            </div>
            <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-medium text-teal-700 ring-1 ring-teal-200">مع المندوب في الطريق إليك</span>
          </div>
          <div className="relative mt-5 h-48 overflow-hidden rounded-xl bg-[#e8eef2]">
            <svg viewBox="0 0 400 190" className="absolute inset-0 size-full">
              <path d="M0 140 C80 120 120 160 200 120 S320 60 400 80" stroke="#fff" strokeWidth="14" fill="none" />
              <path d="M60 0 L90 190 M250 0 L230 190 M0 60 L400 40" stroke="#fff" strokeWidth="9" fill="none" />
              <path d="M40 150 C100 130 140 150 200 122 S300 78 340 70" stroke="#148478" strokeWidth="4" strokeDasharray="8 8" fill="none" />
              <circle cx="340" cy="70" r="10" fill="#f47230" stroke="#fff" strokeWidth="4" />
            </svg>
            <div className="absolute left-[46%] top-[54%] flex size-10 items-center justify-center rounded-full border-4 border-white bg-brand-600 text-white shadow-lg">
              <Truck className="size-5" />
              <span className="pulse-ring absolute inset-0 rounded-full bg-brand-500/40" />
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3 text-center text-xs">
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-slate-500">الوصول خلال</p><p className="num mt-1 text-lg font-bold text-brand-700">12 د</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-slate-500">المسافة</p><p className="num mt-1 text-lg font-bold">3.4 كم</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-slate-500">رمز الاستلام</p><p className="num mt-1 text-lg font-bold">••••</p></div>
          </div>
        </div>
      </div>
    </div>
  );
}

function PriceCalculator() {
  const { info } = useCompany();
  const [form, setForm] = useState({ zone_id: '', weight_kg: '1', service_type: 'standard', cod_amount: '' });
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const calc = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      setRes(await post('/public/quote', form));
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section id="pricing" className="bg-gradient-to-b from-white to-surface py-16">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 lg:grid-cols-2">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700 ring-1 ring-brand-200">
            <Calculator className="size-3.5" /> حاسبة الأسعار
          </span>
          <h2 className="mt-4 text-3xl font-bold text-slate-900">اعرف تكلفة شحنتك خلال ثوانٍ</h2>
          <p className="mt-3 leading-8 text-slate-600">أسعار واضحة بالدينار الليبي بدون رسوم خفية، ويحصل عملاء الأعمال على خصومات حسب الحجم.</p>
          <div className="mt-6 grid grid-cols-3 gap-3">
            {Object.entries(SERVICE_TYPES).map(([k, v]) => (
              <div key={k} className={cx('rounded-2xl p-4 ring-1', form.service_type === k ? 'bg-brand-50 ring-brand-300' : 'bg-white ring-slate-200')}>
                <p className="font-semibold text-slate-800">{v.label}</p>
                <p className="mt-1 text-xs text-slate-500">{v.desc}</p>
              </div>
            ))}
          </div>
        </div>
        <form onSubmit={calc} className="rounded-3xl bg-white p-6 shadow-xl shadow-slate-900/5 ring-1 ring-slate-200/70">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="مدينة الوجهة" required className="sm:col-span-2">
              <Select value={form.zone_id} onChange={(e) => setForm({ ...form, zone_id: e.target.value })} required>
                <option value="">اختر المدينة</option>
                {info?.zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
              </Select>
            </Field>
            <Field label="الوزن (كجم)">
              <Input type="number" min="0.1" step="0.1" value={form.weight_kg} onChange={(e) => setForm({ ...form, weight_kg: e.target.value })} />
            </Field>
            <Field label="نوع الخدمة">
              <Select value={form.service_type} onChange={(e) => setForm({ ...form, service_type: e.target.value })}>
                {Object.entries(SERVICE_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </Select>
            </Field>
            <Field label="مبلغ التحصيل عند الاستلام (اختياري)" className="sm:col-span-2">
              <Input type="number" min="0" value={form.cod_amount} onChange={(e) => setForm({ ...form, cod_amount: e.target.value })} placeholder="0" />
            </Field>
          </div>
          <Button type="submit" loading={busy} className="mt-5 w-full" size="lg">احسب السعر</Button>
          {err && <p className="mt-3 text-sm text-rose-600">{err}</p>}
          {res && (
            <div className="fade-up mt-5 rounded-2xl bg-surface p-4">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">{Number(res.vat) > 0 ? 'الإجمالي شامل الضريبة' : 'الإجمالي'}</span>
                <span className="num text-2xl font-bold text-brand-700">{money(res.total)}</span>
              </div>
              <div className="mt-3 space-y-1 text-sm text-slate-500">
                <div className="flex justify-between"><span>رسوم الشحن</span><span className="num">{money(res.shipping)}</span></div>
                {res.codFee > 0 && <div className="flex justify-between"><span>رسوم التحصيل</span><span className="num">{money(res.codFee)}</span></div>}
                {Number(res.vat) > 0 && <div className="flex justify-between"><span>الضريبة</span><span className="num">{money(res.vat)}</span></div>}
                <div className="flex justify-between"><span>مدة التوصيل المتوقعة</span><span>{res.slaDays === 0 ? 'نفس اليوم' : `${res.slaDays} يوم عمل`}</span></div>
              </div>
            </div>
          )}
        </form>
      </div>
    </section>
  );
}
