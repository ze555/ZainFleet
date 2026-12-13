import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import {
  ChevronDown, ChevronLeft, ExternalLink, LocateFixed, MapPinOff, Navigation, RefreshCw, Truck,
} from 'lucide-react'
import { statuses, type Location, type Shipment } from '../types'
import { api, dateTime, type PageProps } from './client'
import { Empty, Spinner } from './Shared'
import { DemoNotice, MapAttribution, useDeliveryMap } from './Tracking'
import './fleet.css'

type Fix = Location & { shipment_id: number }
type State = 'recent' | 'stale' | 'missing'
type Courier = {
  id: number
  name: string
  plate: string
  state: State
  fix?: Fix
  jobs: Shipment[]
}

const filters = {
  all: 'الكل',
  recent: 'موقع حديث',
  stale: 'موقع سابق',
  missing: 'دون موقع',
}

function couriers(shipments: Shipment[], fixes: Fix[], now: number) {
  const byShipment = new Map(fixes.map(fix => [fix.shipment_id, fix]))
  const drivers = new Map<number, Courier>()
  for (const job of shipments) {
    if (!job.driver_id || !['in_transit', 'arrived'].includes(job.status)) continue
    let driver = drivers.get(job.driver_id)
    if (!driver) {
      driver = { id: job.driver_id, name: job.driver_name ?? 'مندوب', plate: job.plate ?? '', state: 'missing', jobs: [] }
      drivers.set(driver.id, driver)
    }
    driver.jobs.push(job)
    const fix = byShipment.get(job.id)
    if (fix && (!driver.fix || Date.parse(fix.updated_at) > Date.parse(driver.fix.updated_at))) {
      driver.fix = fix
      driver.state = now - Date.parse(fix.updated_at) <= 120_000 ? 'recent' : 'stale'
    }
  }
  return [...drivers.values()].sort((a, b) => a.name.localeCompare(b.name, 'ar'))
}

function fit(view: L.Map, drivers: Courier[]) {
  const coords = drivers.flatMap(driver => driver.fix ? [L.latLng(driver.fix.lat, driver.fix.lng)] : [])
  if (coords.length) view.fitBounds(L.latLngBounds(coords), { padding: [45, 64], maxZoom: 14, animate: false })
}

interface MapProps {
  drivers: Courier[]
  selected?: Courier
  select: (id: number) => void
}

function CourierMap({ drivers, selected, select }: MapProps) {
  const { container, map, tilesFailed } = useDeliveryMap()
  const previous = useRef('')
  useEffect(() => {
    const view = map.current
    if (!view) return
    const group = L.layerGroup().addTo(view)
    const visible = drivers.filter(driver => driver.fix)
    const key = visible.map(driver => driver.id).join(',')
    for (const [index, driver] of visible.entries()) {
      const { lat, lng } = driver.fix!
      const active = driver.id === selected?.id
      const label = document.createElement('span')
      label.textContent = driver.name.split(' ')[0]
      if (index % 2) label.className = 'fleet-below'
      const icon = L.divIcon({
        className: 'fleet-pin ' + driver.state + (active ? ' chosen' : ''),
        iconSize: [18, 18], html: label,
      })
      L.marker([lat, lng], {
        icon, title: driver.name + ' · ' + driver.plate, zIndexOffset: active ? 10000 : 0,
      }).on('click', () => select(driver.id)).addTo(group)
    }
    if (selected?.fix) {
      view.setView([selected.fix.lat, selected.fix.lng], Math.max(view.getZoom() || 0, 14), { animate: false })
      previous.current = ''
    } else if (previous.current !== key) {
      fit(view, visible)
      previous.current = key
    }
    return () => { group.remove() }
  }, [drivers, map, selected, select])

  return <div className="fleet-map">
    <div className="fleet-canvas" ref={container} dir="ltr" aria-label="مواقع مندوبي التوصيل" />
    <button type="button" className="btn sm fleet-fit" onClick={() => {
      select(0)
      if (map.current) fit(map.current, drivers)
    }}><LocateFixed size={16} />عرض الكل</button>
    <MapAttribution />
    {tilesFailed && <p className="fleet-offline" role="status">
      تعذّر تحميل خريطة الشوارع. اختر مندوبًا لعرض آخر إحداثياته وفتحها في خرائط Google.
    </p>}
  </div>
}

function CourierCard({ driver, active, select, open }: {
  driver: Courier
  active: boolean
  select: MapProps['select']
  open: PageProps['open']
}) {
  const { name, plate, fix, jobs, id, state } = driver
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    if (active) card.current?.scrollIntoView({ block: 'nearest' })
  }, [active])

  return <article ref={card} className={'fleet-row ' + state + (active ? ' selected' : '')}>
    <button className="fleet-select" onClick={() => select(active ? 0 : id)} aria-expanded={active}>
      <span className="fleet-truck"><Truck size={20} /></span>
      <span><strong>{name}</strong><small><bdi>{plate}</bdi> · الشحنات {jobs.length}</small></span>
      <ChevronDown size={16} />
    </button>
    <p><b>{filters[state]}</b>{fix && <time dateTime={fix.updated_at}>{dateTime(fix.updated_at)}</time>}</p>
    {active && <>
      {fix && <a className="fleet-link" href={`https://www.google.com/maps/search/?api=1&query=${fix.lat},${fix.lng}`}
        target="_blank" rel="noreferrer">
        <Navigation size={14} /><bdi dir="ltr">{fix.lat.toFixed(5)}, {fix.lng.toFixed(5)}</bdi>
        <ExternalLink size={14} /><span>خرائط Google</span>
      </a>}
      <div className="fleet-tasks">
        {jobs.map(s => <button key={s.id} onClick={() => open(s.id)}>
          <span><bdi dir="ltr">{s.code}</bdi><small>{statuses[s.status]} · {s.destination} · {s.recipient}</small></span>
          <ChevronLeft size={16} />
        </button>)}
      </div>
    </>}
  </article>
}

export function Fleet({ shipments, open }: PageProps) {
  const [fixes, setFixes] = useState<Fix[]>()
  const [error, setError] = useState('')
  const [updated, setUpdated] = useState(Date.now)
  const [pending, setPending] = useState(false)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<keyof typeof filters>('all')
  const [selected, select] = useState(0)
  const request = useRef(0)
  const refresh = useCallback(async () => {
    const id = ++request.current
    setPending(true)
    try {
      const data = await api<Fix[]>('/fleet')
      if (id === request.current) {
        setUpdated(Date.now())
        setFixes(data)
        setError('')
      }
    } catch (err) {
      if (id === request.current) {
        setFixes(undefined)
        setError(err instanceof Error ? err.message : 'تعذّر تحميل المواقع')
      }
    } finally {
      if (id === request.current) setPending(false)
    }
  }, [])

  useEffect(() => {
    const update = () => { if (!document.hidden) void refresh() }
    update()
    const timer = window.setInterval(update, 25_000)
    document.addEventListener('visibilitychange', update)
    return () => {
      request.current++
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [refresh])

  const all = useMemo(() => couriers(shipments, fixes ?? [], updated), [shipments, fixes, updated])
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return all.filter(d => (filter === 'all' || d.state === filter)
      && [d.name, d.plate, ...d.jobs.flatMap(j => [j.code, j.recipient, j.destination])]
        .some(value => value.toLowerCase().includes(q)))
  }, [all, filter, search])
  const active = visible.find(driver => driver.id === selected)

  return <section className="card fleet">
    <DemoNotice />
    <div className="fleet-toolbar">
      <div>
        <h2>مواقع المندوبين</h2>
        <p>أحدث موقع لكل مندوب أثناء التوصيل. يُعدّ الموقع سابقًا بعد دقيقتين.</p>
      </div>
      <div>
        {fixes && <small>آخر تحديث {dateTime(new Date(updated).toISOString())}</small>}
        <button className="btn sm" onClick={refresh} disabled={pending}><RefreshCw size={15} /> تحديث</button>
      </div>
    </div>
    {error ? <p className="error" role="alert">{error}</p> : !fixes ? <Spinner /> :
      <div className="fleet-body">
        <div className="fleet-sidebar">
          <input type="search" aria-label="بحث في مهام المندوبين" value={search} placeholder="المندوب أو اللوحة أو الشحنة"
            onChange={e => { setSearch(e.target.value); select(0) }} />
          <div className="fleet-filters">
            {(Object.keys(filters) as (keyof typeof filters)[]).map(key =>
              <button key={key} className={key} aria-pressed={filter === key} onClick={() => { setFilter(key); select(0) }}>
                {filters[key]} <b>{key === 'all' ? all.length : all.filter(driver => driver.state === key).length}</b>
              </button>)}
          </div>
          <div className="fleet-list">
            {visible.map(driver => <CourierCard key={driver.id} driver={driver} active={active?.id === driver.id} select={select} open={open} />)}
            {!visible.length && <Empty text={all.length ? 'لا توجد نتائج مطابقة' : 'لا توجد شحنات قيد التوصيل حاليًا'} />}
          </div>
        </div>
        {visible.some(driver => driver.fix)
          ? <CourierMap drivers={visible} selected={active} select={select} />
          : <div className="fleet-none"><MapPinOff size={32} /> لا توجد مواقع لعرضها</div>}
      </div>}
  </section>
}
