import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCheck, ChevronLeft, List, Map as MapIcon, MapPin, Package, PackageCheck, Phone, Play, Printer, Star, Wallet } from 'lucide-react';
import { useApi, useLive } from '../../lib/hooks';
import { post } from '../../lib/api';
import { mapsHref, money, telHref } from '../../lib/format';
import { RUN_TYPES } from '../../../shared/domain';
import { Badge, Button, Card, Empty, ErrorBox, Loading, Progress, StatusBadge, cx, useAction, useToast } from '../../components/ui';
import MapView, { type MapMarker } from '../../components/MapView';

export default function DriverHome() {
  const { data: sum, reload: reloadSum } = useApi<any>('/driver/summary');
  const { data: tasks, error, loading, reload } = useApi<any[]>('/driver/tasks');
  const [view, setView] = useState<'list' | 'map'>('list');
  const { run, busy } = useAction();
  const { confirm } = useToast();
  const refresh = () => { reload(); reloadSum(); };
  useLive('run', refresh);
  useLive('shipment', refresh);

  const active = (tasks || []).filter((t) => ['out_for_delivery', 'pickup_assigned', 'failed_attempt'].includes(t.status));
  const toLoad = (tasks || []).filter((t) => t.status === 'at_hub');
  const carrying = (tasks || []).filter((t) => ['picked_up', 'in_transit'].includes(t.status));
  const next = active.find((t) => t.status !== 'failed_attempt');

  const markers = useMemo<MapMarker[]>(() => active.map((t) => {
    const pickup = t.status === 'pickup_assigned';
    const lat = pickup ? t.sender_lat : t.recipient_lat;
    const lng = pickup ? t.sender_lng : t.recipient_lng;
    return lat ? { id: t.id, kind: 'stop', lat, lng, seq: t.run_seq, color: t.status === 'failed_attempt' ? '#e11d48' : pickup ? '#6a4ce2' : '#0d9488', popup: `<a href="/driver/shipments/${t.id}"><b>${pickup ? t.sender_name : t.recipient_name}</b></a>` } : null;
  }).filter(Boolean) as MapMarker[], [active]);

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !sum || !tasks) return <Loading />;
  const c = sum.counts;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        <MiniStat label="للتسليم" value={c.to_deliver} tone="text-brand-700" />
        <MiniStat label="سُلّمت اليوم" value={c.delivered_today} tone="text-emerald-600" />
        <MiniStat label="العهدة" value={money(c.cash_on_hand)} tone="text-amber-600" small />
      </div>

      {sum.runs.map((r: any) => (
        <Card key={r.id} className={r.status === 'in_progress' ? 'border-brand-200 bg-brand-50/40' : ''}>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">{RUN_TYPES[r.type as keyof typeof RUN_TYPES]}</p>
              <p className="ltr num text-right font-bold text-slate-900">{r.code}</p>
            </div>
            <Badge tone={r.status === 'in_progress' ? 'sky' : 'slate'} dot>{r.status === 'in_progress' ? 'قيد التنفيذ' : 'جاهزة للبدء'}</Badge>
          </div>
          <div className="mt-3 flex items-center gap-3 text-sm text-slate-600"><Progress value={r.total ? (r.done / r.total) * 100 : 0} /><span className="whitespace-nowrap">{r.done}/{r.total}</span></div>
          {r.notes && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{r.notes}</p>}
          <div className="mt-3 flex gap-2">
            {r.status === 'planned' && <Button className="flex-1" icon={<Play className="size-4" />} loading={busy} onClick={async () => { if (await run(() => post(`/driver/runs/${r.id}/start`), 'بدأت الجولة — بالتوفيق!')) refresh(); }}>{r.type === 'delivery' ? 'تحميل الشحنات وبدء الجولة' : 'بدء الجولة'}</Button>}
            {r.status === 'in_progress' && <Button className="flex-1" variant="success" icon={<CheckCheck className="size-4" />} loading={busy} onClick={async () => { if (await confirm({ title: 'إنهاء الجولة؟', body: 'الشحنات غير المسلّمة ستُعاد للمستودع.' })) { if (await run(() => post(`/driver/runs/${r.id}/complete`), 'تم إنهاء الجولة')) refresh(); } }}>إنهاء الجولة</Button>}
            <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.open(`/print/run/${r.id}`, '_blank')} />
          </div>
        </Card>
      ))}

      {next && (
        <Link to={`/driver/shipments/${next.id}`} className="block rounded-3xl bg-gradient-to-l from-brand-600 to-brand-700 p-5 text-white shadow-lg shadow-brand-900/20">
          <p className="text-xs text-brand-100">التوقف التالي {next.run_seq ? `#${next.run_seq}` : ''}</p>
          <p className="mt-1 text-lg font-bold">{next.status === 'pickup_assigned' ? `استلام من ${next.sender_name}` : next.recipient_name}</p>
          <p className="mt-1 text-sm text-brand-100">{next.status === 'pickup_assigned' ? next.sender_address : `${next.recipient_district || ''} — ${next.recipient_address}`}</p>
          <div className="mt-4 flex items-center gap-2">
            <a onClick={(e) => e.stopPropagation()} href={mapsHref(next.status === 'pickup_assigned' ? next.sender_lat : next.recipient_lat, next.status === 'pickup_assigned' ? next.sender_lng : next.recipient_lng, next.recipient_address)} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-brand-700"><MapPin className="size-4" />الملاحة</a>
            <a onClick={(e) => e.stopPropagation()} href={telHref(next.status === 'pickup_assigned' ? next.sender_phone : next.recipient_phone)} className="flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-sm font-semibold"><Phone className="size-4" />اتصال</a>
            {next.cod_amount > 0 && <span className="ms-auto rounded-xl bg-amber-400/90 px-3 py-2 text-sm font-bold text-amber-950">{money(next.cod_amount)}</span>}
          </div>
        </Link>
      )}

      <div className="flex items-center justify-between">
        <h2 className="font-bold text-slate-800">مهامي ({active.length})</h2>
        <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
          <button onClick={() => setView('list')} className={cx('rounded-lg p-1.5', view === 'list' ? 'bg-white shadow-sm' : 'text-slate-500')}><List className="size-4" /></button>
          <button onClick={() => setView('map')} className={cx('rounded-lg p-1.5', view === 'map' ? 'bg-white shadow-sm' : 'text-slate-500')}><MapIcon className="size-4" /></button>
        </div>
      </div>

      {view === 'map' ? (
        markers.length ? <MapView markers={markers} className="h-[60vh] rounded-2xl" fitKey={markers.length} /> : <Empty title="لا توجد مواقع" />
      ) : active.length === 0 ? (
        <Card><Empty icon={<PackageCheck className="size-10" />} title="لا توجد مهام نشطة" hint={toLoad.length ? 'لديك جولة جاهزة — ابدأها من الأعلى' : 'ستظهر هنا الشحنات المسندة إليك'} /></Card>
      ) : (
        <ul className="space-y-2">
          {active.map((t) => <TaskRow key={t.id} t={t} />)}
        </ul>
      )}

      {carrying.length > 0 && (
        <Card title={`شحنات بحوزتك (${carrying.length})`} subtitle="سلّمها في الفرع عند العودة">
          <ul className="space-y-1 text-sm">{carrying.map((t) => <li key={t.id} className="flex justify-between"><span className="ltr num">{t.tracking_no}</span><StatusBadge status={t.status} size="sm" /></li>)}</ul>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Link to="/driver/cash" className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100"><Wallet className="size-6 text-amber-500" /><div><p className="text-xs text-slate-500">بانتظار التوريد</p><p className="num font-bold">{money(c.cash_unsubmitted)}</p></div></Link>
        <div className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100"><Star className="size-6 fill-amber-400 text-amber-400" /><div><p className="text-xs text-slate-500">تقييمك • {c.delivered_month} هذا الشهر</p><p className="font-bold">{c.rating ? Number(c.rating).toFixed(2) : '—'}</p></div></div>
      </div>
    </div>
  );
}

function MiniStat({ label, value, tone, small }: { label: string; value: any; tone: string; small?: boolean }) {
  return (
    <div className="rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-100">
      <p className={cx('num font-bold', small ? 'text-base' : 'text-2xl', tone)}>{value}</p>
      <p className="text-[11px] text-slate-500">{label}</p>
    </div>
  );
}

function TaskRow({ t }: { t: any }) {
  const pickup = t.status === 'pickup_assigned';
  return (
    <li>
      <Link to={`/driver/shipments/${t.id}`} className={cx('flex items-center gap-3 rounded-2xl bg-white p-3.5 shadow-sm ring-1 transition active:scale-[.99]', t.status === 'failed_attempt' ? 'ring-rose-200' : 'ring-slate-100')}>
        <span className={cx('flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold', pickup ? 'bg-violet-100 text-violet-700' : 'bg-brand-100 text-brand-700')}>{t.run_seq || <Package className="size-4" />}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate font-semibold text-slate-800">{pickup ? t.sender_name : t.recipient_name}</p>
            {t.priority !== 'normal' && <Badge tone="rose">عاجل</Badge>}
            {t.service_type === 'same_day' && <Badge tone="amber">نفس اليوم</Badge>}
          </div>
          <p className="truncate text-xs text-slate-500">{pickup ? t.sender_address : `${t.recipient_district || t.recipient_city} — ${t.recipient_address}`}</p>
          <div className="mt-1 flex items-center gap-2"><StatusBadge status={t.status} size="sm" />{t.cod_amount > 0 && <span className="num text-xs font-bold text-amber-700">{money(t.cod_amount)}</span>}</div>
        </div>
        <ChevronLeft className="size-5 text-slate-300" />
      </Link>
    </li>
  );
}
