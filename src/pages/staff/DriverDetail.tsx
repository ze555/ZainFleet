import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Pencil, Phone, Star } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { date, dateTime, money, telHref, today, weekday } from '../../lib/format';
import { DRIVER_STATUS, RUN_STATUS, RUN_TYPES, VEHICLE_TYPES } from '../../../shared/domain';
import { Avatar, Badge, Button, Card, Empty, ErrorBox, Input, KV, Loading, PageHeader, Stat, Table, Td, Th } from '../../components/ui';
import { BarChart, SERIES } from '../../components/charts';
import MapView, { type MapMarker } from '../../components/MapView';
import { DRIVER_TONE, DriverFormModal } from './Drivers';
import { RUN_TONE } from './Runs';

export default function DriverDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const { data: d, error, loading, reload } = useApi<any>(`/fleet/drivers/${id}`);
  const [day, setDay] = useState(today());
  const { data: track } = useApi<any>(`/fleet/drivers/${id}/track?date=${day}`);
  const [edit, setEdit] = useState<any>(null);

  const markers = useMemo<MapMarker[]>(() => (track?.stops || []).map((s: any, i: number) => ({ id: i, kind: 'stop', lat: s.lat, lng: s.lng, color: s.status === 'delivered' ? '#059669' : s.status === 'failed_attempt' ? '#e11d48' : '#6a4ce2', popup: `${s.tracking_no} — ${s.title}<br/>${dateTime(s.created_at)}` })), [track]);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !d) return <Loading />;
  const st = d.stats;
  const successRate = st.delivered + st.failed ? Math.round((st.delivered / (st.delivered + st.failed)) * 100) : null;

  return (
    <div className="space-y-5">
      <PageHeader back="/app/drivers" title={<span className="flex items-center gap-3"><Avatar name={d.name} />{d.name}<Badge tone={DRIVER_TONE[d.status]} dot>{DRIVER_STATUS[d.status as keyof typeof DRIVER_STATUS]}</Badge>{!d.active && <Badge tone="rose">موقوف</Badge>}</span>}
        subtitle={`${d.branch_name || 'بدون فرع'} • انضم ${date(d.joined_at)}`}
        actions={<>
          <Button variant="secondary" icon={<Phone className="size-4" />} onClick={() => (location.href = telHref(d.phone)!)}>اتصال</Button>
          {can('fleet.manage') && <Button icon={<Pencil className="size-4" />} onClick={() => setEdit(d)}>تعديل</Button>}
        </>} />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <Stat label="إجمالي التسليمات" value={st.delivered} />
        <Stat label="تسليمات الشهر" value={st.delivered_month} tone="emerald" />
        <Stat label="نسبة النجاح" value={successRate === null ? '—' : `${successRate}%`} tone="sky" sub={`${st.failed} محاولة فاشلة`} />
        <Stat label="متوسط زمن التسليم" value={st.avg_minutes ? `${st.avg_minutes} د` : '—'} tone="violet" sub="من الخروج للتوصيل" />
        <Stat label="التقييم" value={st.rating ? <span className="flex items-center gap-1">{Number(st.rating).toFixed(2)}<Star className="size-5 fill-amber-400 text-amber-400" /></span> : '—'} tone="amber" sub={`عهدة: ${money(st.cash_on_hand)}`} />
      </div>
      <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <Card title="الأداء اليومي" subtitle="آخر 14 يوماً">
          <BarChart data={d.daily} xKey="day" formatX={(v) => weekday(v)} series={[{ key: 'delivered', label: 'تسليم', color: SERIES[1] }, { key: 'failed', label: 'فشل', color: 'var(--color-series-8)' }]} />
        </Card>
        <Card title="البيانات">
          <div className="space-y-2.5">
            <KV label="الهاتف"><span className="ltr num">{d.phone}</span></KV>
            <KV label="البريد"><span className="ltr">{d.email}</span></KV>
            <KV label="الرقم الوظيفي">{d.employee_no || '—'}</KV>
            <KV label="الرقم الوطني">{d.national_id || '—'}</KV>
            <KV label="الرخصة">{d.license_no || '—'} {d.license_expiry && <span className={new Date(d.license_expiry) < new Date() ? 'text-rose-600' : 'text-slate-400'}>(تنتهي {date(d.license_expiry)})</span>}</KV>
            <KV label="المركبة">{d.plate ? `${d.plate} — ${VEHICLE_TYPES[d.vehicle_type as keyof typeof VEHICLE_TYPES]} ${d.vehicle_model || ''}` : '—'}</KV>
            <KV label="العمولة">{money(d.commission_per_delivery)} / تسليم</KV>
            <KV label="آخر دخول">{dateTime(d.last_login_at)}</KV>
          </div>
        </Card>
      </div>
      <Card title="مسار المندوب" actions={<Input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="w-40" />} padded={false}>
        {track && (track.points.length > 1 || markers.length) ? (
          <MapView markers={markers} paths={track.points.length > 1 ? [{ points: track.points.map((p: any) => [p.lat, p.lng]), color: '#257de0' }] : []} className="h-96" fitKey={day} />
        ) : <Empty title="لا يوجد مسار مسجل في هذا اليوم" />}
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="آخر الجولات" padded={false}>
          {!d.runs.length ? <Empty title="لا توجد جولات" /> : (
            <Table>
              <thead><tr><Th>الجولة</Th><Th>النوع</Th><Th>الشحنات</Th><Th>الحالة</Th><Th>التاريخ</Th></tr></thead>
              <tbody>{d.runs.map((r: any) => (
                <tr key={r.id} className="hover:bg-slate-50"><Td><Link to={`/app/runs/${r.id}`} className="ltr num text-brand-700 hover:underline">{r.code}</Link></Td><Td>{RUN_TYPES[r.type as keyof typeof RUN_TYPES]}</Td><Td>{r.shipments}</Td><Td><Badge tone={RUN_TONE[r.status]}>{RUN_STATUS[r.status as keyof typeof RUN_STATUS]}</Badge></Td><Td>{date(r.planned_date)}</Td></tr>
              ))}</tbody>
            </Table>
          )}
        </Card>
        <Card title="توريدات النقدية" padded={false}>
          {!d.handovers.length ? <Empty title="لا توجد توريدات" /> : (
            <Table>
              <thead><tr><Th>الرقم</Th><Th>المبلغ</Th><Th>الشحنات</Th><Th>الحالة</Th><Th>التاريخ</Th></tr></thead>
              <tbody>{d.handovers.map((h: any) => (
                <tr key={h.id}><Td className="ltr num">{h.code}</Td><Td className="num font-semibold">{money(h.amount)}</Td><Td>{h.shipments_count}</Td><Td><Badge tone={h.status === 'confirmed' ? 'emerald' : h.status === 'rejected' ? 'rose' : 'amber'}>{h.status === 'confirmed' ? 'مؤكد' : h.status === 'rejected' ? 'مرفوض' : 'بانتظار التأكيد'}</Badge></Td><Td className="text-xs">{dateTime(h.created_at)}</Td></tr>
              ))}</tbody>
            </Table>
          )}
        </Card>
      </div>
      <DriverFormModal driver={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />
    </div>
  );
}
