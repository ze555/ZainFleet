import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bike, Car, Crosshair, Gauge, Phone, Search, Truck } from 'lucide-react';
import { useApi, useInterval, useLive } from '../../lib/hooks';
import { ago, telHref } from '../../lib/format';
import { DRIVER_STATUS } from '../../../shared/domain';
import { Avatar, Badge, Card, Input, Loading, PageHeader, Select, Toggle, cx } from '../../components/ui';
import MapView, { type MapMarker } from '../../components/MapView';

const TONE: Record<string, string> = { available: 'emerald', on_route: 'sky', on_break: 'amber', offline: 'slate' };
const COLOR: Record<string, string> = { available: '#059669', on_route: '#0d9488', on_break: '#d97706', offline: '#64748b' };

export default function LiveMap() {
  const { data, reload, setData } = useApi<any>('/live/map');
  const [selected, setSelected] = useState<number | null>(null);
  const [follow, setFollow] = useState(true);
  const [showStops, setShowStops] = useState(true);
  const [branch, setBranch] = useState('');
  const [q, setQ] = useState('');
  useInterval(reload, 60000);
  useLive('location', (d) => setData((x: any) => x && { ...x, drivers: x.drivers.map((dr: any) => (dr.id === d.driver_id ? { ...dr, lat: d.lat, lng: d.lng, speed: d.speed, heading: d.heading, last_seen_at: d.at } : dr)) }));
  useLive('shipment', () => reload());

  const drivers: any[] = useMemo(() => (data?.drivers || []).filter((d: any) => (!branch || d.branch_name === branch) && (!q || d.name.includes(q) || (d.plate || '').includes(q))), [data, branch, q]);
  const stale = (d: any) => !d.last_seen_at || Date.now() - new Date(d.last_seen_at).getTime() > 15 * 60000;

  const markers = useMemo<MapMarker[]>(() => {
    if (!data) return [];
    const m: MapMarker[] = data.branches.map((b: any) => ({ id: `b${b.id}`, kind: 'branch', lat: b.lat, lng: b.lng, popup: b.name }));
    if (showStops) {
      for (const s of data.shipments) {
        if (selected && s.driver_id !== selected) continue;
        m.push({ id: `s${s.id}`, kind: 'stop', lat: s.lat, lng: s.lng, seq: selected ? s.run_seq : undefined, color: s.status === 'failed_attempt' ? '#e11d48' : s.status === 'pickup_assigned' ? '#6a4ce2' : '#0d9488', popup: `<b>${s.tracking_no}</b><br/>${s.recipient_name}` });
      }
    }
    for (const d of drivers) m.push({ id: `d${d.id}`, kind: 'driver', lat: d.lat, lng: d.lng, label: d.name.split(' ')[0], heading: d.heading, color: stale(d) ? '#94a3b8' : COLOR[d.status], active: !stale(d) && d.status === 'on_route', onClick: () => setSelected(d.id), popup: `<b>${d.name}</b><br/>${d.plate || ''}` });
    return m;
  }, [data, drivers, showStops, selected]);

  if (!data) return <Loading />;
  const branchNames = [...new Set(data.drivers.map((d: any) => d.branch_name))].filter(Boolean) as string[];
  const sel = data.drivers.find((d: any) => d.id === selected);
  const counts = { on_route: drivers.filter((d) => d.status === 'on_route').length, available: drivers.filter((d) => d.status === 'available').length };

  return (
    <div className="space-y-4">
      <PageHeader title="الخريطة الحية" subtitle={`${drivers.length} مندوب • ${counts.on_route} في جولة • ${counts.available} متاح • ${data.shipments.length} شحنة نشطة`} actions={
        <div className="flex flex-wrap items-center gap-3">
          <Toggle checked={showStops} onChange={setShowStops} label="إظهار الشحنات" />
          <Select className="min-w-0 flex-1 sm:w-44 sm:flex-none" value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="">كل الفروع</option>
            {branchNames.map((b) => <option key={b} value={b}>{b}</option>)}
          </Select>
        </div>
      } />
      <div className="grid gap-4 xl:grid-cols-[320px_1fr]">
        <Card padded={false} className="order-2 xl:order-1">
          <div className="border-b border-slate-100 p-3"><Input icon={<Search className="size-4" />} value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث عن مندوب أو لوحة" /></div>
          <ul className="max-h-[640px] divide-y divide-slate-50 overflow-y-auto">
            {drivers.map((d) => {
              const VI = d.vehicle_type === 'motorcycle' ? Bike : d.vehicle_type === 'car' ? Car : Truck;
              return (
                <li key={d.id} onClick={() => setSelected(d.id === selected ? null : d.id)} className={cx('flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-slate-50', selected === d.id && 'bg-brand-50')}>
                  <div className="relative"><Avatar name={d.name} className="size-9" /><span className={cx('absolute -bottom-0.5 -left-0.5 size-3 rounded-full border-2 border-white', stale(d) ? 'bg-slate-300' : d.status === 'on_route' ? 'bg-brand-500' : d.status === 'available' ? 'bg-emerald-500' : 'bg-amber-500')} /></div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{d.name}</p>
                    <p className="flex items-center gap-1 truncate text-xs text-slate-400"><VI className="size-3" />{d.plate} • {d.active_count} نشطة • ✔ {d.delivered_today}</p>
                  </div>
                  <span className="text-[11px] text-slate-400">{ago(d.last_seen_at)}</span>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card padded={false} className="relative order-1 overflow-hidden xl:order-2">
          <MapView markers={markers} className="h-[70vh] min-h-[480px]" fitKey={`${branch}`} follow={follow && selected ? `d${selected}` : null} />
          {sel && (
            <div className="absolute inset-x-3 bottom-3 z-[500] rounded-2xl bg-white/95 p-4 shadow-xl backdrop-blur sm:inset-x-auto sm:right-3 sm:w-80">
              <div className="flex items-center gap-3">
                <Avatar name={sel.name} />
                <div className="min-w-0 flex-1">
                  <Link to={`/app/drivers/${sel.id}`} className="font-semibold text-slate-900 hover:underline">{sel.name}</Link>
                  <p className="text-xs text-slate-500">{sel.branch_name} • {sel.plate}</p>
                </div>
                <Badge tone={TONE[sel.status]} dot>{DRIVER_STATUS[sel.status as keyof typeof DRIVER_STATUS]}</Badge>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-xl bg-slate-50 p-2"><p className="text-lg font-bold">{sel.active_count}</p>نشطة</div>
                <div className="rounded-xl bg-slate-50 p-2"><p className="text-lg font-bold text-emerald-600">{sel.delivered_today}</p>سُلّمت اليوم</div>
                <div className="rounded-xl bg-slate-50 p-2"><p className="flex items-center justify-center gap-1 text-lg font-bold"><Gauge className="size-4 text-slate-400" />{Math.round(sel.speed || 0)}</p>كم/س</div>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                <span>{sel.run_code ? <>جولة <span className="ltr num">{sel.run_code}</span></> : 'لا توجد جولة نشطة'} • {sel.location_source === 'gps_device' ? 'جهاز GPS' : 'تطبيق المندوب'}</span>
                <span className="flex gap-2">
                  <button onClick={() => setFollow((f) => !f)} title="تتبع" className={cx('rounded-lg p-1.5', follow ? 'bg-brand-100 text-brand-700' : 'text-slate-400 hover:bg-slate-100')}><Crosshair className="size-4" /></button>
                  <a href={telHref(sel.phone)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><Phone className="size-4" /></a>
                </span>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
