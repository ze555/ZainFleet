import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft, Box, CalendarDays, Check, ChevronLeft, ChevronRight, Copy, History,
  KeyRound, MapPin, PackageCheck, Printer, ScanLine, Search, Truck, Users, X,
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { actions, rules, type Action } from '../actionRules'
import { statuses, type Detail, type Directory, type NewShipment, type Role, type Shipment, type Status } from '../types'
import { api, day, dateTime, money, today, trackUrl, type PageProps } from './client'
import { Badge, Brand, Empty, Modal, Spinner } from './Shared'
import { LiveMap } from './Tracking'
import './shipments.css'

const terminal = (s: Status) => ['delivered', 'returned', 'cancelled'].includes(s)
const canManage = (role: Role) => role === 'admin' || role === 'manager'
const message = (error: unknown) => error instanceof Error ? error.message : 'تعذّر تنفيذ العملية'
const pageSize = 15

function digits(text: string) {
  return text.replace(/[٠-٩۰-۹]/g, char => String(char.charCodeAt(0) & 15))
}
function normalize(text: string) {
  return digits(text.toLowerCase())
    .replace(/[\s+()\-]/g, '').replace(/[أإآ]/g, 'ا')
}

type Reader = new (config: { formats: string[] }) => {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>
}
const QRReader = (window as Window & { BarcodeDetector?: Reader }).BarcodeDetector

function Scanner({ read, close }: { read: (value: string) => boolean; close: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  const onRead = useRef(read)
  onRead.current = read
  useEffect(() => {
    let stream: MediaStream | undefined
    let timer: number | undefined
    let stopped = false
    const release = () => stream?.getTracks().forEach(track => track.stop())
    const start = async () => {
      if (!QRReader || !video.current) return
      const detector = new QRReader({ formats: ['qr_code'] })
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      if (stopped || !video.current) return release()
      video.current.srcObject = stream
      await video.current.play()
      while (!stopped && video.current) {
        const [qr] = await detector.detect(video.current)
        if (stopped) break
        if (qr) {
          if (onRead.current(qr.rawValue)) break
          setError('الرمز لا يطابق أي شحنة متاحة لحسابك. جرّب رمزًا آخر.')
        }
        await new Promise<void>(resolve => { timer = window.setTimeout(resolve, 350) })
      }
      release()
    }
    start().catch(() => {
      release()
      if (!stopped) setError('تعذّر تشغيل الماسح. تحقّق من إذن الكاميرا أو اكتب رقم التتبّع في البحث.')
    })
    return () => { stopped = true; window.clearTimeout(timer); release() }
  }, [])
  return <Modal title="مسح رمز الشحنة" onClose={close}>
    <div className="ops-stack">
      <p>وجّه الكاميرا إلى رمز QR على بوليصة الشحن.</p>
      <video className="ops-camera" ref={video} muted playsInline />
      {error && <div role="alert" className="error">{error}</div>}
      <button className="btn" onClick={close}>إغلاق الماسح</button>
    </div>
  </Modal>
}

type ListProps = PageProps & { filter: string; search: string; create: () => void }

export function Shipments({ user, shipments, filter, search, open, create }: ListProps) {
  const [status, setStatus] = useState(filter)
  const [query, setQuery] = useState(search)
  const [driver, setDriver] = useState('')
  const [page, setPage] = useState(1)
  const [scanning, setScanning] = useState(false)
  useEffect(() => { setStatus(filter); setQuery(search); setDriver(''); setPage(1) }, [search, filter])
  const needle = normalize(query.trim().split('/track/').pop() || '')
  const currentDate = today()
  const overdue = (s: Shipment) => !terminal(s.status) && s.due_date < currentDate
  const results = shipments.filter(s =>
    (!status || (status === 'overdue' ? overdue(s) : s.status === status)) &&
    (!driver || String(s.driver_id) === driver) &&
    (!needle || [s.sender, s.recipient, s.sender_phone, s.recipient_phone, s.origin, s.destination, s.code,
      s.driver_name, s.plate].some(value => value && normalize(value).includes(needle))))
  const drivers = new Map(shipments.filter(s => s.driver_id).map(s => [String(s.driver_id), s.driver_name]))
  const pages = Math.max(1, Math.ceil(results.length / pageSize))
  const current = Math.min(page, pages)
  const start = (current - 1) * pageSize
  const filtered = !!(status || query || driver)

  function read(value: string) {
    const match = shipments.find(s => trackUrl(s.code) === value || s.code === value)
    if (!match) return false
    setScanning(false)
    open(match.id)
    return true
  }

  return <section className="card ops-list">
    <div className="ops-tools">
      <label className="ops-search">
        <Search size={18} />
        <input type="search" placeholder="رقم التتبّع، الاسم، الهاتف، المدينة" aria-label="بحث في الشحنات"
          value={query} onChange={e => { setQuery(e.target.value); setPage(1) }} />
      </label>
      {QRReader && navigator.mediaDevices && <button className="btn ops-scan" aria-label="مسح رمز الشحنة"
        title="مسح رمز الشحنة" onClick={() => setScanning(true)}><ScanLine size={19} /></button>}
      <select aria-label="حالة الشحنة" value={status} onChange={e => { setStatus(e.target.value); setPage(1) }}>
        <option value="">كل الحالات</option>
        <option value="overdue">متأخرة عن الموعد</option>
        {Object.entries(statuses).map(([key, title]) => <option value={key} key={key}>{title}</option>)}
      </select>
      <select aria-label="مندوب التوصيل" value={driver} onChange={e => { setDriver(e.target.value); setPage(1) }}>
        <option value="">كل المندوبين</option>
        <option value="null">دون مندوب</option>
        {[...drivers].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      {filtered && <button className="icon-btn" title="إزالة الفلاتر" aria-label="إزالة الفلاتر"
        onClick={() => { setQuery(''); setStatus(''); setDriver(''); setPage(1) }}><X size={17} /></button>}
    </div>
    {results.length ? <>
      <table className="ops-table">
        <thead><tr><th>رقم التتبّع</th><th>المستلم والوجهة</th><th>المندوب</th><th>موعد التسليم</th><th>التحصيل</th><th>الحالة</th><th /></tr></thead>
        <tbody>{results.slice(start, start + pageSize).map(s =>
          <tr key={s.id} onClick={() => open(s.id)}>
            <td><button className="ops-code" dir="ltr" onClick={e => { e.stopPropagation(); open(s.id) }}>{s.code}</button>
              <small>{s.sender}</small></td>
            <td><strong>{s.recipient}</strong><small>{s.destination}</small></td>
            <td>{s.driver_name || 'دون مندوب'}<small><bdi dir="ltr">{s.plate}</bdi></small></td>
            <td className={overdue(s) ? 'ops-late' : ''}><CalendarDays size={14} /> {day(s.due_date)}
              {overdue(s) && <small>متأخرة</small>}</td>
            <td>{s.cod ? money(s.cod) : 'دون تحصيل'}{s.collected_at && <small>{s.settled_at ? 'تمت التسوية' : 'تم التحصيل'}</small>}</td>
            <td><Badge status={s.status} /></td>
            <td><ChevronLeft size={17} /></td>
          </tr>)}</tbody>
      </table>
      <footer className="ops-pager">
        <span aria-live="polite">{start + 1} – {Math.min(start + pageSize, results.length)} من {results.length}</span>
        <button className="icon-btn" aria-label="الصفحة السابقة" disabled={current === 1} onClick={() => setPage(current - 1)}><ChevronRight size={17} /></button>
        <span>{current} / {pages}</span>
        <button className="icon-btn" aria-label="الصفحة التالية" disabled={current === pages} onClick={() => setPage(current + 1)}><ChevronLeft size={17} /></button>
      </footer>
    </> : <div className="ops-empty">
      <Empty text={filtered ? 'لا توجد شحنات مطابقة لهذا البحث' : 'لا توجد شحنات حتى الآن'} />
      {!filtered && canManage(user.role) && <button className="btn primary" onClick={create}>إضافة أول شحنة</button>}
    </div>}
    {scanning && <Scanner read={read} close={() => setScanning(false)} />}
  </section>
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [result, setResult] = useState('')
  useEffect(() => {
    if (!result) return
    const timer = window.setTimeout(() => setResult(''), 2500)
    return () => window.clearTimeout(timer)
  }, [result])
  return <button type="button" className="btn sm" aria-live="polite" onClick={async () => {
    try { await navigator.clipboard.writeText(value); setResult('تم النسخ') }
    catch { window.prompt('انسخ النص يدويًا', value) }
  }}>{result ? <Check size={16} /> : <Copy size={16} />}{result || label}</button>
}

function TrackingTools({ shipment: s }: { shipment: Shipment }) {
  const url = trackUrl(s.code)
  return <div className="ops-qr">
    <a href={url} target="_blank" rel="noreferrer" title="فتح صفحة التتبّع" aria-label="فتح صفحة التتبّع">
      <QRCodeSVG value={url} size={78} marginSize={2} />
    </a>
    <div>
      <a className="ops-code" dir="ltr" href={url} target="_blank" rel="noreferrer">{s.code}</a>
      <div className="ops-row">
        <CopyButton value={url} label="نسخ رابط التتبّع" />
        <button type="button" className="btn sm" onClick={() => window.print()}><Printer size={16} />طباعة البوليصة</button>
      </div>
    </div>
    {createPortal(<article dir="rtl" className="ops-waybill">
      <header><Brand /><h1>بوليصة شحن</h1></header>
      <div>
        <QRCodeSVG value={url} size={115} marginSize={2} />
        <section><h2 dir="ltr">{s.code}</h2>امسح الرمز لمتابعة الشحنة<br />تاريخ الإصدار {day(s.created_at)}</section>
      </div>
      <div><section>المرسل • {s.origin}<h2>{s.sender}</h2><bdi>{s.sender_phone}</bdi></section>
        <section>المستلم • {s.destination}<h2>{s.recipient}</h2><bdi>{s.recipient_phone}</bdi></section></div>
      <p>عنوان التسليم <strong>{s.address}</strong></p>
      <p>{s.description} • {s.pieces} قطعة • {s.weight} كغ</p>
      <div><strong>التحصيل عند التسليم {money(s.cod)}</strong><span>موعد التسليم {day(s.due_date)}</span></div>
      <p>توقيع المستلم ___________________</p>
    </article>, document.body)}
  </div>
}

function Pin({ value }: { value: string }) {
  return <div className="ops-pin">
    <div className="ops-row"><KeyRound size={19} /><strong>رمز الاستلام</strong>
      <bdi>{value}</bdi><CopyButton key={value} value={value} label="نسخ الرمز" /></div>
    <p>يظهر لمرة واحدة. أرسله للمستلم وحده في رسالة منفصلة عن رابط التتبّع.</p>
  </div>
}

type DialogProps = PageProps & { onClose: () => void }

export function CreateShipment({ refresh, onClose, open }: DialogProps) {
  const [created, setCreated] = useState<{ shipment: Shipment; pin: string }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [customers, setCustomers] = useState<Directory['users']>()
  const [sender, setSender] = useState('')
  const [phone, setPhone] = useState('')
  useEffect(() => {
    api<Directory>('/directory').then(data => setCustomers(data.users.filter(u => u.active && u.role === 'customer')))
      .catch(err => setError(message(err)))
  }, [])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const data = new FormData(event.currentTarget)
    const field = (name: keyof NewShipment) => String(data.get(name) || '').trim()
    const payload: NewShipment = {
      sender: sender.trim(), sender_phone: digits(phone.trim()), recipient: field('recipient'), recipient_phone: digits(field('recipient_phone')),
      origin: field('origin'), destination: field('destination'), address: field('address'), description: field('description'),
      weight: Number(field('weight')), pieces: Number(field('pieces')), fee: Number(field('fee')), cod: Number(field('cod')),
      due_date: field('due_date'), notes: field('notes'), customer_id: Number(field('customer_id')) || null,
    }
    try {
      setCreated(await api<{ shipment: Shipment; pin: string }>('/shipments', payload))
      void refresh()
    } catch (err) { setError(message(err)) }
    finally { setBusy(false) }
  }
  if (created) return <Modal title="تم إنشاء الشحنة" onClose={onClose}>
    <div className="ops-stack">
      <Pin value={created.pin} />
      <TrackingTools shipment={created.shipment} />
      <button className="btn primary" onClick={() => open(created.shipment.id)}>عرض تفاصيل الشحنة <ArrowLeft size={17} /></button>
    </div>
  </Modal>
  return <Modal wide title="إضافة شحنة جديدة" onClose={() => { if (!busy) onClose() }}>
    <form className="ops-stack" onSubmit={submit}>
      <fieldset className="ops-form">
        <legend><Users size={18} />المرسل والمستلم</legend>
        <label className="field ops-full">ربط بحساب عميل (اختياري)
          <select name="customer_id" disabled={!customers} onChange={e => {
            const owner = customers?.find(c => c.id === Number(e.target.value))
            setSender(owner?.name || ''); setPhone(owner?.phone || '')
          }}>
            <option value="">دون ربط بحساب</option>
            {customers?.map(c => <option key={c.id} value={c.id}>{c.name} ({c.username})</option>)}
          </select>
        </label>
        <label className="field">اسم المرسل<input name="sender" required maxLength={120} value={sender} onChange={e => setSender(e.target.value)} /></label>
        <label className="field">هاتف المرسل<input type="tel" dir="ltr" name="sender_phone" value={phone} onChange={e => setPhone(e.target.value)}
          required maxLength={30} minLength={7} placeholder="09XXXXXXXX" /></label>
        <label className="field">اسم المستلم<input name="recipient" required maxLength={120} /></label>
        <label className="field">هاتف المستلم<input type="tel" dir="ltr" name="recipient_phone" maxLength={30} minLength={7} required placeholder="09XXXXXXXX" /></label>
      </fieldset>
      <fieldset className="ops-form">
        <legend><MapPin size={18} />مسار الشحنة</legend>
        <label className="field">مدينة الإرسال<input name="origin" required maxLength={120} placeholder="طرابلس" /></label>
        <label className="field">مدينة التسليم<input name="destination" required maxLength={120} placeholder="بنغازي" /></label>
        <label className="field">عنوان التسليم<input name="address" required maxLength={500} placeholder="الحي، الشارع، أقرب معلم" /></label>
        <label className="field">موعد التسليم<input name="due_date" type="date" required min={today()} /></label>
      </fieldset>
      <fieldset className="ops-form">
        <legend><Box size={18} />الطرد والتكلفة</legend>
        <label className="field ops-full">وصف المحتويات<input name="description" required maxLength={500} /></label>
        <label className="field">عدد القطع<input name="pieces" required type="number" min="1" max="9999" defaultValue={1} /></label>
        <label className="field">الوزن الكلي (كغ)<input name="weight" required type="number" min="0.001" max="99999.999" step="0.001" /></label>
        <label className="field">رسوم الشحن (د.ل)<input name="fee" required type="number" min="0" max="9999999" step="0.001" defaultValue={0} /></label>
        <label className="field">المطلوب تحصيله من المستلم (د.ل)<input name="cod" required type="number" min="0" max="9999999" step="0.001" defaultValue={0} /></label>
        <label className="field ops-full">ملاحظات (اختياري)<textarea name="notes" rows={2} maxLength={500} /></label>
      </fieldset>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="ops-row">
        <button className="btn primary" disabled={busy}><PackageCheck size={18} />{busy ? 'جارٍ الحفظ…' : 'إنشاء الشحنة'}</button>
        <button type="button" className="btn" disabled={busy} onClick={onClose}>إلغاء</button>
      </div>
    </form>
  </Modal>
}

function Assignment({ shipment, shipments }: { shipment: Shipment; shipments: Shipment[] }) {
  const [directory, setDirectory] = useState<Directory>()
  const [error, setError] = useState('')
  const [driverId, setDriverId] = useState(shipment.driver_id || 0)
  useEffect(() => {
    api<Directory>('/directory').then(setDirectory).catch(err => setError(message(err)))
  }, [])
  const active = shipments.filter(s => shipment.id !== s.id && ['assigned', 'in_transit', 'arrived'].includes(s.status))
  const currentVehicle = active.find(s => s.driver_id === driverId)?.vehicle_id
  const drivers = directory?.users.filter(u => u.role === 'driver' && u.active)
  const vehicles = directory?.vehicles.filter(v => v.active && (!currentVehicle || currentVehicle === v.id)
    && !active.some(s => s.vehicle_id === v.id && s.driver_id !== driverId))
  return <>
    <div className="ops-grid">
      <label className="field">مندوب التوصيل
        <select required name="driver_id" value={driverId || ''} onChange={e => setDriverId(Number(e.target.value))}>
          <option value="">اختر المندوب</option>
          {drivers?.map(d => <option key={d.id} value={d.id}>{d.name} ({d.username})</option>)}
        </select>
      </label>
      <label className="field">المركبة
        <select required name="vehicle_id" key={driverId + '-' + (directory ? 'ready' : 'loading')}
          defaultValue={currentVehicle || (driverId === shipment.driver_id && shipment.vehicle_id) || ''}>
          <option value="">اختر المركبة</option>
          {vehicles?.map(v => <option key={v.id} value={v.id}>{v.model} • {'\u2066' + v.plate + '\u2069'}</option>)}
        </select>
      </label>
    </div>
    {error && <div className="error" role="alert">{error}</div>}
    {directory && (!drivers?.length || (!!driverId && !vehicles?.length)) &&
      <p className="muted">تحتاج إلى مندوب نشط ومركبة متاحة. راجع حسابات المندوبين وإسناد المركبات.</p>}
  </>
}

function availableActions(s: Shipment, role: Role) {
  const available = actions.filter(action => {
    if (!rules[action].roles.includes(role) || !rules[action].from.includes(s.status)) return false
    if (action === 'collect') return s.cod > 0 && !s.collected_at
    if (action === 'settle') return s.cod > 0 && !!s.collected_at && !s.settled_at
    if (action === 'fail') return !s.collected_at
    return true
  })
  return available.sort((a, b) => Number(b === 'start') - Number(a === 'start'))
}

function ShipmentInfo({ shipment: s }: { shipment: Detail }) {
  return <div className="ops-info">
    <section>
      <h3><MapPin size={17} />{s.origin} <ArrowLeft size={16} /> {s.destination}</h3>
      <div className="ops-grid">
        <div><small>المرسل</small><strong>{s.sender}</strong><a dir="ltr" href={'tel:' + s.sender_phone}>{s.sender_phone}</a></div>
        <div><small>المستلم</small><strong>{s.recipient}</strong><a dir="ltr" href={'tel:' + s.recipient_phone}>{s.recipient_phone}</a></div>
        <div className="ops-full"><small>عنوان التسليم</small>{s.address}</div>
        <div className="ops-full"><small>المحتويات</small>{s.description} • {s.pieces} قطعة • {s.weight} كغ</div>
        {s.notes && <div className="ops-full"><small>ملاحظات</small>{s.notes}</div>}
        <div><small>رسوم الشحن</small>{money(s.fee)}</div>
        <div><small>التحصيل عند التسليم</small>{money(s.cod)}</div>
        {s.collected_at && <div><small>تم التحصيل</small>{dateTime(s.collected_at)}</div>}
        {s.settled_at && <div><small>تمت التسوية</small>{dateTime(s.settled_at)}</div>}
      </div>
      {s.driver_name && <>
        <h3><Truck size={17} />{s.driver_name} • <bdi dir="ltr">{s.plate}</bdi></h3>
        {s.location ? <LiveMap location={s.location} /> : ['in_transit', 'arrived'].includes(s.status)
          && <p className="muted">لا يتوفر موقع حديث للعرض هنا.</p>}
      </>}
    </section>
    <section>
      <h3><History size={17} />سجل الشحنة</h3>
      <ol className="ops-history">
        {s.events.slice().reverse().map(event => <li key={event.id}>
          <strong>{event.note || statuses[event.status]}</strong>
          <small>{event.actor}</small>
          <time dateTime={event.created_at}>{dateTime(event.created_at)}</time>
        </li>)}
      </ol>
    </section>
  </div>
}

export function ShipmentDetail({ id, user, shipments, refresh, onClose, notify }: DialogProps & { id: number }) {
  const [shipment, setShipment] = useState<Detail>()
  const [action, setAction] = useState<Action>()
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    let timer: number
    async function load() {
      try {
        const data = await api<Detail>('/shipments/' + id)
        if (!active) return
        setShipment(data)
        setAction(old => old && availableActions(data, user.role).includes(old) ? old : undefined)
        if (terminal(data.status)) return
      } catch (err) {
        if (!active) return
        setError(message(err))
        setShipment(undefined)
        setAction(undefined)
        return
      }
      timer = window.setTimeout(load, 15000)
    }
    void load()
    return () => { active = false; window.clearTimeout(timer) }
  }, [id, revision, user.role])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !action) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const result = await api<{ pin?: string }>('/shipments/' + id + '/action', {
        action, note: String(form.get('note') || '').trim(),
        ...(action === 'assign' ? { driver_id: Number(form.get('driver_id')), vehicle_id: Number(form.get('vehicle_id')) } : {}),
      })
      if (result.pin) setPin(result.pin)
      setAction(undefined)
      setShipment(undefined)
      setRevision(r => r + 1)
      notify('تم تحديث الشحنة')
      void refresh()
    } catch (err) { setError(message(err)) }
    finally { setBusy(false) }
  }

  const label = (a: Action) => a === 'assign' && shipment?.status === 'assigned' ? 'تغيير الإسناد' : rules[a].label
  const options = shipment ? availableActions(shipment, user.role) : []
  return <Modal wide title="تفاصيل الشحنة" onClose={() => { if (!busy) onClose() }}>
    <div className="ops-stack">
      {pin && !terminal(shipment?.status || 'created') && <Pin value={pin} />}
      {shipment ? <>
        <div className="ops-row">
          <Badge status={shipment.status} />
          <span className="muted">موعد التسليم {day(shipment.due_date)}</span>
        </div>
        <TrackingTools shipment={shipment} />
        {shipment.status === 'arrived' && <p className="ops-hint">
          {shipment.cod > 0 && !shipment.collected_at
            ? 'يجب تحصيل المبلغ أولًا، ثم يؤكد المستلم الاستلام من رابط التتبّع.'
            : 'بانتظار أن يؤكد المستلم استلام شحنته بالرمز عبر رابط التتبّع.'}
        </p>}
        {action ? <form className="ops-action ops-stack" onSubmit={submit}>
          <strong>{label(action)}</strong>
          {action === 'assign' && <Assignment shipment={shipment} shipments={shipments} />}
          {action === 'reset_pin' && <p>سيُلغى الرمز الحالي فور إصدار الرمز الجديد.</p>}
          {action === 'collect' && <p>أؤكد استلام {money(shipment.cod)} من المستلم. لا يمكن تسجيل تعذّر التسليم بعد التحصيل.</p>}
          {action === 'settle' && <p>أؤكد تسوية {money(shipment.cod)} المحصّلة من المستلم.</p>}
          <label className="field">{rules[action].reason ? 'سبب الإجراء' : 'ملاحظة (اختياري)'}
            <input name="note" required={rules[action].reason} maxLength={500} />
          </label>
          <div className="ops-row">
            <button className={rules[action].reason ? 'btn danger' : 'btn primary'} disabled={busy}>
              {busy ? 'جارٍ الحفظ…' : 'تأكيد ' + label(action)}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => { setAction(undefined); setError('') }}>رجوع</button>
          </div>
        </form> : options.length > 0 && <div className="ops-row">{options.map((a, i) =>
          <button key={a} className={rules[a].reason ? 'btn danger' : i === 0 && a !== 'reset_pin' ? 'btn primary' : 'btn'}
            onClick={() => { setAction(a); setError('') }}>{label(a)}</button>)}</div>}
        {error && <div className="error" role="alert">{error}</div>}
        <ShipmentInfo shipment={shipment} />
      </> : error ? <>
        <div className="error" role="alert">{error}</div>
        <button className="btn" onClick={() => { setError(''); setRevision(r => r + 1) }}>إعادة المحاولة</button>
      </> : <Spinner />}
    </div>
  </Modal>
}
