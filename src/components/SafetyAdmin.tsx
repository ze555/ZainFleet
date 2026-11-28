// Driver scorecard and registry, safety rules and notifications, tracker onboarding, audit log.
import { useCallback, useEffect, useState } from 'react';
import { api, btnCls, btnGhost, Card, Field, fmtTime, GradeBadge, inputCls, Message, rangeQuery, type Role, type ScoreRow } from './SafetyCommon.tsx';

interface Driver { id: number; companyId: string | null; name: string; driverKey: string | null; phone: string | null; licenseNo: string | null; licenseExpiry: string | null; enabled: boolean }
const emptyDriver = { id: 0, name: '', driverKey: '', phone: '', licenseNo: '', licenseExpiry: '', enabled: true };

const BREAKDOWN: [string, string][] = [
  ['overspeed', 'سرعة'], ['zone_overspeed', 'سرعة منطقة'], ['harsh_braking', 'فرملة'], ['harsh_acceleration', 'تسارع'], ['harsh_cornering', 'انعطاف'],
  ['fatigue_continuous', 'إرهاق'], ['night_driving', 'ليلي'], ['restricted_zone', 'محظورة'], ['idle', 'خمول'],
];

export function SafetyDrivers({ days, role }: { days: number; role: Role }) {
  const manager = role === 'admin' || role === 'company_admin';
  const [rows, setRows] = useState<ScoreRow[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [form, setForm] = useState({ ...emptyDriver });
  const [message, setMessage] = useState<{ text: string; error?: boolean }>({ text: '' });
  const load = useCallback(async () => {
    try {
      const [s, d] = await Promise.all([
        api<{ drivers: ScoreRow[] }>('/api/safety/scorecard?' + rangeQuery(days)),
        manager ? api<{ drivers: Driver[] }>('/api/safety/drivers') : Promise.resolve({ drivers: [] as Driver[] }),
      ]);
      setRows(s.drivers);
      setDrivers(d.drivers);
    } catch (e) { setMessage({ text: String(e instanceof Error ? e.message : e), error: true }); }
  }, [days, manager]);
  useEffect(() => { void load(); }, [load]);
  const save = async () => {
    try {
      const body = { ...form, licenseExpiry: form.licenseExpiry || null };
      if (form.id) await api('/api/safety/drivers/' + form.id, { method: 'PUT', body });
      else await api('/api/safety/drivers', { method: 'POST', body });
      setForm({ ...emptyDriver });
      setMessage({ text: 'تم حفظ بيانات السائق' });
      await load();
    } catch (e) { setMessage({ text: String(e instanceof Error ? e.message : e), error: true }); }
  };
  const remove = async (d: Driver) => {
    if (!confirm('حذف السائق ' + d.name + '؟')) return;
    try { await api('/api/safety/drivers/' + d.id, { method: 'DELETE' }); await load(); } catch (e) { setMessage({ text: String(e instanceof Error ? e.message : e), error: true }); }
  };
  const soon = (date: string | null) => !!date && new Date(date).getTime() - Date.now() < 30 * 86400_000;
  return (
    <div className="space-y-4">
      <Card title="تقييم السائقين (Driver Scorecard)" actions={<a className={btnCls} href={'/api/safety/reports/scorecard.csv?' + rangeQuery(days)}>تصدير Excel</a>}>
        <p className="mb-3 text-xs text-slate-400">التقييم = 100 ناقص نقاط المخالفات لكل 100 كم. الأوزان: سرعة 5، سرعة منطقة 8، فرملة حادة 4، تسارع/انعطاف 3، إرهاق 10، قيادة ليلية 4، منطقة محظورة 15، اصطدام 20.</p>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-right text-sm">
              <thead className="bg-slate-800 text-slate-300"><tr>{['السائق', 'التقييم', 'المسافة كم', 'ساعات القيادة', 'ساعات الخمول', 'المخالفات', ...BREAKDOWN.map(b => b[1]), 'المركبات'].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
              <tbody>{rows.map(r => (
                <tr key={r.driverKey} className="border-b border-slate-800">
                  <td className="p-2 font-bold">{r.driver}</td><td className="p-2"><GradeBadge score={r.score} grade={r.grade} /></td>
                  <td className="p-2">{r.distanceKm}</td><td className="p-2">{r.drivingHours}</td><td className="p-2">{r.idleHours}</td><td className="p-2">{r.violations}</td>
                  {BREAKDOWN.map(([k]) => <td key={k} className={'p-2 ' + (r.events[k] ? 'text-amber-300' : 'text-slate-600')}>{r.events[k] || 0}</td>)}
                  <td className="p-2 text-xs">{r.vehicles.join(' / ')}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="text-slate-400">لا توجد بيانات قيادة في الفترة المحددة</p>}
      </Card>
      {manager && (
        <div className="grid gap-4 xl:grid-cols-[1fr_2fr]">
          <Card title={form.id ? 'تعديل سائق' : 'تسجيل سائق'}>
            <div className="space-y-3">
              <Field label="الاسم"><input className={inputCls} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></Field>
              <Field label="رقم بطاقة التعريف iButton / RFID" hint="يظهر في التنبيهات عند تمرير بطاقة غير مسجلة؛ اتركه فارغاً إن لم توجد بطاقة"><input className={inputCls} dir="ltr" value={form.driverKey} onChange={e => setForm({ ...form, driverKey: e.target.value })} placeholder="00000000000000FF" /></Field>
              <Field label="الهاتف"><input className={inputCls} dir="ltr" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></Field>
              <Field label="رقم الرخصة"><input className={inputCls} value={form.licenseNo} onChange={e => setForm({ ...form, licenseNo: e.target.value })} /></Field>
              <Field label="تاريخ انتهاء الرخصة" hint="تنبيه تلقائي قبل الانتهاء"><input className={inputCls} type="date" value={form.licenseExpiry} onChange={e => setForm({ ...form, licenseExpiry: e.target.value })} /></Field>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.enabled} onChange={e => setForm({ ...form, enabled: e.target.checked })} /> نشط</label>
              <div className="flex gap-2"><button type="button" className={btnCls} onClick={() => void save()}>حفظ</button>{form.id ? <button type="button" className={btnGhost} onClick={() => setForm({ ...emptyDriver })}>إلغاء</button> : null}</div>
              <Message text={message.text} error={message.error} />
            </div>
          </Card>
          <Card title={'سجل السائقين (' + drivers.length + ')'}>
            {drivers.length ? (
              <div className="overflow-x-auto">
                <table className="w-full whitespace-nowrap text-right text-sm">
                  <thead className="bg-slate-800 text-slate-300"><tr>{['الاسم', 'البطاقة', 'الهاتف', 'الرخصة', 'تنتهي', 'الحالة', ''].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
                  <tbody>{drivers.map(d => (
                    <tr key={d.id} className="border-b border-slate-800">
                      <td className="p-2">{d.name}</td><td className="p-2 font-mono text-xs" dir="ltr">{d.driverKey || '—'}</td><td className="p-2" dir="ltr">{d.phone || '—'}</td><td className="p-2">{d.licenseNo || '—'}</td>
                      <td className={'p-2 ' + (soon(d.licenseExpiry) ? 'font-bold text-red-300' : '')}>{d.licenseExpiry || '—'}</td>
                      <td className="p-2">{d.enabled ? 'نشط' : 'موقوف'}</td>
                      <td className="flex gap-1 p-2">
                        <button type="button" className={btnGhost + ' text-xs'} onClick={() => setForm({ id: d.id, name: d.name, driverKey: d.driverKey || '', phone: d.phone || '', licenseNo: d.licenseNo || '', licenseExpiry: d.licenseExpiry || '', enabled: d.enabled })}>تعديل</button>
                        <button type="button" className={btnGhost + ' text-xs text-red-300'} onClick={() => void remove(d)}>حذف</button>
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <p className="text-slate-400">لم يسجل أي سائق بعد</p>}
          </Card>
        </div>
      )}
    </div>
  );
}

type Settings = Record<string, unknown> & { notifications: Record<string, unknown> };
const RULES: [string, string, string][] = [
  ['speedLimitKmh', 'حد السرعة العام (كم/س)', 'يطبق خارج مناطق السرعة الخاصة'],
  ['speedToleranceKmh', 'هامش التسامح (كم/س)', ''],
  ['overspeedMinSeconds', 'مدة التجاوز قبل التنبيه (ثانية)', 'لتجاهل التجاوزات اللحظية'],
  ['maxContinuousDrivingMin', 'أقصى قيادة متواصلة (دقيقة)', 'معيار شائع: 240 دقيقة'],
  ['minBreakMin', 'أقل مدة راحة تعيد العداد (دقيقة)', ''],
  ['maxDailyDrivingHours', 'أقصى ساعات قيادة يومية', ''],
  ['nightStartHour', 'بداية حظر القيادة الليلية (ساعة 0-23)', 'اتركه فارغاً لتعطيل القاعدة'],
  ['nightEndHour', 'نهاية حظر القيادة الليلية (ساعة 0-23)', ''],
  ['idleAlertMin', 'تنبيه الخمول بعد (دقيقة)', 'محرك يعمل والمركبة متوقفة'],
  ['fuelDropPercent', 'انخفاض الوقود المشبوه (%)', 'أثناء التوقف'],
  ['fuelDropLiters', 'انخفاض الوقود المشبوه (لتر)', 'للمركبات التي ترسل اللترات'],
  ['harshAccelKmhPerSec', 'تسارع حاد (كم/س في الثانية)', 'يستخدم فقط إن لم يرسل الجهاز أحداث القيادة الخضراء'],
  ['harshBrakeKmhPerSec', 'فرملة حادة (كم/س في الثانية)', ''],
  ['panicDin', 'مدخل زر الاستغاثة DIN (1-4)', 'اتركه فارغاً إن كان الزر مبرمجاً كإنذار IO 236'],
  ['offlineAlertHours', 'تنبيه انقطاع الجهاز بعد (ساعة)', ''],
  ['licenseExpiryWarnDays', 'تنبيه انتهاء الرخصة قبل (يوم)', ''],
];

export function SafetySettingsPanel({ role }: { role: Role }) {
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [scope, setScope] = useState('');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>({ text: '' });
  const [testResult, setTestResult] = useState('');
  useEffect(() => { if (role === 'admin') void api<{ companies: { id: string; name: string }[] }>('/api/admin/companies').then(d => setCompanies(d.companies || [])).catch(() => undefined); }, [role]);
  const load = useCallback(async () => {
    try { const d = await api<{ effective: Settings }>('/api/safety/settings' + (scope ? '?companyId=' + encodeURIComponent(scope) : '')); setSettings(d.effective); }
    catch (e) { setMessage({ text: String(e instanceof Error ? e.message : e), error: true }); }
  }, [scope]);
  useEffect(() => { void load(); }, [load]);
  if (!settings) return <Message text={message.text || 'جاري التحميل…'} error={message.error} />;
  const n = settings.notifications;
  const set = (k: string, v: unknown) => setSettings({ ...settings, [k]: v });
  const setN = (k: string, v: unknown) => setSettings({ ...settings, notifications: { ...n, [k]: v } });
  const save = async () => {
    const payload: Record<string, unknown> = { ...settings };
    for (const [k] of RULES) if (payload[k] === '') payload[k] = null;
    try { await api('/api/safety/settings', { method: 'PUT', body: { companyId: scope || null, settings: payload } }); setMessage({ text: 'تم حفظ القواعد' }); await load(); }
    catch (e) { setMessage({ text: String(e instanceof Error ? e.message : e), error: true }); }
  };
  const test = async () => {
    try {
      const r = await api<{ results: Record<string, string>; configured: boolean }>('/api/safety/notifications/test', { method: 'POST', body: { companyId: scope || null } });
      setTestResult(r.configured ? Object.entries(r.results).map(([k, v]) => k + ': ' + (v === 'ok' ? '✓ تم الإرسال' : '✗ ' + v)).join(' · ') : 'لم يتم إعداد أي قناة. احفظ الإعدادات أولاً.');
    } catch (e) { setTestResult(String(e instanceof Error ? e.message : e)); }
  };
  return (
    <div className="space-y-4">
      {role === 'admin' && (
        <Card title="نطاق الإعدادات">
          <select className={inputCls} value={scope} onChange={e => setScope(e.target.value)}><option value="">الإعدادات العامة (افتراضية لكل الشركات)</option>{companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <p className="mt-2 text-xs text-slate-400">إعدادات الشركة تتقدم على الإعدادات العامة. قنوات الإشعار لا تنتقل من العامة إلى الشركات.</p>
        </Card>
      )}
      <Card title="قواعد السلامة">
        <div className="grid gap-3 md:grid-cols-3">
          {RULES.map(([k, label, hint]) => (
            <Field key={k} label={label} hint={hint || undefined}>
              <input className={inputCls} type="number" value={settings[k] === null || settings[k] === undefined ? '' : String(settings[k])} onChange={e => set(k, e.target.value === '' ? '' : Number(e.target.value))} />
            </Field>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!settings.requireDriverId} onChange={e => set('requireDriverId', e.target.checked)} /> إلزام تعريف السائق بالبطاقة قبل القيادة</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!settings.requireJourneyPlan} onChange={e => set('requireJourneyPlan', e.target.checked)} /> التنبيه على أي رحلة دون اعتماد مسبق</label>
        </div>
      </Card>
      <Card title="الإشعارات الفورية">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="أرسل الإشعارات من درجة"><select className={inputCls} value={String(n.minSeverity)} onChange={e => setN('minSeverity', e.target.value)}><option value="critical">حرج فقط</option><option value="warning">تحذير وأعلى</option><option value="info">كل الأحداث</option></select></Field>
          <Field label="Webhook (https)" hint="يستقبل JSON؛ يمكن ربطه بالبريد أو Teams أو أي نظام داخلي"><input className={inputCls} dir="ltr" value={String(n.webhookUrl || '')} onChange={e => setN('webhookUrl', e.target.value)} placeholder="https://..." /></Field>
          <Field label="رمز بوت تيليجرام" hint="من @BotFather"><input className={inputCls} dir="ltr" value={String(n.telegramBotToken || '')} onChange={e => setN('telegramBotToken', e.target.value)} placeholder="123456:ABC..." /></Field>
          <Field label="معرف محادثة/مجموعة تيليجرام"><input className={inputCls} dir="ltr" value={String(n.telegramChatId || '')} onChange={e => setN('telegramChatId', e.target.value)} placeholder="-1001234567890" /></Field>
          <Field label="بوابة الرسائل النصية SMS (https)" hint='يرسل POST بصيغة {"to":[...],"message":"..."}'><input className={inputCls} dir="ltr" value={String(n.smsGatewayUrl || '')} onChange={e => setN('smsGatewayUrl', e.target.value)} /></Field>
          <Field label="أرقام المستلمين" hint="مفصولة بفاصلة، مثال: +218911234567"><input className={inputCls} dir="ltr" value={String(n.smsRecipients || '')} onChange={e => setN('smsRecipients', e.target.value)} /></Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={btnCls} onClick={() => void save()}>حفظ القواعد والإشعارات</button>
          <button type="button" className={btnGhost} onClick={() => void test()}>إرسال رسالة اختبار</button>
        </div>
        <Message text={message.text} error={message.error} />
        {testResult && <p className="mt-2 text-sm text-slate-300">{testResult}</p>}
      </Card>
      {role === 'admin' && <TrackerOnboarding companies={companies} />}
    </div>
  );
}

function TrackerOnboarding({ companies }: { companies: { id: string; name: string }[] }) {
  const [mode, setMode] = useState('');
  const [rejected, setRejected] = useState<{ imei: string; attempts: number; lastAt: string; remote: string }[]>([]);
  const [imei, setImei] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [message, setMessage] = useState<{ text: string; error?: boolean }>({ text: '' });
  const load = useCallback(async () => {
    try { const d = await api<{ mode: string; rejected: typeof rejected }>('/api/admin/tracker-registrations'); setMode(d.mode); setRejected(d.rejected); } catch { /* admin only */ }
  }, []);
  useEffect(() => { void load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  const register = async (value: string) => {
    try { await api('/api/admin/devices', { method: 'POST', body: { imei: value, companyId: companyId || null } }); setMessage({ text: 'تم تسجيل الجهاز ' + value + '. سيقبل الخادم اتصاله في المحاولة التالية.' }); setImei(''); await load(); }
    catch (e) { setMessage({ text: String(e instanceof Error ? e.message : e), error: true }); }
  };
  return (
    <Card title="تسجيل أجهزة التتبع">
      <p className="mb-3 text-sm text-slate-300">وضع القبول: <b>{mode === 'open' ? 'مفتوح (يقبل أي جهاز)' : 'المسجلة فقط'}</b>. الأجهزة غير المسجلة تُرفض حتى لا يتمكن أحد من إدخال بيانات مزيفة.</p>
      <div className="grid gap-2 md:grid-cols-[2fr_2fr_1fr]">
        <input className={inputCls} dir="ltr" placeholder="IMEI (15 رقماً)" value={imei} onChange={e => setImei(e.target.value.replace(/\D/g, '').slice(0, 15))} />
        <select className={inputCls} value={companyId} onChange={e => setCompanyId(e.target.value)}><option value="">دون شركة</option>{companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <button type="button" className={btnCls} disabled={imei.length !== 15} onClick={() => void register(imei)}>تسجيل</button>
      </div>
      <Message text={message.text} error={message.error} />
      {rejected.length > 0 && (
        <div className="mt-3">
          <h4 className="mb-2 font-bold text-amber-300">أجهزة حاولت الاتصال ورُفضت</h4>
          {rejected.map(r => (
            <div key={r.imei} className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-800 p-2 text-sm">
              <span className="font-mono" dir="ltr">{r.imei}</span><small className="text-slate-400">{r.attempts} محاولة · آخرها {fmtTime(r.lastAt)}</small>
              <button type="button" className={btnGhost + ' text-xs'} onClick={() => void register(r.imei)}>قبول وتسجيل</button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function SafetyAudit() {
  const [entries, setEntries] = useState<{ id: number; at: string; actor: string | null; role: string | null; action: string; status: number | null; ip: string | null }[]>([]);
  const [error, setError] = useState('');
  useEffect(() => { void api<{ entries: typeof entries }>('/api/safety/audit?limit=300').then(d => setEntries(d.entries)).catch(e => setError(String(e instanceof Error ? e.message : e))); }, []);
  return (
    <Card title="سجل التدقيق (من فعل ماذا ومتى)">
      <Message text={error} error />
      <div className="overflow-x-auto">
        <table className="w-full whitespace-nowrap text-right text-sm">
          <thead className="bg-slate-800 text-slate-300"><tr>{['الوقت', 'المستخدم', 'الدور', 'العملية', 'النتيجة', 'IP'].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
          <tbody>{entries.map(e => (
            <tr key={e.id} className="border-b border-slate-800">
              <td className="p-2">{fmtTime(e.at)}</td><td className="p-2">{e.actor || '—'}</td><td className="p-2">{e.role || '—'}</td>
              <td className="p-2 font-mono text-xs" dir="ltr">{e.action}</td>
              <td className={'p-2 ' + (e.status && e.status >= 400 ? 'text-red-300' : 'text-emerald-300')}>{e.status ?? '—'}</td>
              <td className="p-2 font-mono text-xs" dir="ltr">{e.ip || '—'}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Card>
  );
}
