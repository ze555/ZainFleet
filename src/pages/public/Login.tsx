import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, LogIn, Mail, Lock, PackageSearch, Sparkles } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useCompany } from '../../lib/company';
import { Brand } from '../../components/Brand';
import { Button, Field, Input } from '../../components/ui';
import { ROLES } from '../../../shared/domain';

const DEMO = [
  { role: 'مدير النظام', email: 'admin@zainfleet.demo', pass: 'Admin@123' },
  { role: 'مدير العمليات', email: 'ops@zainfleet.demo', pass: 'Manager@123' },
  { role: 'منسق التوزيع', email: 'dispatch@zainfleet.demo', pass: 'Dispatch@123' },
  { role: 'أمين المستودع', email: 'warehouse@zainfleet.demo', pass: 'Warehouse@123' },
  { role: 'المحاسب', email: 'finance@zainfleet.demo', pass: 'Finance@123' },
  { role: 'خدمة العملاء', email: 'support@zainfleet.demo', pass: 'Support@123' },
  { role: 'مندوب توصيل', email: 'driver1@zainfleet.demo', pass: 'Driver@123' },
  { role: 'عميل / متجر', email: 'merchant@zainfleet.demo', pass: 'Merchant@123' },
];

export default function Login() {
  const { user, login } = useAuth();
  const { info } = useCompany();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={params.get('next') || ROLES[user.role].home} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const u = await login(email.trim(), password);
      nav(params.get('next') || ROLES[u.role].home, { replace: true });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2" dir="rtl">
      <div className="flex flex-col justify-center px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-md">
          <Link to="/"><Brand /></Link>
          <h1 className="mt-10 text-3xl font-bold text-slate-900">تسجيل الدخول</h1>
          <p className="mt-2 text-slate-500">لوحة التحكم للموظفين، تطبيق المندوب، وبوابة المتاجر — من مكان واحد.</p>
          <form onSubmit={submit} className="mt-8 space-y-4">
            <Field label="البريد الإلكتروني أو رقم الجوال">
              <Input icon={<Mail className="size-4" />} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required className="ltr text-right" />
            </Field>
            <Field label="كلمة المرور">
              <div className="relative">
                <Input icon={<Lock className="size-4" />} type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
                <button type="button" onClick={() => setShow((s) => !s)} className="absolute inset-y-0 left-3 text-slate-400 hover:text-slate-600" aria-label="إظهار كلمة المرور">
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </Field>
            {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-200">{error}</p>}
            <Button type="submit" size="lg" loading={busy} className="w-full" icon={<LogIn className="size-4" />}>دخول</Button>
          </form>
          <Link to="/track" className="mt-6 flex items-center justify-center gap-2 text-sm text-brand-700 hover:underline">
            <PackageSearch className="size-4" /> تريد تتبع شحنة؟ لا تحتاج لتسجيل الدخول
          </Link>

          {info?.demo && (
            <div className="mt-8 rounded-2xl bg-amber-50/70 p-4 ring-1 ring-amber-200">
              <p className="flex items-center gap-2 text-sm font-semibold text-amber-900"><Sparkles className="size-4" /> حسابات تجريبية — اضغط للتعبئة</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {DEMO.map((d) => (
                  <button
                    key={d.email}
                    type="button"
                    onClick={() => {
                      setEmail(d.email);
                      setPassword(d.pass);
                    }}
                    className="rounded-xl bg-white px-3 py-2 text-right text-xs ring-1 ring-amber-200 transition hover:ring-amber-400"
                  >
                    <span className="block font-semibold text-slate-800">{d.role}</span>
                    <span className="ltr block truncate text-left text-[11px] text-slate-500">{d.email}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="relative hidden overflow-hidden bg-gradient-to-bl from-ink-900 via-[#0c3b3d] to-brand-800 lg:block">
        <div className="absolute -left-20 top-20 size-96 rounded-full bg-brand-400/15 blur-3xl" />
        <div className="relative flex h-full flex-col justify-end p-14 text-white">
          <div className="grid max-w-lg grid-cols-2 gap-4">
            {[
              ['تتبع لحظي', 'موقع المندوب على الخريطة للعميل والإدارة'],
              ['توزيع ذكي', 'تخطيط الجولات وترتيب المحطات تلقائياً'],
              ['تحصيل وتسويات', 'عهدة المندوبين وكشوف المتاجر'],
              ['تقارير شاملة', 'أداء، إيرادات، مدن، مندوبين'],
            ].map(([t, d]) => (
              <div key={t} className="rounded-2xl bg-white/8 p-5 ring-1 ring-white/10 backdrop-blur">
                <p className="font-semibold">{t}</p>
                <p className="mt-1 text-sm text-white/60">{d}</p>
              </div>
            ))}
          </div>
          <p className="mt-10 text-2xl font-bold leading-relaxed">{info?.company.tagline}</p>
        </div>
      </div>
    </div>
  );
}
