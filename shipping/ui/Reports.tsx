import { useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { Download, Printer, PackageCheck, Clock3, Undo2, Wallet, Coins, Banknote, HandCoins, Boxes, ArrowUpLeft, type LucideIcon } from 'lucide-react'
import { statuses, type Shipment } from '../types'
import { api, day, localDay, money, today, type PageProps } from './client'
import { Badge, Brand, Empty, Modal } from './Shared'
import './reports.css'

const daysAgo = (days: number) => localDay(new Date(Date.now() - days * 86_400_000).toISOString())
const rate = (part: number, total: number) => total ? `${Math.round(part * 100 / total)}%` : '—'

// Keep dinar arithmetic in integer dirhams until formatting.
const sum = (rows: Shipment[], key: 'fee' | 'cod' = 'cod') =>
  rows.reduce((total, s) => total + Math.round(s[key] * 1000), 0) / 1000

function paymentState(s: Shipment) {
  if (!s.cod) return 'دون تحصيل'
  if (s.settled_at) return 'تمت التسوية'
  if (s.collected_at) return 'بانتظار التسوية'
  if (s.status === 'cancelled' || s.status === 'returned') return 'غير مستحق'
  return 'بانتظار التحصيل'
}

function downloadCSV(name: string, data: (string | number)[][]) {
  const rows = data.map(row => row.map(cell => {
    // Keep fields entered by users from being evaluated as spreadsheet formulas.
    const value = String(cell).replace(/^([\s\u0000-\u001f]*[=+@-])/, "'$1")
    return '"' + value.replaceAll('"', '""') + '"'
  }).join(','))
  const url = URL.createObjectURL(new Blob(['\uFEFF', rows.join('\r\n')], {type: 'text/csv;charset=utf-8'}))
  const a = document.createElement('a')
  a.href = url
  a.download = name + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function exportShipments(rows: Shipment[]) {
  downloadCSV('shipments-' + today(), [
    ['رقم الشحنة', 'تاريخ الإنشاء', 'المرسل', 'المنطلق', 'الوجهة', 'المندوب', 'المركبة', 'الحالة', 'الموعد', 'تاريخ التسليم',
      'رسوم الشحن (د.ل)', 'التحصيل المطلوب (د.ل)', 'حالة التحصيل', 'تاريخ التحصيل', 'تاريخ التسوية'],
    ...rows.map(s => [s.code, localDay(s.created_at), s.sender, s.origin, s.destination, s.driver_name ?? '', s.plate ?? '',
      statuses[s.status], s.due_date, s.delivered_at ? localDay(s.delivered_at) : '', s.fee.toFixed(3), s.cod.toFixed(3),
      paymentState(s), s.collected_at ? localDay(s.collected_at) : '', s.settled_at ? localDay(s.settled_at) : '']),
  ])
}

function performance(rows: Shipment[]) {
  const delivered = rows.filter(s => s.delivered_at)
  const onTime = delivered.filter(s => s.delivered_at && localDay(s.delivered_at) <= s.due_date)
  const returned = rows.filter(s => s.status === 'returned').length
  const failed = rows.filter(s => s.status === 'failed').length
  const totalHours = delivered.reduce((hours, s) =>
    hours + (Date.parse(s.delivered_at!) - Date.parse(s.created_at)) / 3_600_000, 0)
  return {
    count: rows.length,
    delivered: delivered.length,
    onTime: rate(onTime.length, delivered.length),
    hours: delivered.length ? (totalHours / delivered.length).toFixed(1) : '—',
    returned,
    failed,
    fees: sum(delivered, 'fee'),
    balance: sum(rows.filter(s => s.collected_at && !s.settled_at)),
  }
}

const axes = {created_at: 'تاريخ إنشاء الشحنة', collected_at: 'تاريخ التحصيل', settled_at: 'تاريخ التسوية'}

function useReport(shipments: Shipment[], mode: 'performance' | 'ledger') {
  const ledger = mode === 'ledger'
  const [axis, setAxis] = useState<keyof typeof axes>('created_at')
  const [driver, setDriver] = useState('')
  const [range, setRange] = useState(ledger ? '' : '30')
  const [start, setStart] = useState(daysAgo(29))
  const [end, setEnd] = useState(today)
  const drivers = useMemo(() => new Map(shipments.flatMap(s =>
    s.driver_id && s.driver_name ? [[String(s.driver_id), s.driver_name] as const] : [])), [shipments])
  const from = range === 'custom' ? start : range ? daysAgo(Number(range) - 1) : ''
  const to = range === 'custom' ? end : today()
  const valid = range !== 'custom' || Boolean(from && to && from <= to && to <= today())
  const rows = useMemo(() => valid ? shipments.filter(s => {
    if (driver && driver !== String(s.driver_id)) return false
    const stamp = s[axis]
    if (!stamp) return false
    const date = localDay(stamp)
    return from <= date && date <= to
  }) : [], [shipments, driver, valid, from, to, axis])
  function controls(exportRows: Shipment[]) {
    return <>
      <div className="report-toolbar card">
        <label className="field">{ledger ? 'الفترة' : axes.created_at}
          <select value={range} onChange={e => setRange(e.target.value)}>
            <option value="1">اليوم</option><option value="7">آخر 7 أيام</option>
            <option value="30">آخر 30 يومًا</option><option value="">كل الفترات</option>
            <option value="custom">فترة محددة</option>
          </select>
        </label>
        {ledger && <label className="field">حسب
          <select value={axis} onChange={e => setAxis(e.target.value as keyof typeof axes)}>
            {Object.entries(axes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>}
        {range === 'custom' && <>
          <label className="field">من<input dir="ltr" type="date" value={start} max={end} onChange={e => setStart(e.target.value)} /></label>
          <label className="field">إلى<input dir="ltr" type="date" value={end} min={start} max={today()} onChange={e => setEnd(e.target.value)} /></label>
        </>}
        <label className="field">مندوب التوصيل
          <select value={driver} onChange={e => setDriver(e.target.value)}>
            <option value="">كل المندوبين</option>
            {Array.from(drivers, ([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <div className="report-buttons">
          <button className="btn" onClick={() => window.print()} disabled={!exportRows.length}><Printer size={17} />طباعة</button>
          <button className="btn primary" onClick={() => exportShipments(exportRows)} disabled={!exportRows.length}><Download size={17} />تصدير CSV</button>
        </div>
      </div>
      {!valid && <div role="alert" className="error">اختر تاريخ بداية ونهاية بالترتيب الصحيح.</div>}
      <div className="report-on-paper">
        <div className="report-heading"><h2>{ledger ? 'تقرير التحصيل والتسويات' : 'تقرير أداء الشحن'}</h2><Brand /></div>
        <p>{drivers.get(driver) ?? 'كل المندوبين'} · {axes[axis]} · {from ? 'من ' + day(from) : 'من البداية'} إلى {day(to)} بتوقيت طرابلس</p>
      </div>
    </>
  }
  return { rows, controls, valid }
}

function Metric({ label, value, icon: Icon, accent }: {
  label: string; value: string | number; icon: LucideIcon; accent: string
}) {
  return <div className="report-metric card">
    <span style={{color: accent}}><Icon size={20} /></span>
    <p>{label}</p>
    <strong>{value}</strong>
  </div>
}

function Ranking({ title, rows, by, color }: {
  title: string; rows: Shipment[]; by: (s: Shipment) => string; color: string
}) {
  const counts = new Map<string, number>()
  for (const s of rows) counts.set(by(s), (counts.get(by(s)) ?? 0) + 1)
  const sorted = [...counts.entries()].sort((a,b) => b[1] - a[1])
  const ranking = sorted.slice(0, 5)
  if (sorted.length > 5) ranking.push(['أخرى', sorted.slice(5).reduce((t, r) => t + r[1], 0)])
  return <div className="report-ranking card">
    <h3>{title}</h3>
    {ranking.map(([name,count], i) => <div className="report-row" key={i}>
      <span title={name}>{name}</span>
      <div><div style={{width: count * 100 / rows.length + '%', background: color}} /></div>
      <strong dir="ltr">{count}</strong><span className="muted" dir="ltr">{rate(count, rows.length)}</span>
    </div>)}
  </div>
}

function Drivers({rows}: { rows: Shipment[] }) {
  const groups = new Map<number, Shipment[]>()
  for (const s of rows) {
    if (!s.driver_id) continue
    const group = groups.get(s.driver_id) ?? []
    group.push(s)
    groups.set(s.driver_id, group)
  }
  const data = [...groups].map(([id, group]) => ({id, name: group[0].driver_name ?? '', ...performance(group)}))
    .sort((a,b) => b.delivered - a.delivered)
  const headings = ['المندوب', 'الشحنات', 'مسلّمة', 'في الموعد', 'متعثّرة', 'مرتجعة', 'متوسط الساعات', 'عهدة التحصيل']
  return <div className="card report-table">
    <div className="report-heading">
      <h3>أداء المندوبين</h3>
      <button className="btn sm" disabled={!data.length} onClick={() => downloadCSV('drivers-' + today(),
        [headings, ...data.map(s => [s.name, s.count, s.delivered, s.onTime, s.failed, s.returned, s.hours, s.balance.toFixed(3)])])}>
        <Download size={15}/>تصدير الأداء
      </button>
    </div>
    {data.length ? <div className="table-wrap">
      <table className="report-drivers">
        <thead><tr>{headings.map(v => <th key={v}>{v}</th>)}</tr></thead>
        <tbody>{data.map(s => <tr key={s.id}>
          <td><strong>{s.name}</strong></td>
          {[s.count, s.delivered, s.onTime, s.failed, s.returned, s.hours, money(s.balance)].map((value, i) =>
            <td key={i} data-label={headings[i+1]}><bdi>{value}</bdi></td>)}
        </tr>)}</tbody>
      </table>
    </div> : <Empty text="لم تُسند شحنات إلى مندوبين في هذه الفترة" />}
    <p className="report-note">تُحسب نسبة الالتزام بالموعد ومتوسط الوقت من الإنشاء إلى التسليم للشحنات المسلّمة فقط. العهدة هي المبالغ المحصّلة التي لم تُسوَّ بعد.</p>
  </div>
}

export function Reports({ shipments }: PageProps) {
  const { rows, controls, valid } = useReport(shipments, 'performance')
  const stats = performance(rows)
  return <section className="reports">
    {controls(rows)}
    {valid && (!rows.length ? <Empty text="لا توجد شحنات تطابق خيارات التقرير" /> : <>
      <div className="report-metrics">
        <Metric label="إجمالي الشحنات" value={stats.count} icon={Boxes} accent="var(--primary)" />
        <Metric label="التسليم في الموعد" value={stats.onTime} icon={Clock3} accent="var(--green)" />
        <Metric label="الشحنات المرتجعة" value={stats.returned} icon={Undo2} accent="#bf6319" />
        <Metric label="رسوم الشحنات المسلّمة" value={money(stats.fees)} icon={Wallet} accent="#7353ce" />
      </div>
      <div className="report-charts">
        <Ranking title="توزيع الحالات" rows={rows} by={s => statuses[s.status]} color="var(--primary)" />
        <Ranking title="أكثر وجهات الشحن" rows={rows} by={s => s.destination} color="var(--green)" />
      </div>
      <Drivers rows={rows} />
    </>)}
  </section>
}

const paymentFilters = ['كل الحركات', 'بانتظار التسوية', 'بانتظار التحصيل', 'تمت التسوية']
const pageSize = 12

// Render the entire filtered ledger only for the print document.
function usePrint() {
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true))
    const after = () => setPrinting(false)
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
    }
  }, [])
  return printing
}

export function Payments({ shipments, open, user, refresh, notify }: PageProps) {
  const debts = useMemo(() => shipments.filter(s => s.cod > 0 && s.status !== 'cancelled' && s.status !== 'returned'),
    [shipments])
  const { rows, controls, valid } = useReport(debts, 'ledger')
  const [state, setState] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<Shipment>()
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const canSettle = user.role === 'admin' || user.role === 'finance'
  const collected = rows.filter(s => s.collected_at)
  const balance = collected.filter(s => !s.settled_at)
  const entries = rows.filter(s => (!state || paymentState(s) === state) &&
    [s.sender, s.code].some(t => t.toLowerCase().includes(query.trim().toLowerCase())))
    .sort((a,b) => paymentFilters.indexOf(paymentState(a)) - paymentFilters.indexOf(paymentState(b)))
  const last = Math.max(0, Math.ceil(entries.length / pageSize) - 1)
  const current = Math.min(page, last)
  const first = current * pageSize
  const visible = usePrint() ? entries : entries.slice(first, first + pageSize)

  async function settle(shipment: Shipment) {
    setSaving(true)
    try {
      await api('/shipments/' + shipment.id + '/action', { action: 'settle', note: note.trim() })
      setSelected(undefined)
      notify('تمت تسوية المبلغ بنجاح')
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّرت التسوية')
    } finally {
      setSaving(false)
    }
  }

  return <section className="reports" onChangeCapture={() => { if (!selected) setPage(0) }}>
    {controls(entries)}
    {valid && <>
      <div className="report-metrics">
        <Metric label="بانتظار التحصيل" value={money(sum(rows.filter(s => !s.collected_at)))} icon={Coins} accent="var(--primary)" />
        <Metric label="إجمالي المحصّل" value={money(sum(collected))} icon={Banknote} accent="var(--green)" />
        <Metric label="في عهدة المندوبين" value={money(sum(balance))} icon={HandCoins} accent="#bf6319" />
        <Metric label="تمت تسويته" value={money(sum(collected.filter(s => s.settled_at)))} icon={PackageCheck} accent="#7353ce" />
      </div>
      <div className="card report-table">
        <div className="report-heading">
          <h3>سجل التحصيل <span className="muted">({entries.length})</span></h3>
          <div className="report-ledger-filters">
            <input type="search" aria-label="بحث برقم الشحنة أو المرسل" value={query}
              onChange={e => setQuery(e.target.value)} placeholder="رقم الشحنة أو المرسل" />
            <select aria-label="حالة التحصيل" value={state} onChange={e => setState(e.target.value)}>
              {paymentFilters.map((text, i) => <option key={text} value={i ? text : ''}>{text}</option>)}
            </select>
          </div>
        </div>
        <p className="report-note">يشمل السجل مبالغ الدفع عند الاستلام دون رسوم الشحن، ويستثني الشحنات الملغاة والمرتجعة. تصبح التسوية متاحة بعد تأكيد المستلم.</p>
        {(query || state) && <p className="report-on-paper">السجل المحدد · {state || 'كل الحركات'} {query}</p>}
        {entries.length ? <>
          <div className="table-wrap">
            <table className="report-ledger">
              <thead><tr><th>الشحنة</th><th>المندوب</th><th>الحالة</th><th>المبلغ</th><th>التحصيل</th><th>التسوية</th></tr></thead>
              <tbody>{visible.map(s => <tr key={s.id}>
                <td>
                  <button className="report-open" onClick={() => open(s.id)}><bdi dir="ltr">{s.code}</bdi><ArrowUpLeft size={15} /></button>
                  <small className="muted">{s.sender}</small>
                </td>
                <td data-label="المندوب">{s.driver_name ?? '—'}</td>
                <td><Badge status={s.status}/></td><td data-label="المبلغ"><strong>{money(s.cod)}</strong></td>
                <td data-label="التحصيل">{s.collected_at ? day(s.collected_at) : 'لم يُحصّل'}</td>
                <td data-label="التسوية">{s.settled_at ? day(s.settled_at) : canSettle && s.collected_at && s.delivered_at
                  ? <><button className="btn sm" onClick={() => { setSelected(s); setError(''); setNote('') }}>تسوية المبلغ</button>
                      <span className="report-on-paper">بانتظار التسوية</span></>
                  : s.collected_at ? 'بانتظار التسوية' : '—'}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <div className="report-footer">
            <span>إجمالي السجل <strong>{money(sum(entries))}</strong></span>
            {last > 0 && <div className="report-buttons">
              <button className="btn sm" disabled={!current} onClick={() => setPage(current - 1)}>السابق</button>
              <span>{current + 1} من {last + 1}</span>
              <button className="btn sm" disabled={current === last} onClick={() => setPage(current + 1)}>التالي</button>
            </div>}
          </div>
        </> : <Empty text="لا توجد حركات مطابقة" />}
      </div>
    </>}
    {selected && <Modal title="تأكيد التسوية" onClose={() => { if (!saving) setSelected(undefined) }}>
      <form className="report-confirm" onSubmit={e => { e.preventDefault(); if (!saving) void settle(selected) }}>
        <p>تؤكد التسوية استلام <strong>{money(selected.cod)}</strong> من {selected.driver_name} عن الشحنة <bdi>{selected.code}</bdi> وتُغلق عهدتها.</p>
        <label className="field">رقم الإيصال أو ملاحظة (اختياري)
          <input value={note} maxLength={250} onChange={e => setNote(e.target.value)} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="report-buttons">
          <button className="btn" type="button" onClick={() => setSelected(undefined)} disabled={saving}>إلغاء</button>
          <button className="btn primary" type="submit" disabled={saving}>{saving ? 'جارٍ الحفظ…' : 'تأكيد الاستلام والتسوية'}</button>
        </div>
      </form>
    </Modal>}
  </section>
}
