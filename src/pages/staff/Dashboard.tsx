import { Link } from 'react-router-dom';
import { AlertTriangle, Banknote, Boxes, CheckCircle2, Clock, Headset, Navigation, PackagePlus, Route, Star, TrendingUp, Truck, Wallet, CalendarClock } from 'lucide-react';
import { useApi, useLive } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { Badge, Button, Card, ErrorBox, Loading, PageHeader, Stat, StatusBadge } from '../../components/ui';
import { TrendChart, HBarList, SegmentBar } from '../../components/charts';
import { ago, money, num, pct, weekday, date } from '../../lib/format';
import { STATUS_META, type ShipmentStatus } from '../../../shared/domain';

const PIPE: { s: ShipmentStatus; color: string }[] = [
  { s: 'created', color: '#94a3b8' },
  { s: 'pickup_assigned', color: '#7dd3fc' },
  { s: 'picked_up', color: '#818cf8' },
  { s: 'at_hub', color: '#a78bfa' },
  { s: 'in_transit', color: '#f2a600' },
  { s: 'out_for_delivery', color: '#14b8a6' },
  { s: 'failed_attempt', color: '#ec4647' },
  { s: 'on_hold', color: '#f47230' },
  { s: 'returning', color: '#fb923c' },
];

export default function Dashboard() {
  const { user, can } = useAuth();
  const { data, error, loading, reload } = useApi<any>('/reports/dashboard');
  useLive('shipment', () => reload());
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const t = data.today;
  const pipeline = Object.fromEntries(data.pipeline.map((p: any) => [p.status, p.n]));
  const success = t.closed_30 ? (t.delivered_30 / t.closed_30) * 100 : null;
  const ontime = t.delivered_30 ? (t.ontime_30 / t.delivered_30) * 100 : null;
  const hour = new Date().getHours();
  return (
    <div className="space-y-6">
      <PageHeader
        title={`${hour < 12 ? 'صباح الخير' : 'مساء الخير'}، ${user?.name.split(' ')[0]} 👋`}
        subtitle={`نظرة شاملة على عمليات اليوم — ${date(new Date())}`}
        actions={
          <>
            {can('dispatch.manage') && <Button variant="secondary" to="/app/dispatch" icon={<Route className="size-4" />}>التوزيع</Button>}
            {can('shipments.create') && <Button to="/app/shipments/new" icon={<PackagePlus className="size-4" />}>شحنة جديدة</Button>}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Stat label="شحنات جديدة اليوم" value={num(t.created_today)} icon={<Boxes className="size-5" />} tone="sky" to="/app/shipments" />
        <Stat label="تم تسليمها اليوم" value={num(t.delivered_today)} icon={<CheckCircle2 className="size-5" />} tone="emerald" sub={`إيراد اليوم ${money(t.revenue_today)}`} />
        <Stat label="مع المندوبين الآن" value={num(t.out_for_delivery)} icon={<Navigation className="size-5" />} tone="teal" to="/app/live" sub={`${data.drivers.on_route} مندوب في جولة`} />
        <Stat label="متأخرة عن الموعد" value={num(t.late)} icon={<AlertTriangle className="size-5" />} tone={t.late ? 'rose' : 'slate'} to="/app/shipments?late=1" sub={`${t.failed_open} محاولة فاشلة مفتوحة`} />
        <Stat label="إجمالي الشحنات المفتوحة" value={num(t.open_total)} icon={<Truck className="size-5" />} tone="violet" />
        <Stat label="نقدية لدى المندوبين" value={money(t.cod_with_drivers)} icon={<Wallet className="size-5" />} tone="amber" to={can('finance.view') ? '/app/finance' : undefined} />
        <Stat label="إيراد الشهر" value={money(t.revenue_month)} icon={<Banknote className="size-5" />} tone="brand" />
        <Stat label="رضا العملاء" value={t.avg_rating ? `${t.avg_rating} / 5` : '—'} icon={<Star className="size-5" />} tone="orange" sub="متوسط تقييم المستلمين" />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="حركة الشحنات — آخر 14 يوماً" subtitle="الشحنات المُنشأة مقابل المُسلّمة والمحاولات الفاشلة" className="xl:col-span-2">
          <TrendChart
            data={data.trend}
            xKey="day"
            formatX={weekday}
            series={[
              { key: 'created', label: 'شحنات جديدة' },
              { key: 'delivered', label: 'تم التسليم' },
              { key: 'failed', label: 'محاولات فاشلة' },
            ]}
            height={250}
          />
        </Card>
        <Card title="مؤشرات الأداء (30 يوماً)">
          <div className="space-y-5">
            <Kpi label="نسبة التسليم الناجح" value={success} hint="من الشحنات المغلقة" />
            <Kpi label="التسليم في الموعد" value={ontime} hint="مقارنة بالتاريخ المتوقع" />
            <div className="grid grid-cols-2 gap-3 pt-2">
              <MiniStat label="مندوبون متاحون" value={data.drivers.available} tone="emerald" />
              <MiniStat label="في جولة" value={data.drivers.on_route} tone="teal" />
              <MiniStat label="استراحة" value={data.drivers.on_break} tone="amber" />
              <MiniStat label="يبثون الموقع الآن" value={data.drivers.live} tone="sky" />
            </div>
          </div>
        </Card>
      </div>

      <Card title="خط سير الشحنات المفتوحة" subtitle="أين توجد الشحنات الآن في رحلتها">
        <SegmentBar items={PIPE.map((p) => ({ label: STATUS_META[p.s].label, value: pipeline[p.s] || 0, color: p.color }))} />
      </Card>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="تحتاج انتباهك" actions={<Badge tone="rose">{data.alerts.length}</Badge>} padded={false}>
          {data.alerts.length ? (
            <ul className="divide-y divide-slate-100">
              {data.alerts.map((a: any) => (
                <li key={a.id}>
                  <Link to={`/app/shipments/${a.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50">
                    <span className={`flex size-9 items-center justify-center rounded-xl ${a.reason === 'late' ? 'bg-rose-50 text-rose-600' : a.reason === 'max_attempts' ? 'bg-orange-50 text-orange-600' : 'bg-amber-50 text-amber-600'}`}>
                      {a.reason === 'late' ? <Clock className="size-4" /> : <AlertTriangle className="size-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="ltr num truncate text-right text-sm font-semibold text-slate-800">{a.tracking_no}</p>
                      <p className="truncate text-xs text-slate-500">
                        {a.recipient_name} • {a.reason === 'late' ? `متأخرة منذ ${date(a.expected_delivery)}` : a.reason === 'max_attempts' ? `${a.attempts} محاولات فاشلة` : 'أولوية عاجلة'}
                      </p>
                    </div>
                    <StatusBadge status={a.status} size="sm" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-10 text-center text-sm text-slate-400">لا توجد تنبيهات — عمل رائع ✨</p>
          )}
        </Card>
        <Card title="الشحنات المفتوحة حسب المدينة">
          <HBarList items={data.cities.map((c: any) => ({ label: c.city, value: c.n }))} />
        </Card>
        <Card title="بانتظار إجراء">
          <div className="space-y-3">
            <PendingRow to="/app/pickups" icon={<CalendarClock className="size-4" />} label="طلبات استلام جديدة من المتاجر" n={data.pending.pickups} show={can('pickups.manage')} />
            <PendingRow to="/app/finance" icon={<Wallet className="size-4" />} label="توريدات نقدية بانتظار التأكيد" n={data.pending.handovers} show={can('finance.view')} />
            <PendingRow to="/app/tickets" icon={<Headset className="size-4" />} label="تذاكر دعم مفتوحة" n={data.pending.tickets} show={can('tickets.view')} />
            <PendingRow to="/app/shipments?status=failed_attempt" icon={<AlertTriangle className="size-4" />} label="شحنات بمحاولات فاشلة" n={t.failed_open} show />
          </div>
          <div className="mt-6">
            <p className="mb-3 text-sm font-semibold text-slate-700">آخر النشاطات</p>
            <ul className="space-y-3">
              {data.activity.slice(0, 6).map((e: any) => (
                <li key={e.id} className="flex items-start gap-2 text-sm">
                  <TrendingUp className="mt-0.5 size-4 shrink-0 text-slate-300" />
                  <div className="min-w-0">
                    <Link to={`/app/shipments/${e.shipment_id}`} className="ltr num font-medium text-brand-700 hover:underline">{e.tracking_no}</Link>
                    <span className="text-slate-600"> — {STATUS_META[e.status as ShipmentStatus]?.label || e.title}</span>
                    <p className="text-xs text-slate-400">{e.actor_name || 'النظام'} • {ago(e.created_at)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>
    </div>
  );
}

function Kpi({ label, value, hint }: { label: string; value: number | null; hint: string }) {
  const tone = value === null ? 'bg-slate-300' : value >= 90 ? 'bg-emerald-500' : value >= 75 ? 'bg-amber-500' : 'bg-rose-500';
  return (
    <div>
      <div className="flex items-end justify-between">
        <div>
          <p className="text-sm font-medium text-slate-700">{label}</p>
          <p className="text-xs text-slate-400">{hint}</p>
        </div>
        <p className="num text-2xl font-bold text-slate-900">{pct(value)}</p>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${value ?? 0}%` }} />
      </div>
    </div>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: number; tone: string }) {
  const c: Record<string, string> = { emerald: 'text-emerald-700 bg-emerald-50', teal: 'text-teal-700 bg-teal-50', amber: 'text-amber-700 bg-amber-50', sky: 'text-sky-700 bg-sky-50' };
  return (
    <div className={`rounded-xl p-3 ${c[tone]}`}>
      <p className="num text-xl font-bold">{num(value)}</p>
      <p className="text-xs opacity-80">{label}</p>
    </div>
  );
}

function PendingRow({ to, icon, label, n, show }: { to: string; icon: React.ReactNode; label: string; n: number; show: boolean }) {
  if (!show) return null;
  return (
    <Link to={to} className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5 hover:bg-slate-100">
      <span className="text-slate-500">{icon}</span>
      <span className="flex-1 text-sm text-slate-700">{label}</span>
      <span className={`num rounded-full px-2 text-sm font-bold ${n ? 'bg-brand-600 text-white' : 'bg-slate-200 text-slate-500'}`}>{n || 0}</span>
    </Link>
  );
}
