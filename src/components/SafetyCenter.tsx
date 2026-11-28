// HSE safety centre: overview, alerts, zones, journeys, drivers, reports and settings.
import { useCallback, useEffect, useState } from 'react';
import type { DeviceInfo } from '../types/fleet.ts';
import { api, btnCls, btnGhost, Card, escapeHtml, fmtTime, GradeBadge, inputCls, Kpi, mapLink, Message, rangeQuery, SeverityBadge, type Role, type SafetyEvent, type ScoreRow } from './SafetyCommon.tsx';
import { SafetyGeofences, SafetyJourneys } from './SafetyZones.tsx';
import { SafetyDrivers, SafetySettingsPanel, SafetyAudit } from './SafetyAdmin.tsx';

interface Summary {
  vehicles: number;
  distanceKm: number;
  drivingHours: number;
  idleHours: number;
  idleShare: number | null;
  violations: number;
  violationsPer100Km: number | null;
  fleetScore: number;
  fleetGrade: string;
  severity: Record<string, number>;
  counts: Record<string, number>;
  labels: Record<string, string>;
  unacknowledgedCritical: number;
  worstDrivers: ScoreRow[];
}

type Tab = 'overview' | 'events' | 'zones' | 'journeys' | 'drivers' | 'reports' | 'settings' | 'audit';

export function SafetyCenter({ role, devices }: { role: Role; devices: DeviceInfo[] }) {
  const manager = role === 'admin' || role === 'company_admin';
  const [tab, setTab] = useState<Tab>('overview');
  const [days, setDays] = useState(7);
  const tabs: [Tab, string][] = [
    ['overview', 'لوحة السلامة'],
    ['events', 'التنبيهات والمخالفات'],
    ['zones', 'المناطق الجغرافية'],
    ['journeys', 'إدارة الرحلات'],
    ['drivers', 'السائقون وتقييمهم'],
    ['reports', 'التقارير'],
    ...(manager ? ([['settings', 'قواعد السلامة والإشعارات'], ['audit', 'سجل التدقيق']] as [Tab, string][]) : []),
  ];
  return (
    <div dir="rtl" className="space-y-4">
      <section className="zf-blue-command rounded-2xl p-4 text-white">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs tracking-widest text-cyan-300">ZAINFLEET HSE</p>
            <h2 className="text-2xl font-bold">مركز السلامة وإدارة الأسطول</h2>
            <p className="text-sm text-slate-300">السرعة · السلوك · الإرهاق · المناطق · الرحلات · الوقود · الاستغاثة</p>
          </div>
          <label className="text-sm">
            الفترة{' '}
            <select className="rounded-lg border border-slate-600 bg-slate-800 p-2" value={days} onChange={e => setDays(Number(e.target.value))}>
              <option value={1}>آخر 24 ساعة</option>
              <option value={7}>آخر 7 أيام</option>
              <option value={30}>آخر 30 يوماً</option>
              <option value={90}>آخر 90 يوماً</option>
            </select>
          </label>
        </div>
        <nav className="mt-4 flex flex-wrap gap-2">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" onClick={() => setTab(id)} className={'rounded-xl border px-3 py-2 text-sm font-bold ' + (tab === id ? 'border-cyan-400 bg-cyan-900' : 'border-slate-700 bg-slate-800 text-slate-200')}>
              {label}
            </button>
          ))}
        </nav>
      </section>
      {tab === 'overview' && <SafetyOverview days={days} manager={manager} onOpenEvents={() => setTab('events')} />}
      {tab === 'events' && <SafetyEvents days={days} manager={manager} devices={devices} />}
      {tab === 'zones' && <SafetyGeofences role={role} />}
      {tab === 'journeys' && <SafetyJourneys role={role} devices={devices} />}
      {tab === 'drivers' && <SafetyDrivers days={days} role={role} />}
      {tab === 'reports' && <SafetyReports days={days} />}
      {tab === 'settings' && manager && <SafetySettingsPanel role={role} />}
      {tab === 'audit' && manager && <SafetyAudit />}
    </div>
  );
}

function AckButton({ event, onDone }: { event: SafetyEvent; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  if (event.acknowledgedAt) return <small className="text-emerald-300">✓ {event.acknowledgedBy}{event.ackNote ? ' — ' + event.ackNote : ''}</small>;
  if (!open) return <button type="button" className={btnGhost + ' text-xs'} onClick={() => setOpen(true)}>معالجة</button>;
  return (
    <span className="flex gap-1">
      <input className={inputCls + ' text-xs'} placeholder="الإجراء المتخذ" value={note} onChange={e => setNote(e.target.value)} />
      <button type="button" disabled={busy} className={btnCls + ' text-xs'} onClick={async () => {
        setBusy(true);
        try { await api('/api/safety/events/' + event.id + '/ack', { method: 'POST', body: { note } }); onDone(); } catch (e) { alert(String(e)); } finally { setBusy(false); }
      }}>حفظ</button>
    </span>
  );
}

function EventsTable({ events, manager, reload }: { events: SafetyEvent[]; manager: boolean; reload: () => void }) {
  if (!events.length) return <p className="text-slate-400">لا توجد أحداث في هذه الفترة</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-right text-sm">
        <thead className="bg-slate-800 text-slate-300">
          <tr>{['الوقت', 'الحدث', 'الخطورة', 'المركبة', 'السائق', 'السرعة', 'التفاصيل', 'الموقع', 'المعالجة'].map(h => <th key={h} className="p-2">{h}</th>)}</tr>
        </thead>
        <tbody>
          {events.map(e => {
            const link = mapLink(e.latitude, e.longitude);
            const details = Object.entries(e.details || {}).filter(([k]) => !['source', 'test'].includes(k)).map(([k, v]) => k + ': ' + (typeof v === 'object' ? JSON.stringify(v) : String(v))).join(' · ');
            return (
              <tr key={e.id} className={'border-b border-slate-800 ' + (e.severity === 'critical' && !e.acknowledgedAt ? 'bg-red-950/40' : '')}>
                <td className="p-2">{fmtTime(e.occurredAt)}</td>
                <td className="p-2 font-bold">{e.typeLabel}</td>
                <td className="p-2"><SeverityBadge severity={e.severity} /></td>
                <td className="p-2">{e.vehicle}</td>
                <td className="p-2">{e.driver || '—'}</td>
                <td className="p-2">{e.speedKmh === null ? '—' : e.speedKmh + ' كم/س'}</td>
                <td className="max-w-[280px] truncate p-2 text-xs text-slate-300" title={details}>{details || '—'}</td>
                <td className="p-2">{link ? <a className="text-cyan-300 underline" href={link} target="_blank" rel="noreferrer">الخريطة</a> : '—'}</td>
                <td className="p-2">{manager ? <AckButton event={e} onDone={reload} /> : e.acknowledgedAt ? '✓' : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SafetyOverview({ days, manager, onOpenEvents }: { days: number; manager: boolean; onOpenEvents: () => void }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [critical, setCritical] = useState<SafetyEvent[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const [s, e] = await Promise.all([
        api<Summary>('/api/safety/summary?' + rangeQuery(days)),
        api<{ events: SafetyEvent[] }>('/api/safety/events?' + rangeQuery(Math.max(days, 30), { severity: 'critical', limit: '10' })),
      ]);
      setSummary(s);
      setCritical(e.events);
      setError('');
    } catch (err) { setError(String(err instanceof Error ? err.message : err)); }
  }, [days]);
  useEffect(() => { void load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);
  if (error) return <Message text={error} error />;
  if (!summary) return <p className="text-slate-400">جاري التحميل…</p>;
  const sorted = Object.entries(summary.counts).sort((a, b) => b[1] - a[1]);
  const max = sorted[0]?.[1] || 1;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="تقييم سلامة الأسطول" value={<GradeBadge score={summary.fleetScore} grade={summary.fleetGrade} />} hint="100 = دون مخالفات · يحسب لكل 100 كم" />
        <Kpi label="مخالفات لكل 100 كم" value={summary.violationsPer100Km ?? '—'} hint={summary.violations + ' مخالفة في الفترة'} color="#fbbf24" />
        <Kpi label="تنبيهات حرجة دون معالجة" value={summary.unacknowledgedCritical} hint="آخر 30 يوماً" color={summary.unacknowledgedCritical ? '#f87171' : '#4ade80'} />
        <Kpi label="المركبات المراقبة" value={summary.vehicles} />
        <Kpi label="المسافة المقطوعة" value={summary.distanceKm.toLocaleString() + ' كم'} color="#a5b4fc" />
        <Kpi label="ساعات القيادة" value={summary.drivingHours} color="#38bdf8" />
        <Kpi label="ساعات تشغيل دون حركة" value={summary.idleHours} hint={summary.idleShare === null ? undefined : summary.idleShare + '% من وقت التشغيل — هدر وقود'} color="#fbbf24" />
        <Kpi label="الأحداث حسب الخطورة" value={<span className="text-lg">🔴 {summary.severity.critical || 0} · 🟠 {summary.severity.warning || 0} · 🔵 {summary.severity.info || 0}</span>} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="الأحداث حسب النوع">
          {sorted.length ? sorted.map(([type, n]) => (
            <div key={type} className="mb-2">
              <div className="flex justify-between text-sm"><span>{summary.labels[type] || type}</span><b>{n}</b></div>
              <div className="mt-1 h-2 rounded bg-slate-800"><div className="h-2 rounded bg-cyan-500" style={{ width: (n / max) * 100 + '%' }} /></div>
            </div>
          )) : <p className="text-slate-400">لا توجد أحداث مسجلة في الفترة</p>}
        </Card>
        <Card title="السائقون الأكثر حاجة للمتابعة">
          {summary.worstDrivers.length ? (
            <table className="w-full text-right text-sm">
              <thead className="text-slate-400"><tr><th className="p-1">السائق</th><th className="p-1">التقييم</th><th className="p-1">كم</th><th className="p-1">مخالفات</th></tr></thead>
              <tbody>{summary.worstDrivers.map(d => <tr key={d.driverKey} className="border-t border-slate-800"><td className="p-1">{d.driver}</td><td className="p-1"><GradeBadge score={d.score} grade={d.grade} /></td><td className="p-1">{d.distanceKm}</td><td className="p-1">{d.violations}</td></tr>)}</tbody>
            </table>
          ) : <p className="text-slate-400">لا توجد بيانات قيادة بعد</p>}
        </Card>
      </div>
      <Card title="آخر التنبيهات الحرجة" actions={<button type="button" className={btnGhost} onClick={onOpenEvents}>كل التنبيهات ←</button>}>
        <EventsTable events={critical} manager={manager} reload={load} />
      </Card>
    </div>
  );
}

function SafetyEvents({ days, manager, devices }: { days: number; manager: boolean; devices: DeviceInfo[] }) {
  const [events, setEvents] = useState<SafetyEvent[]>([]);
  const [severity, setSeverity] = useState('');
  const [type, setType] = useState('');
  const [imei, setImei] = useState('');
  const [unack, setUnack] = useState(false);
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const params = { ...(severity ? { severity } : {}), ...(type ? { type } : {}), ...(imei ? { imei } : {}), ...(unack ? { unacknowledged: '1' } : {}) };
  const query = rangeQuery(days, params);
  const load = useCallback(async () => {
    try { setEvents((await api<{ events: SafetyEvent[] }>('/api/safety/events?' + query + '&limit=500')).events); setError(''); }
    catch (e) { setError(String(e instanceof Error ? e.message : e)); }
  }, [query]);
  useEffect(() => { void load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);
  useEffect(() => { void api<{ labels: Record<string, string> }>('/api/safety/summary?' + rangeQuery(1)).then(s => setLabels(s.labels)).catch(() => undefined); }, []);
  return (
    <Card title={'التنبيهات والمخالفات (' + events.length + ')'} actions={<a className={btnCls} href={'/api/safety/reports/events.csv?' + query}>تصدير Excel</a>}>
      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-5">
        <select className={inputCls} value={severity} onChange={e => setSeverity(e.target.value)}><option value="">كل الدرجات</option><option value="critical">حرج</option><option value="warning">تحذير</option><option value="info">معلومة</option></select>
        <select className={inputCls} value={type} onChange={e => setType(e.target.value)}><option value="">كل الأنواع</option>{Object.entries(labels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className={inputCls} value={imei} onChange={e => setImei(e.target.value)}><option value="">كل المركبات</option>{devices.map(d => <option key={d.imei} value={d.imei}>{d.name || d.imei}</option>)}</select>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={unack} onChange={e => setUnack(e.target.checked)} /> غير المعالجة فقط</label>
        <button type="button" className={btnGhost} onClick={() => void load()}>تحديث</button>
      </div>
      <Message text={error} error />
      <EventsTable events={events} manager={manager} reload={load} />
    </Card>
  );
}

function SafetyReports({ days }: { days: number }) {
  const [message, setMessage] = useState('');
  const q = rangeQuery(days);
  const printReport = async () => {
    const w = window.open('', '_blank');
    if (!w) { setMessage('اسمح بفتح النوافذ المنبثقة لطباعة التقرير'); return; }
    w.opener = null;
    try {
      const [s, sc, ev] = await Promise.all([
        api<Summary>('/api/safety/summary?' + q),
        api<{ drivers: ScoreRow[] }>('/api/safety/scorecard?' + q),
        api<{ events: SafetyEvent[] }>('/api/safety/events?' + q + '&severity=critical&limit=200'),
      ]);
      const rows = (cells: unknown[]) => '<tr>' + cells.map(c => '<td>' + escapeHtml(c) + '</td>').join('') + '</tr>';
      const period = new Date(Date.now() - days * 86400_000).toLocaleDateString('ar-LY') + ' — ' + new Date().toLocaleDateString('ar-LY');
      w.document.write(`<html lang="ar" dir="rtl"><meta charset="utf-8"><title>تقرير السلامة HSE</title><style>@page{size:A4;margin:12mm}body{font:12px Arial;color:#0f172a}h1{color:#075985;margin:0}h2{color:#075985;border-bottom:2px solid #075985;padding-bottom:4px;margin-top:22px}table{width:100%;border-collapse:collapse;margin-top:8px}td,th{border:1px solid #cbd5e1;padding:5px;text-align:right}th{background:#e0f2fe}.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:12px}.kpi{border:1px solid #cbd5e1;border-radius:8px;padding:8px}.kpi b{display:block;font-size:20px;color:#075985}tr{break-inside:avoid}</style>
<h1>ZainFleet — تقرير السلامة والصحة المهنية (HSE)</h1><p>الفترة: ${escapeHtml(period)} · عدد المركبات: ${s.vehicles}</p>
<div class="kpis"><div class="kpi">تقييم الأسطول<b>${s.fleetScore} (${escapeHtml(s.fleetGrade)})</b></div><div class="kpi">مخالفات / 100 كم<b>${escapeHtml(s.violationsPer100Km ?? '—')}</b></div><div class="kpi">المسافة<b>${s.distanceKm.toLocaleString()} كم</b></div><div class="kpi">ساعات القيادة<b>${s.drivingHours}</b></div><div class="kpi">ساعات الخمول<b>${s.idleHours}</b></div><div class="kpi">أحداث حرجة<b>${s.severity.critical || 0}</b></div><div class="kpi">تحذيرات<b>${s.severity.warning || 0}</b></div><div class="kpi">حرجة دون معالجة<b>${s.unacknowledgedCritical}</b></div></div>
<h2>الأحداث حسب النوع</h2><table><thead><tr><th>النوع</th><th>العدد</th></tr></thead><tbody>${Object.entries(s.counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => rows([s.labels[k] || k, n])).join('')}</tbody></table>
<h2>تقييم السائقين</h2><table><thead><tr><th>السائق</th><th>المركبات</th><th>التقييم</th><th>الدرجة</th><th>كم</th><th>ساعات القيادة</th><th>مخالفات</th></tr></thead><tbody>${sc.drivers.map(d => rows([d.driver, d.vehicles.join(' / '), d.score, d.grade, d.distanceKm, d.drivingHours, d.violations])).join('')}</tbody></table>
<h2>الأحداث الحرجة (${ev.events.length})</h2><table><thead><tr><th>الوقت</th><th>الحدث</th><th>المركبة</th><th>السائق</th><th>السرعة</th><th>المعالجة</th></tr></thead><tbody>${ev.events.map(e => rows([fmtTime(e.occurredAt), e.typeLabel, e.vehicle, e.driver, e.speedKmh, e.acknowledgedBy ? e.acknowledgedBy + (e.ackNote ? ' — ' + e.ackNote : '') : 'لم تعالج'])).join('')}</tbody></table>
<p style="margin-top:20px;color:#64748b">تم إنشاء التقرير آلياً من بيانات أجهزة التتبع بتاريخ ${escapeHtml(new Date().toLocaleString('ar-LY'))}.</p></html>`);
      w.document.close();
      w.focus();
      w.print();
      setMessage('اختر "حفظ بصيغة PDF" في نافذة الطباعة');
    } catch (e) { w.close(); setMessage(String(e instanceof Error ? e.message : e)); }
  };
  const reports: [string, string, string][] = [
    ['events.csv', 'سجل التنبيهات والمخالفات', 'كل حدث مع الوقت والمركبة والسائق والموقع والمعالجة'],
    ['scorecard.csv', 'تقييم السائقين', 'التقييم والمسافة وساعات القيادة وعدد كل نوع مخالفة'],
    ['daily.csv', 'الاستخدام اليومي للمركبات', 'المسافة وساعات القيادة والخمول لكل مركبة يومياً'],
  ];
  return (
    <div className="space-y-4">
      <Card title="تقرير السلامة الشامل (PDF)">
        <p className="mb-3 text-sm text-slate-300">تقرير جاهز للإدارة: مؤشرات السلامة، تقييم السائقين، والأحداث الحرجة ومعالجتها.</p>
        <button type="button" className={btnCls} onClick={() => void printReport()}>طباعة / حفظ PDF</button>
        <Message text={message} />
      </Card>
      <Card title="تقارير Excel">
        <div className="grid gap-3 md:grid-cols-3">
          {reports.map(([file, title, desc]) => (
            <a key={file} href={'/api/safety/reports/' + file + '?' + q} className="block rounded-xl border border-slate-700 bg-slate-800 p-4 hover:border-cyan-500">
              <b className="text-cyan-300">{title}</b>
              <p className="mt-1 text-xs text-slate-400">{desc}</p>
              <small className="mt-2 block text-slate-300">⬇ تنزيل CSV (يفتح في Excel)</small>
            </a>
          ))}
        </div>
      </Card>
    </div>
  );
}
