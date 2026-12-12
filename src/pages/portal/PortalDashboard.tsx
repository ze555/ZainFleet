import { Link } from 'react-router-dom';
import { Boxes, CalendarClock, CheckCircle2, FileUp, PackagePlus, Truck, Undo2, Wallet } from 'lucide-react';
import { useApi, useLive } from '../../lib/hooks';
import { ago, money, weekday } from '../../lib/format';
import { STATUS_META, type ShipmentStatus } from '../../../shared/domain';
import { Button, Card, Empty, Loading, PageHeader, Stat, StatusBadge } from '../../components/ui';
import { HBarList, SERIES, TrendChart } from '../../components/charts';

export default function PortalDashboard() {
  const { data, reload } = useApi<any>('/portal/dashboard');
  useLive('shipment', () => reload());
  if (!data) return <Loading />;
  const st = data.stats;
  return (
    <div className="space-y-5">
      <PageHeader title={`أهلاً ${data.merchant.contact_name || data.merchant.name} 👋`} subtitle={`${data.merchant.name} • رقم العميل ${data.merchant.code}`} actions={<>
        <Button variant="secondary" icon={<FileUp className="size-4" />} to="/portal/shipments/import">رفع ملف</Button>
        <Button icon={<PackagePlus className="size-4" />} to="/portal/shipments/new">شحنة جديدة</Button>
      </>} />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat label="شحنات هذا الشهر" value={st.month} icon={<Boxes className="size-5" />} sub={`${st.total} إجمالاً`} to="/portal/shipments" />
        <Stat label="قيد التوصيل" value={st.open} icon={<Truck className="size-5" />} tone="sky" sub={`${st.out_for_delivery} مع المندوب الآن`} />
        <Stat label="تم التسليم" value={st.delivered} icon={<CheckCircle2 className="size-5" />} tone="emerald" sub={st.total ? `${Math.round((st.delivered / st.total) * 100)}% نسبة النجاح` : undefined} />
        <Stat label="مستحقاتك (تحصيل)" value={money(st.cod_due)} icon={<Wallet className="size-5" />} tone="amber" sub={`${money(st.cod_pending)} قيد التحصيل`} to="/portal/finance" />
      </div>
      {st.awaiting_pickup > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-violet-200 bg-violet-50 p-4 text-sm text-violet-900">
          <CalendarClock className="size-5" />لديك {st.awaiting_pickup} شحنة بانتظار الاستلام من موقعك.
          <Button size="sm" variant="secondary" to="/portal/pickups">طلب مندوب استلام</Button>
        </div>
      )}
      <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <Card title="نشاط آخر 14 يوماً">
          <TrendChart data={data.trend} xKey="day" formatX={(v) => weekday(v)} series={[{ key: 'created', label: 'شحنات جديدة', color: SERIES[0] }, { key: 'delivered', label: 'تم تسليمها', color: SERIES[1] }]} />
        </Card>
        <Card title="حالات شحنات آخر 30 يوماً">
          {data.statuses.length ? <HBarList items={data.statuses.sort((a: any, b: any) => b.n - a.n).map((s: any) => ({ key: s.status, label: STATUS_META[s.status as ShipmentStatus]?.label, value: s.n }))} /> : <Empty />}
        </Card>
      </div>
      <Card title="آخر التحديثات" actions={<Link to="/portal/shipments" className="text-sm text-brand-700 hover:underline">عرض الكل</Link>} padded={false}>
        {!data.recent.length ? <Empty title="لا توجد شحنات بعد" action={<Button to="/portal/shipments/new">أنشئ أول شحنة</Button>} /> : (
          <ul className="divide-y divide-slate-50">
            {data.recent.map((s: any) => (
              <li key={s.id}><Link to={`/portal/shipments/${s.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50">
                <div className="min-w-0"><p className="truncate font-medium text-slate-800">{s.recipient_name} <span className="text-xs text-slate-400">• {s.recipient_city}</span></p><p className="ltr num text-right text-xs text-slate-400">{s.tracking_no}</p></div>
                <div className="flex shrink-0 items-center gap-3"><StatusBadge status={s.status} size="sm" /><span className="hidden text-xs text-slate-400 sm:inline">{ago(s.updated_at)}</span></div>
              </Link></li>
            ))}
          </ul>
        )}
      </Card>
      {st.returned > 0 && <p className="flex items-center gap-2 text-xs text-slate-500"><Undo2 className="size-3.5" />{st.returned} شحنة مرتجعة أو قيد الإرجاع.</p>}
    </div>
  );
}
