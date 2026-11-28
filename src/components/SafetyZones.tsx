// Geofences (restricted areas, work sites, speed zones) and journey management.
import L from 'leaflet';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeviceInfo } from '../types/fleet.ts';
import { api, btnCls, btnGhost, Card, Field, fmtTime, inputCls, KIND_COLORS, KIND_LABELS, Message, type Geofence, type Role } from './SafetyCommon.tsx';

interface Company { id: string; name: string }

function useCompanies(role: Role) {
  const [companies, setCompanies] = useState<Company[]>([]);
  useEffect(() => {
    if (role !== 'admin') return;
    void api<{ companies: Company[] }>('/api/admin/companies').then(d => setCompanies(d.companies || [])).catch(() => undefined);
  }, [role]);
  return companies;
}

const emptyFence = { id: 0, name: '', kind: 'site' as Geofence['kind'], shape: 'circle' as Geofence['shape'], centerLat: null as number | null, centerLon: null as number | null, radiusM: 500, polygon: [] as [number, number][], speedLimitKmh: '' as number | '', enabled: true, companyId: '' };

export function SafetyGeofences({ role }: { role: Role }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const draft = useRef<L.LayerGroup | null>(null);
  const [fences, setFences] = useState<Geofence[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [form, setForm] = useState({ ...emptyFence });
  const [message, setMessage] = useState<{ text: string; error?: boolean }>({ text: '' });
  const companies = useCompanies(role);
  const formRef = useRef(form);
  formRef.current = form;

  const load = useCallback(async () => {
    try {
      const d = await api<{ geofences: Geofence[]; canEdit: boolean }>('/api/safety/geofences');
      setFences(d.geofences);
      setCanEdit(d.canEdit);
    } catch (e) { setMessage({ text: String(e instanceof Error ? e.message : e), error: true }); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current).setView([29.5, 17.5], 6);
    L.control.layers({
      'الشوارع': L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(m),
      'الأقمار الصناعية': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics' }),
    }, {}, { position: 'topright' }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    draft.current = L.layerGroup().addTo(m);
    m.on('click', (e: L.LeafletMouseEvent) => {
      const f = formRef.current;
      const p: [number, number] = [Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6))];
      if (f.shape === 'circle') setForm({ ...f, centerLat: p[0], centerLon: p[1] });
      else setForm({ ...f, polygon: [...f.polygon, p] });
    });
    map.current = m;
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    return () => { ro.disconnect(); m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const g = layer.current, m = map.current;
    if (!g || !m) return;
    g.clearLayers();
    const bounds: L.LatLngExpression[] = [];
    for (const f of fences) {
      const style = { color: KIND_COLORS[f.kind], weight: 2, fillOpacity: f.enabled ? 0.18 : 0.04, dashArray: f.enabled ? undefined : '6 6' };
      let shape: L.Path | null = null;
      if (f.shape === 'circle' && f.centerLat !== null && f.centerLon !== null && f.radiusM) {
        shape = L.circle([f.centerLat, f.centerLon], { ...style, radius: f.radiusM });
        bounds.push([f.centerLat, f.centerLon]);
      } else if (f.polygon?.length) {
        shape = L.polygon(f.polygon, style);
        bounds.push(...f.polygon);
      }
      if (!shape) continue;
      shape.bindTooltip(f.name + ' — ' + KIND_LABELS[f.kind] + (f.speedLimitKmh ? ' · ' + f.speedLimitKmh + ' كم/س' : ''));
      shape.on('click', (ev: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(ev);
        setForm({ id: f.id, name: f.name, kind: f.kind, shape: f.shape, centerLat: f.centerLat, centerLon: f.centerLon, radiusM: f.radiusM || 500, polygon: f.polygon || [], speedLimitKmh: f.speedLimitKmh ?? '', enabled: f.enabled, companyId: f.companyId || '' });
      });
      shape.addTo(g);
    }
    if (bounds.length) m.fitBounds(L.latLngBounds(bounds), { padding: [30, 30], maxZoom: 13 });
  }, [fences]);

  useEffect(() => {
    const g = draft.current;
    if (!g) return;
    g.clearLayers();
    const style = { color: '#38bdf8', weight: 3, dashArray: '4 4', fillOpacity: 0.1 };
    if (form.shape === 'circle' && form.centerLat !== null && form.centerLon !== null) L.circle([form.centerLat, form.centerLon], { ...style, radius: Number(form.radiusM) || 1 }).addTo(g);
    if (form.shape === 'polygon' && form.polygon.length) (form.polygon.length >= 3 ? L.polygon(form.polygon, style) : L.polyline(form.polygon, style)).addTo(g);
  }, [form]);

  const save = async () => {
    const body = { name: form.name, kind: form.kind, shape: form.shape, centerLat: form.centerLat, centerLon: form.centerLon, radiusM: Number(form.radiusM), polygon: form.polygon, speedLimitKmh: form.speedLimitKmh === '' ? null : Number(form.speedLimitKmh), enabled: form.enabled, companyId: form.companyId || null };
    try {
      if (form.id) await api('/api/safety/geofences/' + form.id, { method: 'PUT', body });
      else await api('/api/safety/geofences', { method: 'POST', body });
      setMessage({ text: 'تم حفظ المنطقة' });
      setForm({ ...emptyFence });
      await load();
    } catch (e) { setMessage({ text: String(e instanceof Error ? e.message : e), error: true }); }
  };
  const remove = async () => {
    if (!form.id || !confirm('حذف المنطقة "' + form.name + '"؟')) return;
    try { await api('/api/safety/geofences/' + form.id, { method: 'DELETE' }); setForm({ ...emptyFence }); await load(); } catch (e) { setMessage({ text: String(e instanceof Error ? e.message : e), error: true }); }
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
      <Card title="خريطة المناطق" actions={<span className="text-xs text-slate-400">🔴 محظورة · 🟢 مواقع عمل · 🟠 مناطق سرعة</span>}>
        <div ref={el} style={{ height: 'clamp(360px,60vh,640px)', borderRadius: 12, zIndex: 0 }} />
        {canEdit && <p className="mt-2 text-xs text-slate-400">{form.shape === 'circle' ? 'انقر على الخريطة لتحديد مركز الدائرة.' : 'انقر على الخريطة لإضافة رؤوس المضلع (3 نقاط على الأقل).'} انقر على منطقة موجودة لتعديلها.</p>}
      </Card>
      <div className="space-y-4">
        {canEdit && (
          <Card title={form.id ? 'تعديل منطقة' : 'منطقة جديدة'}>
            <div className="space-y-3">
              <Field label="الاسم"><input className={inputCls} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="مثال: حقل الشرارة - البوابة الرئيسية" /></Field>
              <Field label="النوع" hint={form.kind === 'restricted' ? 'تنبيه حرج فور دخول أي مركبة' : form.kind === 'site' ? 'تسجيل الدخول والخروج، ويمكن استخدامها وجهة للرحلات' : 'تطبيق حد سرعة خاص داخل المنطقة'}>
                <select className={inputCls} value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value as Geofence['kind'] })}>{Object.entries(KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              </Field>
              <Field label="الشكل">
                <div className="flex gap-2">{(['circle', 'polygon'] as const).map(s => <button key={s} type="button" className={form.shape === s ? btnCls : btnGhost} onClick={() => setForm({ ...form, shape: s })}>{s === 'circle' ? 'دائرة' : 'مضلع'}</button>)}</div>
              </Field>
              {form.shape === 'circle' ? (
                <>
                  <p className="text-xs text-slate-400">المركز: {form.centerLat !== null ? form.centerLat + ', ' + form.centerLon : 'لم يحدد بعد'}</p>
                  <Field label="نصف القطر (متر)"><input className={inputCls} type="number" min={20} max={200000} value={form.radiusM} onChange={e => setForm({ ...form, radiusM: Number(e.target.value) })} /></Field>
                </>
              ) : (
                <div className="flex items-center justify-between text-xs text-slate-400"><span>{form.polygon.length} نقطة</span><button type="button" className={btnGhost + ' text-xs'} onClick={() => setForm({ ...form, polygon: form.polygon.slice(0, -1) })}>تراجع عن آخر نقطة</button></div>
              )}
              <Field label="حد السرعة داخل المنطقة (اختياري)"><input className={inputCls} type="number" min={5} max={200} value={form.speedLimitKmh} onChange={e => setForm({ ...form, speedLimitKmh: e.target.value === '' ? '' : Number(e.target.value) })} placeholder="مثال: 40" /></Field>
              {role === 'admin' && !form.id && (
                <Field label="الشركة" hint="بدون شركة = تطبق على كل الأسطول">
                  <select className={inputCls} value={form.companyId} onChange={e => setForm({ ...form, companyId: e.target.value })}><option value="">كل الشركات</option>{companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                </Field>
              )}
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.enabled} onChange={e => setForm({ ...form, enabled: e.target.checked })} /> مفعلة</label>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnCls} onClick={() => void save()}>حفظ</button>
                {form.id ? <button type="button" className={btnGhost + ' text-red-300'} onClick={() => void remove()}>حذف</button> : null}
                <button type="button" className={btnGhost} onClick={() => setForm({ ...emptyFence })}>جديد</button>
              </div>
              <Message text={message.text} error={message.error} />
            </div>
          </Card>
        )}
        <Card title={'المناطق (' + fences.length + ')'}>
          {fences.length ? fences.map(f => (
            <div key={f.id} className="mb-2 flex items-center justify-between rounded-lg bg-slate-800 p-2 text-sm">
              <span><i style={{ color: KIND_COLORS[f.kind] }}>●</i> {f.name}{!f.enabled && ' (معطلة)'}</span>
              <small className="text-slate-400">{KIND_LABELS[f.kind]}{f.speedLimitKmh ? ' · ' + f.speedLimitKmh + ' كم/س' : ''}</small>
            </div>
          )) : <p className="text-slate-400">لا توجد مناطق. أضف مواقع الحقول والمناطق المحظورة.</p>}
        </Card>
      </div>
    </div>
  );
}

interface Journey {
  id: number; imei: string; vehicle: string; title: string; originName: string | null; driverName: string | null; destinationName: string | null;
  plannedStart: string; plannedEnd: string; graceMinutes: number; status: string; startedAt: string | null; completedAt: string | null; createdBy: string | null;
}
const STATUS: Record<string, [string, string]> = {
  planned: ['مخططة', 'text-sky-300'], active: ['جارية', 'text-emerald-300'], overdue: ['متأخرة', 'text-red-300'], completed: ['مكتملة', 'text-slate-300'], cancelled: ['ملغاة', 'text-slate-500'],
};
const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function SafetyJourneys({ role, devices }: { role: Role; devices: DeviceInfo[] }) {
  const manager = role === 'admin' || role === 'company_admin';
  const [journeys, setJourneys] = useState<Journey[]>([]);
  const [fences, setFences] = useState<Geofence[]>([]);
  const [drivers, setDrivers] = useState<{ id: number; name: string }[]>([]);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>({ text: '' });
  const now = new Date();
  const [form, setForm] = useState({ imei: '', title: '', originName: '', destinationGeofenceId: '', driverId: '', plannedStart: toLocalInput(now), plannedEnd: toLocalInput(new Date(now.getTime() + 4 * 3600_000)), graceMinutes: 30, notes: '' });
  const load = useCallback(async () => {
    try { setJourneys((await api<{ journeys: Journey[] }>('/api/safety/journeys')).journeys); } catch (e) { setMessage({ text: String(e instanceof Error ? e.message : e), error: true }); }
  }, []);
  useEffect(() => {
    void load();
    void api<{ geofences: Geofence[] }>('/api/safety/geofences').then(d => setFences(d.geofences.filter(f => f.kind === 'site' && f.enabled))).catch(() => undefined);
    if (manager) void api<{ drivers: { id: number; name: string }[] }>('/api/safety/drivers').then(d => setDrivers(d.drivers)).catch(() => undefined);
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load, manager]);
  const create = async () => {
    try {
      await api('/api/safety/journeys', { method: 'POST', body: { ...form, destinationGeofenceId: form.destinationGeofenceId ? Number(form.destinationGeofenceId) : null, driverId: form.driverId ? Number(form.driverId) : null, plannedStart: new Date(form.plannedStart).toISOString(), plannedEnd: new Date(form.plannedEnd).toISOString() } });
      setMessage({ text: 'تم اعتماد الرحلة. سيتم التنبيه إذا لم تصل المركبة في الموعد.' });
      setForm({ ...form, title: '', notes: '' });
      await load();
    } catch (e) { setMessage({ text: String(e instanceof Error ? e.message : e), error: true }); }
  };
  const setStatus = async (id: number, status: string) => {
    try { await api('/api/safety/journeys/' + id, { method: 'PATCH', body: { status } }); await load(); } catch (e) { setMessage({ text: String(e instanceof Error ? e.message : e), error: true }); }
  };
  return (
    <div className="space-y-4">
      {manager && (
        <Card title="اعتماد رحلة جديدة (Journey Management)">
          <p className="mb-3 text-xs text-slate-400">الرحلة تعتمد قبل الانطلاق. تكتمل تلقائياً عند دخول المركبة منطقة الوصول، وتطلق تنبيهاً حرجاً إذا تجاوزت موعد الوصول ومهلة السماح.</p>
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="المركبة"><select className={inputCls} value={form.imei} onChange={e => setForm({ ...form, imei: e.target.value })}><option value="">اختر</option>{devices.map(d => <option key={d.imei} value={d.imei}>{d.name || d.imei}</option>)}</select></Field>
            <Field label="السائق"><select className={inputCls} value={form.driverId} onChange={e => setForm({ ...form, driverId: e.target.value })}><option value="">غير محدد</option>{drivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
            <Field label="عنوان الرحلة"><input className={inputCls} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="نقل معدات إلى حقل الفيل" /></Field>
            <Field label="نقطة الانطلاق"><input className={inputCls} value={form.originName} onChange={e => setForm({ ...form, originName: e.target.value })} placeholder="القاعدة - طرابلس" /></Field>
            <Field label="منطقة الوصول" hint="من المناطق من نوع موقع عمل"><select className={inputCls} value={form.destinationGeofenceId} onChange={e => setForm({ ...form, destinationGeofenceId: e.target.value })}><option value="">بدون (إغلاق يدوي)</option>{fences.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></Field>
            <Field label="مهلة السماح (دقيقة)"><input className={inputCls} type="number" min={0} max={1440} value={form.graceMinutes} onChange={e => setForm({ ...form, graceMinutes: Number(e.target.value) })} /></Field>
            <Field label="موعد الانطلاق"><input className={inputCls} type="datetime-local" value={form.plannedStart} onChange={e => setForm({ ...form, plannedStart: e.target.value })} /></Field>
            <Field label="موعد الوصول المتوقع"><input className={inputCls} type="datetime-local" value={form.plannedEnd} onChange={e => setForm({ ...form, plannedEnd: e.target.value })} /></Field>
            <Field label="ملاحظات"><input className={inputCls} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></Field>
          </div>
          <button type="button" className={btnCls + ' mt-3'} onClick={() => void create()}>اعتماد الرحلة</button>
          <Message text={message.text} error={message.error} />
        </Card>
      )}
      <Card title={'الرحلات (' + journeys.length + ')'}>
        {!manager && <Message text={message.text} error={message.error} />}
        {journeys.length ? (
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-right text-sm">
              <thead className="bg-slate-800 text-slate-300"><tr>{['الحالة', 'الرحلة', 'المركبة', 'السائق', 'من', 'إلى', 'الانطلاق', 'الوصول المتوقع', 'اكتملت', ...(manager ? ['إجراء'] : [])].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
              <tbody>{journeys.map(j => (
                <tr key={j.id} className={'border-b border-slate-800 ' + (j.status === 'overdue' ? 'bg-red-950/40' : '')}>
                  <td className={'p-2 font-bold ' + (STATUS[j.status]?.[1] || '')}>{STATUS[j.status]?.[0] || j.status}</td>
                  <td className="p-2">{j.title}</td><td className="p-2">{j.vehicle}</td><td className="p-2">{j.driverName || '—'}</td>
                  <td className="p-2">{j.originName || '—'}</td><td className="p-2">{j.destinationName || '—'}</td>
                  <td className="p-2">{fmtTime(j.plannedStart)}</td><td className="p-2">{fmtTime(j.plannedEnd)}</td><td className="p-2">{fmtTime(j.completedAt)}</td>
                  {manager && <td className="flex gap-1 p-2">
                    {j.status === 'planned' && <button type="button" className={btnGhost + ' text-xs'} onClick={() => void setStatus(j.id, 'active')}>بدء</button>}
                    {['planned', 'active', 'overdue'].includes(j.status) && <button type="button" className={btnGhost + ' text-xs'} onClick={() => void setStatus(j.id, 'completed')}>وصلت</button>}
                    {['planned', 'active', 'overdue'].includes(j.status) && <button type="button" className={btnGhost + ' text-xs text-red-300'} onClick={() => void setStatus(j.id, 'cancelled')}>إلغاء</button>}
                  </td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="text-slate-400">لا توجد رحلات معتمدة</p>}
      </Card>
    </div>
  );
}
