import { useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, CheckCheck, Phone, Play, Printer, X, XCircle } from 'lucide-react';
import { useApi, useLive } from '../../lib/hooks';
import { post } from '../../lib/api';
import { ago, dateTime, money, telHref } from '../../lib/format';
import { RUN_STATUS, RUN_TYPES } from '../../../shared/domain';
import { Badge, Button, Card, ErrorBox, KV, Loading, PageHeader, Stat, StatusBadge, useAction, useToast } from '../../components/ui';
import MapView, { type MapMarker } from '../../components/MapView';
import { RUN_TONE, RUN_TYPE_TONE } from './Runs';

export default function RunDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data: r, error, loading, reload, setData } = useApi<any>(`/dispatch/runs/${id}`);
  const { run, busy } = useAction();
  const { confirm } = useToast();
  useLive('shipment', (d) => r?.shipments?.some((s: any) => s.id === d?.id) && reload());
  useLive('location', (d) => r && d?.driver_id === r.driver_id && r.status === 'in_progress' && setData((x: any) => x && { ...x, last_lat: d.lat, last_lng: d.lng, last_seen_at: new Date().toISOString(), track: [...x.track, { lat: d.lat, lng: d.lng }] }));
  useLive('run', (d) => d?.id === Number(id) && reload());

  const markers = useMemo<MapMarker[]>(() => {
    if (!r) return [];
    const m: MapMarker[] = [];
    if (r.branch_lat) m.push({ id: 'branch', kind: 'branch', lat: r.branch_lat, lng: r.branch_lng, popup: r.branch_name });
    r.shipments.forEach((s: any, i: number) => {
      const lat = r.type === 'pickup' ? s.sender_lat : s.recipient_lat;
      const lng = r.type === 'pickup' ? s.sender_lng : s.recipient_lng;
      if (lat) m.push({ id: s.id, kind: 'stop', lat, lng, seq: s.run_seq || i + 1, color: s.status === 'delivered' || s.status === 'picked_up' ? '#059669' : s.status === 'failed_attempt' ? '#e11d48' : '#0d9488', popup: `${s.recipient_name} — ${s.tracking_no}` });
    });
    if (r.last_lat && r.status === 'in_progress') m.push({ id: 'driver', kind: 'driver', lat: r.last_lat, lng: r.last_lng, label: r.driver_name });
    return m;
  }, [r]);

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !r) return <Loading />;
  const done = r.shipments.filter((s: any) => ['delivered', 'picked_up', 'at_hub', 'returned'].includes(s.status)).length;
  const failed = r.shipments.filter((s: any) => s.status === 'failed_attempt').length;
  const cod = r.shipments.reduce((a: number, s: any) => a + (s.cod_status === 'collected' || s.cod_status === 'handed_over' ? Number(s.cod_amount) : 0), 0);
  const codTotal = r.shipments.reduce((a: number, s: any) => a + Number(s.cod_amount), 0);

  const move = async (idx: number, dir: -1 | 1) => {
    const ids = r.shipments.map((s: any) => s.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    const d = await run(() => post(`/dispatch/runs/${r.id}/reorder`, { order: ids }));
    if (d) setData(d);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        back="/app/runs"
        title={<span className="flex items-center gap-3"><span className="ltr num">{r.code}</span><Badge tone={RUN_TYPE_TONE[r.type]}>{RUN_TYPES[r.type as keyof typeof RUN_TYPES]}</Badge><Badge tone={RUN_TONE[r.status]} dot>{RUN_STATUS[r.status as keyof typeof RUN_STATUS]}</Badge></span>}
        subtitle={`${r.branch_name}${r.to_branch_name ? ` ← ${r.to_branch_name}` : ''} • أنشأها ${r.created_by_name || 'النظام'} ${dateTime(r.created_at)}`}
        actions={
          <>
            <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.open(`/print/run/${r.id}`, '_blank')}>كشف الجولة</Button>
            {r.status === 'planned' && <Button variant="secondary" icon={<XCircle className="size-4" />} loading={busy} onClick={async () => { if (await confirm({ title: 'إلغاء الجولة؟', body: 'ستعود الشحنات إلى قائمة التوزيع.', danger: true })) { if (await run(() => post(`/dispatch/runs/${r.id}/cancel`), 'تم إلغاء الجولة')) nav('/app/runs'); } }}>إلغاء</Button>}
            {r.status === 'planned' && <Button icon={<Play className="size-4" />} loading={busy} onClick={async () => { const d = await run(() => post(`/dispatch/runs/${r.id}/start`), 'بدأت الجولة'); if (d) setData(d); }}>بدء الجولة</Button>}
            {r.status === 'in_progress' && <Button variant="success" icon={<CheckCheck className="size-4" />} loading={busy} onClick={async () => { if (await confirm({ title: 'إنهاء الجولة؟', body: 'الشحنات غير المسلّمة ستعود للمستودع تلقائياً.' })) { const d = await run(() => post(`/dispatch/runs/${r.id}/complete`), 'تم إنهاء الجولة'); if (d) setData(d); } }}>إنهاء الجولة</Button>}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat label="الشحنات" value={r.shipments.length} />
        <Stat label="تمت" value={done} tone="emerald" sub={r.shipments.length ? `${Math.round((done / r.shipments.length) * 100)}%` : undefined} />
        <Stat label="محاولات فاشلة" value={failed} tone="rose" />
        <Stat label="التحصيل" value={money(cod)} tone="amber" sub={`من ${money(codTotal)}`} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_420px]">
        <Card padded={false} className="overflow-hidden">
          <MapView markers={markers} paths={[...(r.track.length > 1 ? [{ points: r.track.map((p: any) => [p.lat, p.lng] as [number, number]), color: '#257de0' }] : []), ...(markers.filter((m) => m.kind === 'stop').length > 1 ? [{ points: markers.filter((m) => m.kind === 'stop').map((m) => [m.lat, m.lng] as [number, number]), color: '#94a3b8', dashed: true }] : [])]} className="h-[520px]" fitKey={r.id} />
          <div className="flex flex-wrap gap-6 border-t border-slate-100 p-4 text-sm">
            <KV label="المندوب"><Link to={`/app/drivers/${r.driver_id}`} className="text-brand-700 hover:underline">{r.driver_name}</Link> <a href={telHref(r.driver_phone)} className="text-slate-400"><Phone className="inline size-3.5" /></a></KV>
            <KV label="المركبة">{r.plate || '—'}</KV>
            <KV label="آخر موقع">{ago(r.last_seen_at)}</KV>
            {r.started_at && <KV label="البدء">{dateTime(r.started_at)}</KV>}
            {r.completed_at && <KV label="الانتهاء">{dateTime(r.completed_at)}</KV>}
            {r.notes && <KV label="ملاحظات">{r.notes}</KV>}
          </div>
        </Card>

        <Card title="نقاط التوقف" subtitle="مرتبة حسب أقصر مسار — يمكنك تعديل الترتيب" padded={false}>
          <ol className="max-h-[600px] divide-y divide-slate-50 overflow-y-auto">
            {r.shipments.map((s: any, i: number) => (
              <li key={s.id} className="flex items-start gap-3 px-4 py-3">
                <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">{s.run_seq || i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link to={`/app/shipments/${s.id}`} className="ltr num text-sm font-semibold text-brand-700 hover:underline">{s.tracking_no}</Link>
                    <StatusBadge status={s.status} size="sm" />
                  </div>
                  <p className="mt-0.5 truncate text-sm text-slate-700">{r.type === 'pickup' ? s.sender_name : s.recipient_name}</p>
                  <p className="truncate text-xs text-slate-400">{r.type === 'pickup' ? s.sender_address : `${s.recipient_district || ''} ${s.recipient_address}`}</p>
                  {s.cod_amount > 0 && <p className="num text-xs font-semibold text-amber-700">تحصيل {money(s.cod_amount)}</p>}
                </div>
                {['planned', 'in_progress'].includes(r.status) && (
                  <div className="flex shrink-0 flex-col gap-0.5">
                    <button disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30" title="لأعلى"><ArrowUp className="size-3.5" /></button>
                    <button disabled={i === r.shipments.length - 1} onClick={() => move(i, 1)} className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30" title="لأسفل"><ArrowDown className="size-3.5" /></button>
                    {!['delivered', 'picked_up'].includes(s.status) && <button onClick={async () => { if (await confirm({ title: 'إزالة الشحنة من الجولة؟', danger: true })) { const d = await run(() => post(`/dispatch/runs/${r.id}/remove`, { shipment_id: s.id }), 'أُزيلت الشحنة'); if (d) setData(d); } }} className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="إزالة"><X className="size-3.5" /></button>}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}
