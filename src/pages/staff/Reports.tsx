import { useState } from 'react';
import { Download, Printer, Star } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { download, qs } from '../../lib/api';
import { daysAgo, money, num, pct, today } from '../../lib/format';
import { PAYMENT_TYPES, SERVICE_TYPES, STATUS_META, type ShipmentStatus } from '../../../shared/domain';
import { Button, Card, Empty, ErrorBox, Input, Loading, PageHeader, Stat, Table, Tabs, Td, Th, cx } from '../../components/ui';
import { BarChart, HBarList, SERIES, SegmentBar, TrendChart } from '../../components/charts';

const PRESETS = [
  { label: '7 أيام', from: () => daysAgo(6) },
  { label: '30 يوماً', from: () => daysAgo(29) },
  { label: '90 يوماً', from: () => daysAgo(89) },
  { label: 'هذا الشهر', from: () => today().slice(0, 8) + '01' },
];

export default function Reports() {
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(today());
  const [tab, setTab] = useState('overview');
  const range = qs({ from, to });
  return (
    <div className="space-y-5">
      <PageHeader title="التقارير والتحليلات" subtitle="أداء التشغيل والإيرادات والمندوبين والعملاء" actions={<Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.print()}>طباعة</Button>} />
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {PRESETS.map((p) => (
          <button key={p.label} onClick={() => { setFrom(p.from()); setTo(today()); }} className={cx('rounded-full border px-3 py-1.5 text-sm transition', from === p.from() && to === today() ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-600 hover:border-slate-300')}>{p.label}</button>
        ))}
        <div className="flex w-full items-center gap-2 text-sm text-slate-500 sm:ms-auto sm:w-auto">
          من <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="min-w-0 flex-1 sm:w-40 sm:flex-none" />
          إلى <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="min-w-0 flex-1 sm:w-40 sm:flex-none" />
        </div>
      </div>
      <Tabs value={tab} onChange={setTab} items={[{ value: 'overview', label: 'نظرة عامة' }, { value: 'drivers', label: 'المندوبون' }, { value: 'merchants', label: 'العملاء' }, { value: 'branches', label: 'الفروع' }]} />
      {tab === 'overview' && <Overview range={range} />}
      {tab === 'drivers' && <DriversReport range={range} />}
      {tab === 'merchants' && <MerchantsReport range={range} />}
      {tab === 'branches' && <BranchesReport range={range} />}
    </div>
  );
}

function Overview({ range }: { range: string }) {
  const { data, error, loading, reload } = useApi<any>(`/reports/overview${range}`);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !data) return <Loading />;
  const k = data.kpi;
  const closed = k.delivered + k.returned;
  const successRate = closed ? (k.delivered / closed) * 100 : null;
  const onTime = k.delivered ? (k.on_time / k.delivered) * 100 : null;
  const firstAttempt = k.delivered ? (k.first_attempt / k.delivered) * 100 : null;
  const statusItems = data.statuses.map((s: any) => ({ key: s.status, label: STATUS_META[s.status as ShipmentStatus]?.label || s.status, value: s.n }));
  const hours = Array.from({ length: 24 }, (_, h) => ({ h: `${h}`, n: data.hours.find((x: any) => x.h === h)?.n || 0 })).slice(7, 24);
  const failTotal = data.failures.reduce((a: number, f: any) => a + f.n, 0);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat label="إجمالي الشحنات" value={num(k.total)} sub={`${num(k.open)} مفتوحة • ${num(k.weight)} كجم`} />
        <Stat label="نسبة التسليم الناجح" value={pct(successRate)} tone="emerald" sub={`${num(k.delivered)} مُسلّمة • ${num(k.returned)} مرتجعة`} />
        <Stat label="الالتزام بالموعد" value={pct(onTime)} tone="sky" sub={`تسليم من أول محاولة ${pct(firstAttempt)}`} />
        <Stat label="متوسط زمن التسليم" value={k.avg_hours ? `${k.avg_hours} ساعة` : '—'} tone="violet" sub="من الإنشاء حتى التسليم" />
        <Stat label="إيراد الشحن" value={money(k.revenue)} tone="emerald" />
        <Stat label="مبالغ التحصيل" value={money(k.cod_collected)} tone="amber" />
        <Stat label="رضا العملاء" value={k.avg_rating ? <span className="flex items-center gap-1">{k.avg_rating}<Star className="size-5 fill-amber-400 text-amber-400" /></span> : '—'} tone="amber" sub={`${num(k.ratings)} تقييم`} />
        <Stat label="ملغاة" value={num(k.cancelled)} tone="rose" />
      </div>
      <Card title="حجم الشحنات اليومي">
        <TrendChart data={data.daily} xKey="day" formatX={(v) => String(v).slice(5)} series={[{ key: 'created', label: 'مُنشأة', color: SERIES[0] }, { key: 'delivered', label: 'مُسلّمة', color: SERIES[1] }]} />
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="الإيراد اليومي">
          <BarChart data={data.daily} xKey="day" formatX={(v) => String(v).slice(8)} formatY={(v) => num(v)} series={[{ key: 'revenue', label: 'الإيراد', color: SERIES[0] }]} />
        </Card>
        <Card title="توزيع الحالات">
          {statusItems.length ? <HBarList items={statusItems} /> : <Empty />}
        </Card>
        <Card title="أسباب فشل التسليم" subtitle={`${failTotal} محاولة فاشلة`}>
          {data.failures.length ? <HBarList color="var(--color-series-8)" items={data.failures.map((f: any) => ({ key: f.reason, label: f.reason, value: f.n, sub: failTotal ? pct((f.n / failTotal) * 100, 0) : undefined }))} /> : <Empty title="لا توجد محاولات فاشلة 👏" />}
        </Card>
        <Card title="ساعات الذروة للتسليم" subtitle="عدد التسليمات حسب الساعة">
          <BarChart data={hours} xKey="h" formatX={(v) => `${v}:00`} series={[{ key: 'n', label: 'تسليمات', color: SERIES[1] }]} />
        </Card>
        <Card title="أنواع الخدمة">
          <SegmentBar items={data.services.map((s: any, i: number) => ({ label: SERVICE_TYPES[s.k as keyof typeof SERVICE_TYPES]?.label || s.k, value: s.n, color: SERIES[i] }))} />
          <ul className="mt-4 space-y-1.5 text-sm">{data.services.map((s: any) => <li key={s.k} className="flex justify-between"><span>{SERVICE_TYPES[s.k as keyof typeof SERVICE_TYPES]?.label}</span><span className="num text-slate-500">{num(s.n)} شحنة • {money(s.revenue)}</span></li>)}</ul>
        </Card>
        <Card title="طرق الدفع">
          <SegmentBar items={data.payment.map((s: any, i: number) => ({ label: PAYMENT_TYPES[s.k as keyof typeof PAYMENT_TYPES]?.label || s.k, value: s.n, color: SERIES[i + 2] }))} />
        </Card>
      </div>
      <Card title="الأداء حسب المدينة / المنطقة" padded={false}>
        <Table>
          <thead><tr><Th>المنطقة</Th><Th>الشحنات</Th><Th>مُسلّمة</Th><Th>مرتجعة</Th><Th>نسبة النجاح</Th><Th>متوسط الزمن</Th><Th>الإيراد</Th></tr></thead>
          <tbody>{data.zones.map((z: any) => (
            <tr key={z.zone}><Td className="font-medium">{z.zone}</Td><Td className="num">{num(z.total)}</Td><Td className="num">{num(z.delivered)}</Td><Td className="num">{num(z.returned)}</Td>
              <Td className="num">{z.delivered + z.returned ? pct((z.delivered / (z.delivered + z.returned)) * 100) : '—'}</Td><Td className="num">{z.avg_hours ? `${z.avg_hours} س` : '—'}</Td><Td className="num">{money(z.revenue)}</Td></tr>
          ))}</tbody>
        </Table>
      </Card>
      <div className="flex justify-end"><Button variant="secondary" icon={<Download className="size-4" />} onClick={() => download(`/reports/statuses.csv${range}`, 'statuses.csv')}>تصدير الحالات CSV</Button></div>
    </div>
  );
}

function DriversReport({ range }: { range: string }) {
  const { data, error, loading, reload } = useApi<any>(`/reports/drivers${range}`);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !data) return <Loading />;
  return (
    <Card title="أداء المندوبين" subtitle="العمولة = عدد التسليمات × عمولة التسليم" actions={<Button size="sm" variant="secondary" icon={<Download className="size-3.5" />} onClick={() => download(`/reports/drivers${range}&format=csv`, 'drivers.csv')}>CSV</Button>} padded={false}>
      <Table>
        <thead><tr><Th>#</Th><Th>المندوب</Th><Th>الفرع</Th><Th>تسليم</Th><Th>فشل</Th><Th>استلام</Th><Th>نسبة النجاح</Th><Th>التحصيل</Th><Th>متوسط الزمن</Th><Th>التقييم</Th><Th>المسافة</Th><Th>العمولة</Th></tr></thead>
        <tbody>{data.rows.map((r: any, i: number) => (
          <tr key={r.id} className="hover:bg-slate-50">
            <Td className="text-slate-400">{i + 1}</Td><Td className="font-medium">{r.name}<div className="text-xs text-slate-400">{r.plate}</div></Td><Td>{r.branch_name}</Td>
            <Td className="num font-semibold">{r.delivered}</Td><Td className="num text-rose-600">{r.failed}</Td><Td className="num">{r.picked}</Td>
            <Td className={cx('num', r.success_rate !== null && r.success_rate < 85 ? 'text-rose-600' : 'text-emerald-700')}>{pct(r.success_rate)}</Td>
            <Td className="num">{money(r.cod)}</Td><Td className="num">{r.avg_minutes ? `${r.avg_minutes} د` : '—'}</Td><Td>{r.rating ? `★ ${r.rating}` : '—'}</Td>
            <Td className="num">{num(r.distance_km)} كم</Td><Td className="num font-semibold">{money(r.commission)}</Td>
          </tr>
        ))}</tbody>
      </Table>
    </Card>
  );
}

function MerchantsReport({ range }: { range: string }) {
  const { data, error, loading, reload } = useApi<any>(`/reports/merchants${range}`);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !data) return <Loading />;
  const top = data.rows.filter((r: any) => r.total).slice(0, 8);
  return (
    <div className="space-y-5">
      <Card title="أكبر العملاء حسب عدد الشحنات">
        {top.length ? <HBarList items={top.map((r: any) => ({ key: r.id, label: r.name, value: r.total, sub: money(r.revenue) }))} /> : <Empty />}
      </Card>
      <Card title="أداء العملاء" actions={<Button size="sm" variant="secondary" icon={<Download className="size-3.5" />} onClick={() => download(`/reports/merchants${range}&format=csv`, 'merchants.csv')}>CSV</Button>} padded={false}>
        <Table>
          <thead><tr><Th>العميل</Th><Th>الشحنات</Th><Th>مُسلّمة</Th><Th>مرتجعة</Th><Th>نسبة التسليم</Th><Th>الإيراد</Th><Th>التحصيل</Th></tr></thead>
          <tbody>{data.rows.map((r: any) => (
            <tr key={r.id}><Td className="font-medium">{r.name}<div className="text-xs text-slate-400">{r.code}</div></Td><Td className="num">{r.total}</Td><Td className="num">{r.delivered}</Td><Td className="num">{r.returned}</Td><Td className="num">{pct(r.success_rate)}</Td><Td className="num">{money(r.revenue)}</Td><Td className="num">{money(r.cod)}</Td></tr>
          ))}</tbody>
        </Table>
      </Card>
    </div>
  );
}

function BranchesReport({ range }: { range: string }) {
  const { data, error, loading, reload } = useApi<any>(`/reports/branches${range}`);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !data) return <Loading />;
  return (
    <Card title="أداء الفروع" padded={false}>
      <Table>
        <thead><tr><Th>الفرع</Th><Th>شحنات صادرة</Th><Th>مُسلّمة في نطاقه</Th><Th>في المستودع الآن</Th><Th>الإيراد</Th></tr></thead>
        <tbody>{data.rows.map((b: any) => (
          <tr key={b.id}><Td className="font-medium">{b.name}<div className="text-xs text-slate-400">{b.code} • {b.type === 'hub' ? 'مركز فرز' : 'فرع'}</div></Td><Td className="num">{num(b.originated)}</Td><Td className="num">{num(b.delivered)}</Td><Td className="num">{num(b.in_stock)}</Td><Td className="num">{money(b.revenue)}</Td></tr>
        ))}</tbody>
      </Table>
    </Card>
  );
}
