import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Bike, Car, CheckSquare, MapPin, Package, Route, Search, Sparkles, Square, Truck, Wand2 } from 'lucide-react';
import { useApi, useLive } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { post } from '../../lib/api';
import { ago, date, money } from '../../lib/format';
import { DRIVER_STATUS, SERVICE_TYPES, VEHICLE_TYPES } from '../../../shared/domain';
import { Avatar, Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, StatusBadge, Tabs, Textarea, Toggle, cx, useAction } from '../../components/ui';
import MapView, { type MapMarker } from '../../components/MapView';

type Kind = 'delivery' | 'pickup' | 'transfer';
const DRIVER_TONE: Record<string, string> = { available: 'emerald', on_route: 'sky', on_break: 'amber', offline: 'slate' };

export default function Dispatch() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const { data: branches } = useApi<any[]>('/network/branches');
  const [branchId, setBranchId] = useState<string>(user?.branch_id ? String(user.branch_id) : '');
  useEffect(() => {
    if (!branchId && branches?.length) setBranchId(String(branches.find((b) => b.type === 'hub')?.id || branches[0].id));
  }, [branches, branchId]);
  const { data, error, loading, reload } = useApi<any>(branchId ? `/dispatch/board?branch_id=${branchId}` : null);
  useLive('shipment', () => reload());
  useLive('run', () => reload());
  const [kind, setKind] = useState<Kind>('delivery');
  const [selected, setSelected] = useState<Set<number>>(() => new Set((sp.get('ids') || '').split(',').map(Number).filter(Boolean)));
  const [zoneFilter, setZoneFilter] = useState('');
  const [q, setQ] = useState('');
  const [driverId, setDriverId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [autoOpen, setAutoOpen] = useState(false);
  const [view, setView] = useState<'list' | 'map'>('list');

  const list: any[] = useMemo(() => {
    if (!data) return [];
    const src = kind === 'delivery' ? data.readyDelivery : kind === 'pickup' ? data.readyPickup : data.readyTransfer;
    return src.filter((s: any) => (!zoneFilter || String(s.zone_id) === zoneFilter) && (!q || `${s.tracking_no} ${s.recipient_name} ${s.recipient_district || ''} ${s.sender_name}`.includes(q)));
  }, [data, kind, zoneFilter, q]);
  const zones = useMemo(() => {
    const m = new Map<number, { name: string; n: number }>();
    const src = data ? (kind === 'delivery' ? data.readyDelivery : kind === 'pickup' ? data.readyPickup : data.readyTransfer) : [];
    for (const s of src) m.set(s.zone_id, { name: s.zone_name, n: (m.get(s.zone_id)?.n || 0) + 1 });
    return [...m.entries()];
  }, [data, kind]);

  const selectedRows = list.filter((s) => selected.has(s.id));
  const toggle = (id: number) => setSelected((x) => { const n = new Set(x); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allSel = list.length > 0 && list.every((s) => selected.has(s.id));
  const totalKg = selectedRows.reduce((a, s) => a + Number(s.weight_kg), 0);
  const totalCod = selectedRows.reduce((a, s) => a + Number(s.cod_amount), 0);

  const markers: MapMarker[] = useMemo(() => {
    const m: MapMarker[] = list
      .map((s) => {
        const lat = kind === 'pickup' ? s.sender_lat : s.recipient_lat;
        const lng = kind === 'pickup' ? s.sender_lng : s.recipient_lng;
        return lat ? { id: s.id, lat, lng, kind: (kind === 'pickup' ? 'pickup' : 'destination') as MapMarker['kind'], active: selected.has(s.id), color: selected.has(s.id) ? '#0d9488' : '#94a3b8', label: s.recipient_name, onClick: () => toggle(s.id) } : null;
      })
      .filter(Boolean) as MapMarker[];
    for (const d of data?.drivers || []) if (d.last_lat) m.push({ id: `d${d.id}`, lat: d.last_lat, lng: d.last_lng, kind: 'driver', label: d.name, color: d.id === driverId ? '#f47230' : undefined });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, selected, data, driverId, kind]);

  const branch = branches?.find((b) => String(b.id) === branchId);

  return (
    <div className="space-y-5">
      <PageHeader
        title="التوزيع والجدولة"
        subtitle="اختر الشحنات الجاهزة ثم أسندها لمندوب في جولة، أو استخدم التوزيع الذكي"
        actions={
          <>
            <Select className="min-w-0 flex-1 sm:w-52 sm:flex-none" value={branchId} onChange={(e) => { setBranchId(e.target.value); setSelected(new Set()); }}>
              {branches?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
            <Button variant="secondary" icon={<Route className="size-4" />} to="/app/runs">الجولات</Button>
            <Button variant="dark" icon={<Wand2 className="size-4" />} onClick={() => setAutoOpen(true)}>توزيع ذكي</Button>
          </>
        }
      />
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data ? <Loading /> : data && (
        <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
          <Card padded={false}>
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 pt-3">
              <Tabs value={kind} onChange={(v) => { setKind(v); setSelected(new Set()); setZoneFilter(''); }} items={[
                { value: 'delivery', label: 'جاهزة للتوصيل', count: data.readyDelivery.length },
                { value: 'pickup', label: 'بانتظار الاستلام', count: data.readyPickup.length },
                { value: 'transfer', label: 'نقل لفرع آخر', count: data.readyTransfer.length },
              ]} />
              <div className="ms-auto mb-2 flex gap-1 rounded-xl bg-slate-100 p-1 text-xs">
                {(['list', 'map'] as const).map((v) => <button key={v} onClick={() => setView(v)} className={cx('rounded-lg px-3 py-1', view === v ? 'bg-white font-semibold shadow-sm' : 'text-slate-500')}>{v === 'list' ? 'قائمة' : 'خريطة'}</button>)}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
              <button onClick={() => setSelected(allSel ? new Set() : new Set(list.map((s) => s.id)))} className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100">
                {allSel ? <CheckSquare className="size-4 text-brand-600" /> : <Square className="size-4" />} تحديد الكل ({list.length})
              </button>
              <div className="w-56"><Input icon={<Search className="size-4" />} value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث…" /></div>
              <div className="flex flex-wrap gap-1.5">
                <ZoneChip active={!zoneFilter} onClick={() => setZoneFilter('')}>كل المناطق</ZoneChip>
                {zones.map(([id, z]) => <ZoneChip key={id} active={zoneFilter === String(id)} onClick={() => setZoneFilter(String(id))}>{z.name} <span className="opacity-60">{z.n}</span></ZoneChip>)}
              </div>
            </div>
            {view === 'map' ? (
              <MapView markers={markers} className="h-[560px]" center={branch?.lat ? [branch.lat, branch.lng] : undefined} fitKey={`${branchId}-${kind}-${zoneFilter}`} />
            ) : list.length === 0 ? (
              <Empty icon={<Sparkles className="size-8" />} title="لا توجد شحنات بانتظار التوزيع هنا" hint="كل الشحنات الجاهزة تم إسنادها 👌" />
            ) : (
              <ul className="max-h-[620px] divide-y divide-slate-50 overflow-y-auto">
                {list.map((s) => (
                  <li key={s.id} onClick={() => toggle(s.id)} className={cx('flex cursor-pointer items-start gap-3 px-4 py-3 transition hover:bg-slate-50', selected.has(s.id) && 'bg-brand-50/60')}>
                    <input type="checkbox" readOnly checked={selected.has(s.id)} className="mt-1 size-4 accent-brand-600" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link to={`/app/shipments/${s.id}`} onClick={(e) => e.stopPropagation()} className="ltr num text-sm font-semibold text-brand-700 hover:underline">{s.tracking_no}</Link>
                        <StatusBadge status={s.status} size="sm" />
                        {s.service_type !== 'standard' && <Badge tone={s.service_type === 'same_day' ? 'rose' : 'amber'}>{SERVICE_TYPES[s.service_type as keyof typeof SERVICE_TYPES].label}</Badge>}
                        {s.priority !== 'normal' && <Badge tone="rose">{s.priority === 'urgent' ? 'عاجل' : 'مرتفع'}</Badge>}
                        {s.attempts > 0 && <Badge tone="orange">محاولة {s.attempts + 1}</Badge>}
                      </div>
                      <p className="mt-1 truncate text-sm text-slate-700">
                        {kind === 'pickup' ? <>استلام من <b>{s.sender_name}</b> — {s.sender_address}</> : <><b>{s.recipient_name}</b> — {s.zone_name}{s.recipient_district ? `، ${s.recipient_district}` : ''}</>}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {kind === 'transfer' ? <>إلى: <b className="text-slate-600">{s.destination_branch_name}</b> • </> : null}
                        {s.weight_kg} كجم • {s.merchant_name || s.sender_name} • متوقع {date(s.expected_delivery)}
                      </p>
                    </div>
                    {s.cod_amount > 0 && <span className="num shrink-0 text-sm font-semibold text-slate-700">{money(s.cod_amount)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <div className="space-y-4 xl:sticky xl:top-20 xl:self-start">
            <Card className={cx(selected.size ? 'border-brand-200 ring-1 ring-brand-100' : '')}>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-slate-500">المحدد</p>
                  <p className="text-2xl font-bold text-slate-900">{selectedRows.length} <span className="text-sm font-normal text-slate-400">شحنة</span></p>
                </div>
                <Package className="size-8 text-brand-200" />
              </div>
              <div className="mt-2 flex gap-4 text-xs text-slate-500"><span>{totalKg.toFixed(1)} كجم</span><span>تحصيل {money(totalCod)}</span></div>
              <Button className="mt-4 w-full" disabled={!selectedRows.length} icon={<Truck className="size-4" />} onClick={() => setCreateOpen(true)}>
                {kind === 'pickup' ? 'إنشاء جولة استلام' : kind === 'transfer' ? 'إنشاء رحلة نقل' : 'إنشاء جولة توصيل'}
              </Button>
            </Card>
            <Card title="المندوبون" subtitle={`${data.drivers.filter((d: any) => d.status === 'available').length} متاح من ${data.drivers.length}`} padded={false}>
              <ul className="max-h-[440px] divide-y divide-slate-50 overflow-y-auto">
                {data.drivers.map((d: any) => {
                  const VIcon = d.vehicle_type === 'motorcycle' ? Bike : d.vehicle_type === 'car' ? Car : Truck;
                  return (
                    <li key={d.id} onClick={() => setDriverId(d.id === driverId ? null : d.id)} className={cx('flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-slate-50', driverId === d.id && 'bg-brand-50')}>
                      <Avatar name={d.name} className="size-9" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-800">{d.name}</p>
                        <p className="flex items-center gap-1 text-xs text-slate-400"><VIcon className="size-3" />{d.plate || '—'} • {d.active_count} نشطة • {d.delivered_today} اليوم</p>
                      </div>
                      <Badge tone={DRIVER_TONE[d.status]} dot>{DRIVER_STATUS[d.status as keyof typeof DRIVER_STATUS]}</Badge>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>
        </div>
      )}
      {data && (
        <CreateRunModal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          kind={kind}
          ids={selectedRows.map((s) => s.id)}
          drivers={data.drivers}
          branches={branches || []}
          branchId={Number(branchId)}
          defaultDriver={driverId}
          defaultToBranch={kind === 'transfer' ? selectedRows[0]?.destination_branch_id : undefined}
          onDone={(run) => { setCreateOpen(false); setSelected(new Set()); nav(`/app/runs/${run.id}`); }}
        />
      )}
      <AutoPlanModal open={autoOpen} onClose={() => setAutoOpen(false)} branchId={Number(branchId)} onDone={() => { setAutoOpen(false); reload(); nav('/app/runs?status=planned'); }} />
    </div>
  );
}

function ZoneChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button onClick={onClick} className={cx('rounded-full border px-2.5 py-1 text-xs transition', active ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-500 hover:border-slate-300')}>{children}</button>;
}

function CreateRunModal({ open, onClose, kind, ids, drivers, branches, branchId, defaultDriver, defaultToBranch, onDone }: {
  open: boolean; onClose: () => void; kind: Kind; ids: number[]; drivers: any[]; branches: any[]; branchId: number; defaultDriver: number | null; defaultToBranch?: number; onDone: (r: any) => void;
}) {
  const [driver, setDriver] = useState('');
  const [toBranch, setToBranch] = useState('');
  const [notes, setNotes] = useState('');
  const [startNow, setStartNow] = useState(true);
  const { run, busy } = useAction();
  useEffect(() => {
    if (open) {
      setDriver(defaultDriver ? String(defaultDriver) : '');
      setToBranch(defaultToBranch ? String(defaultToBranch) : '');
    }
  }, [open, defaultDriver, defaultToBranch]);
  const d = drivers.find((x) => String(x.id) === driver);
  return (
    <Modal open={open} onClose={onClose} title={`${kind === 'pickup' ? 'جولة استلام' : kind === 'transfer' ? 'رحلة نقل بين الفروع' : 'جولة توصيل'} — ${ids.length} شحنة`}
      footer={<Button loading={busy} disabled={!driver || (kind === 'transfer' && !toBranch)} onClick={async () => {
        const r = await run(() => post('/dispatch/runs', { type: kind, driver_id: Number(driver), branch_id: branchId, to_branch_id: toBranch ? Number(toBranch) : undefined, shipment_ids: ids, notes, start_now: startNow }), 'تم إنشاء الجولة');
        if (r) onDone(r);
      }}>إنشاء الجولة</Button>}>
      <div className="space-y-4">
        <Field label="المندوب" required>
          <Select value={driver} onChange={(e) => setDriver(e.target.value)}>
            <option value="">اختر…</option>
            {drivers.map((x) => <option key={x.id} value={x.id}>{x.name} — {DRIVER_STATUS[x.status as keyof typeof DRIVER_STATUS]} • {x.active_count} نشطة</option>)}
          </Select>
        </Field>
        {d && <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600"><MapPin className="ml-1 inline size-3.5" />{d.vehicle_type ? VEHICLE_TYPES[d.vehicle_type as keyof typeof VEHICLE_TYPES] : 'بدون مركبة'} {d.plate} • سعة {d.capacity_kg || '—'} كجم • آخر ظهور {ago(d.last_seen_at)}</p>}
        {kind === 'transfer' && (
          <Field label="الفرع المستلم" required>
            <Select value={toBranch} onChange={(e) => setToBranch(e.target.value)}>
              <option value="">اختر…</option>
              {branches.filter((b) => b.id !== branchId).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label="ملاحظات للمندوب"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <Toggle checked={startNow} onChange={setStartNow} label="بدء الجولة فوراً" hint={kind === 'delivery' ? 'تتحول الشحنات إلى "خرجت للتوصيل" ويُرسل للمستلمين رابط التتبع المباشر' : 'تبدأ الجولة ويظهر المسار للمندوب'} />
        <p className="text-xs text-slate-500">سيتم ترتيب نقاط التوقف تلقائياً حسب أقصر مسار من الفرع.</p>
      </div>
    </Modal>
  );
}

function AutoPlanModal({ open, onClose, branchId, onDone }: { open: boolean; onClose: () => void; branchId: number; onDone: () => void }) {
  const [max, setMax] = useState('25');
  const [preview, setPreview] = useState<any>(null);
  const { run, busy } = useAction();
  useEffect(() => { if (!open) setPreview(null); }, [open]);
  return (
    <Modal open={open} onClose={onClose} title="التوزيع الذكي للشحنات" footer={
      preview ? <Button loading={busy} disabled={!preview.proposals.length} onClick={async () => { if (await run(() => post('/dispatch/auto-plan', { branch_id: branchId, max_per_driver: Number(max) }), 'تم إنشاء الجولات المخططة')) onDone(); }}>اعتماد وإنشاء {preview.proposals.length} جولة</Button>
        : <Button loading={busy} onClick={async () => { const r = await run(() => post('/dispatch/auto-plan', { branch_id: branchId, max_per_driver: Number(max), dry_run: true })); if (r) setPreview(r); }}>معاينة الخطة</Button>
    }>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">يجمع النظام الشحنات الجاهزة في الفرع حسب المناطق، ويوزعها على المندوبين المتاحين مع مراعاة الحمولة والسعة وأولوية الخدمات السريعة.</p>
        <Field label="الحد الأقصى للشحنات لكل مندوب"><Input type="number" min="1" value={max} onChange={(e) => { setMax(e.target.value); setPreview(null); }} /></Field>
        {preview && (
          <div className="space-y-2">
            {preview.proposals.map((p: any) => (
              <div key={p.driver_id} className="flex items-center justify-between rounded-xl border border-slate-100 p-3 text-sm">
                <span className="flex items-center gap-2"><Avatar name={p.driver_name} className="size-8" />{p.driver_name}</span>
                <span className="text-slate-500">{p.count} شحنة • {Number(p.weight).toFixed(1)} كجم</span>
              </div>
            ))}
            {preview.unassigned > 0 && <p className="text-xs text-amber-700">{preview.unassigned} شحنة لن تُسند (تجاوز السعة) — زد الحد أو أضف مندوبين.</p>}
          </div>
        )}
      </div>
    </Modal>
  );
}
