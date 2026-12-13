import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, CalendarDays, Check, CircleCheck, ExternalLink, FlaskConical, LocateFixed, MapPin,
  Navigation, PackageCheck, Phone, Radio, RefreshCw, Search, ShieldCheck, Truck,
} from 'lucide-react';
import { statuses, type Location, type Shipment, type Tracking } from '../types';
import { api, dateTime, day, demo, localDemo, money, trackUrl, type PageProps } from './client';
import { Badge, Brand, Empty, Spinner } from './Shared';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './tracking.css';

type Coordinates = { lat: number; lng: number };

function tileProvider() {
  const template = import.meta.env.VITE_TILE_URL?.trim() || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  // An invalid private provider must not silently send location requests to a different service.
  try {
    const url = new URL(template);
    if (url.protocol !== 'https:' || url.username || url.password || /[{}]/.test(url.host)
      || !['{x}', '{y}', '{z}'].every(key => template.includes(key))
      || /[{}]/.test(template.replace(/\{[xyzr]\}/g, ''))) return null;
    return { template, hostname: url.hostname };
  } catch {
    return null;
  }
}

const provider = tileProvider();

export function MapAttribution() {
  if (!provider) return null;
  const credit = import.meta.env.VITE_TILE_ATTRIBUTION?.trim();
  return <div className="trk-credit" dir="auto">
    {provider.hostname === 'tile.openstreetmap.org'
      ? <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{credit || '© OpenStreetMap'}</a>
      : credit || provider.hostname}
  </div>;
}

export function DemoNotice() {
  return demo ? <p className="trk-demo"><FlaskConical size={16} />بيئة تجريبية • الشحنات مخصّصة للعرض فقط</p> : null;
}

export function useDeliveryMap() {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const [tilesFailed, setTilesFailed] = useState(!provider);

  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const view = L.map(node, { attributionControl: false, zoomControl: false, scrollWheelZoom: false });
    map.current = view;
    L.control.zoom({ zoomInTitle: 'تكبير', zoomOutTitle: 'تصغير' }).addTo(view);
    let timer: number | undefined;
    if (provider) {
      const tiles = L.tileLayer(provider.template, { maxZoom: 19 });
      const failed = new Set<HTMLElement>();
      tiles.on('tileerror', ({ tile }) => { failed.add(tile); setTilesFailed(true); });
      tiles.on('tileunload', ({ tile }) => {
        if (failed.delete(tile) && !failed.size) setTilesFailed(false);
      });
      tiles.on('loading', () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => setTilesFailed(true), 10_000);
      });
      tiles.on('load', () => {
        window.clearTimeout(timer);
        setTilesFailed(failed.size > 0);
      });
      tiles.addTo(view);
    }
    const observer = new ResizeObserver(() => view.invalidateSize());
    observer.observe(node);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      view.remove();
      map.current = null;
    };
  }, []);

  return { container, map, tilesFailed };
}

function LocationMap({ lat, lng }: Coordinates) {
  const { container, map, tilesFailed } = useDeliveryMap();
  const marker = useRef<L.Marker | null>(null);
  useEffect(() => () => { marker.current = null; }, []);
  useEffect(() => {
    const view = map.current;
    if (!view) return;
    const point = L.latLng(lat, lng);
    if (marker.current) {
      marker.current.setLatLng(point);
      view.panTo(point);
    } else {
      view.setView(point, 15);
      marker.current = L.marker(point, {
        icon: L.divIcon({ className: 'trk-marker', iconSize: [24, 24] }),
        title: 'آخر موقع مسجّل',
      }).addTo(view);
    }
  }, [map, lat, lng]);

  return <div className="trk-map">
    <div className="trk-canvas" ref={container} dir="ltr" aria-label="آخر موقع مسجّل للمندوب" />
    <button type="button" className="trk-center" title="توسيط الموقع" aria-label="توسيط الموقع"
      onClick={() => map.current?.setView([lat, lng], 15)}>
      <LocateFixed size={18} />
    </button>
    <MapAttribution />
    {tilesFailed && <span className="trk-tile-error" role="status">
      تعذّر تحميل خريطة الشوارع. آخر إحداثيات مسجّلة
      <bdi dir="ltr">{lat.toFixed(5)}, {lng.toFixed(5)}</bdi>
    </span>}
    <a className="trk-map-link" href={`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`} target="_blank" rel="noreferrer">
      فتح في خرائط Google <ExternalLink size={14} />
    </a>
  </div>;
}

const trackingMessage = {
  created: 'أُنشئت الشحنة، وننتظر وصولها إلى المستودع.',
  received: 'وصلت الشحنة إلى المستودع وهي قيد التجهيز للتوصيل.',
  assigned: 'أُسندت الشحنة إلى مندوب التوصيل.',
  in_transit: 'شُحنتك في الطريق إلى عنوان التوصيل.',
  arrived: 'وصل المندوب. أكّد الاستلام بعد تسلّم شحنتك فقط.',
  delivered: 'تم تأكيد استلام شحنتك بنجاح.',
  failed: 'تعذّرت محاولة التوصيل. تواصل مع المرسل لتنسيق الخطوة التالية.',
  returned: 'أُعيدت شحنتك إلى المرسل.',
  cancelled: 'أُلغيت هذه الشحنة. تواصل مع المرسل إذا كنت تحتاج إلى مساعدة.',
};

function isOnRoad({ status }: { status: string }) {
  return status === 'in_transit' || status === 'arrived';
}

function message(err: unknown) {
  return err instanceof Error ? err.message : 'حدث خطأ في الاتصال. حاول مرة أخرى.';
}

export function LiveMap({ location }: { location: Location }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, []);
  const outdated = now - Date.parse(location.updated_at) > 120_000;
  return <div className="trk-fix">
    <LocationMap lat={location.lat} lng={location.lng} />
    <div className="trk-fix-caption">
      <span className={outdated ? 'trk-old' : ''}><Radio size={15} />{outdated ? 'موقع سابق' : 'آخر موقع تقريبي'}</span>
      <time dateTime={location.updated_at}>{dateTime(location.updated_at)}</time>
      {location.accuracy > 150 && <small>دقّة الموقع التقريبية {Math.ceil(location.accuracy)} مترًا</small>}
    </div>
  </div>;
}

function numerals(value: string) {
  return value.replace(/[٠-٩۰-۹]/g, n => String(n.charCodeAt(0) & 15));
}

function Receipt({ shipment, onConfirmed }: { shipment: Tracking; onConfirmed: () => void }) {
  const [pin, setPin] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  if (shipment.cod > 0 && !shipment.collected_at) {
    return <div className="trk-callout" role="status">سيُتاح تأكيد الاستلام بعد أن يسجّل المندوب تحصيل {money(shipment.cod)}.</div>;
  }

  async function confirm() {
    setPending(true);
    setError('');
    try {
      await api('/track/' + encodeURIComponent(shipment.code) + '/confirm', { pin });
      onConfirmed();
    } catch (err) {
      setError(message(err));
      setPending(false);
    }
  }

  return <form className="trk-receipt" onSubmit={event => { event.preventDefault(); void confirm(); }}>
    <label className="field"><span>رمز الاستلام المكوّن من 6 أرقام</span>
      <input required autoComplete="one-time-code" dir="ltr" inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
        placeholder="••••••" value={pin} onChange={e => setPin(numerals(e.target.value).replace(/\D/g, ''))} />
    </label>
    <button type="submit" className="btn primary" disabled={pending || pin.length !== 6}><ShieldCheck size={18} />
      {pending ? 'جارٍ التأكيد…' : 'أؤكد استلام الشحنة'}
    </button>
    {error && <div className="error" role="alert">{error}</div>}
    <small>استخدم الرمز الذي وصلك من شركة الشحن، واحتفظ به لنفسك.</small>
  </form>;
}

function TrackingSearch() {
  const [query, setQuery] = useState('');
  return <section className="card trk-search">
    <span className="trk-icon"><Truck size={34} /></span>
    <h1>تتبّع شحنتك</h1>
    <p>أدخل رقم التتبّع الوارد في ملصق الشحنة أو رسالة الشحن.</p>
    <form onSubmit={e => {
      e.preventDefault();
      window.location.assign(trackUrl(query.trim().toUpperCase()));
    }}>
      <label className="field">رقم التتبّع
        <input dir="ltr" required minLength={6} maxLength={48} pattern="[A-Za-z0-9\-]{6,48}"
          placeholder="ZS-XXXX-XXXX-XXXX-XXXX-XXXX" autoComplete="off" spellCheck={false}
          value={query} onChange={e => setQuery(numerals(e.target.value).trim())} />
      </label>
      <button className="btn primary"><Search size={18} /> تتبّع الشحنة</button>
    </form>
    {localDemo && <a className="trk-example" href={trackUrl('ZS-DEMO-2026')}>جرّب الشحنة <bdi>ZS-DEMO-2026</bdi> برمز الاستلام 246810</a>}
  </section>;
}

function TrackingResult({ code }: { code: string }) {
  const [shipment, setShipment] = useState<Tracking>();
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    setPending(true);
    try {
      const data = await api<Tracking>('/track/' + encodeURIComponent(code));
      if (request.current === id) {
        setShipment(data);
        setError('');
      }
    } catch (err) {
      if (request.current === id) setError(message(err));
    } finally {
      if (request.current === id) setPending(false);
    }
  }, [code]);

  useEffect(() => {
    void refresh();
    return () => { request.current++; };
  }, [refresh]);

  const watch = shipment && !['cancelled', 'returned', 'delivered'].includes(shipment.status);
  useEffect(() => {
    if (!watch || pending || confirmed) return;
    const update = () => { if (!document.hidden) void refresh(); };
    const interval = window.setInterval(update, 20_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', update);
    };
  }, [refresh, watch, pending, confirmed]);

  const reload = <button className="btn sm" disabled={pending} onClick={refresh}><RefreshCw size={15} /> تحديث</button>;
  if (!shipment) {
    if (pending) return <Spinner />;
    return <section className="card trk-search">
      <h1>تعذّر عرض الشحنة</h1>
      <p role="alert">{error}</p>
      <div className="trk-actions">{reload}<a className="btn primary" href="/track">إدخال رقم آخر</a></div>
    </section>;
  }

  const delivered = confirmed || shipment.status === 'delivered';
  const end = delivered || ['cancelled', 'returned'].includes(shipment.status);
  const status = delivered ? 'delivered' : shipment.status;
  const events = [...shipment.events].reverse();

  return <>
    <div className="trk-head">
      <div><h1>تتبّع شحنتك</h1><bdi dir="ltr">{shipment.code}</bdi></div>
      <div className="trk-actions">{reload}<a href="/track" className="btn sm">تتبّع شحنة أخرى</a></div>
    </div>
    {error && <div className="error" role="alert">تعذّر تحديث البيانات. {error}</div>}
    <div className="trk-columns">
      <div className="trk-stack">
        <section className={'card trk-overview' + (delivered ? ' trk-complete' : '')}>
          <div className="trk-pair">
            <span className="trk-icon">{delivered ? <PackageCheck /> : <Truck />}</span>
            <Badge status={status} />
          </div>
          <h2 role="status">{trackingMessage[status]}</h2>
          <div className="trk-route"><b>{shipment.origin}</b><span/><ArrowLeft size={17} /><b>{shipment.destination}</b></div>
          {!end && <div className="trk-pair"><span>موعد التوصيل المتوقع</span><strong>{day(shipment.due_date)}</strong></div>}
          {shipment.delivered_at && <div className="trk-pair"><span>تاريخ التسليم</span><strong>{dateTime(shipment.delivered_at)}</strong></div>}
          {(shipment.cod > 0 && (!end || delivered)) && <div className="trk-pair"><span>{shipment.collected_at ? 'تم التحصيل' : 'الدفع عند الاستلام'}</span>
            <strong>{money(shipment.cod)}</strong>
          </div>}
          {status === 'arrived' && <Receipt shipment={shipment} onConfirmed={() => { setConfirmed(true); void refresh(); }} />}
        </section>
        {isOnRoad({ status }) && <section className="card trk-driver">
          <div className="trk-pair">
            <h2>موقع المندوب</h2>
            {shipment.driver_name && <span>{shipment.driver_name} {shipment.plate && <>· <bdi>{shipment.plate}</bdi></>}</span>}
          </div>
          {shipment.location && !error ? <LiveMap location={shipment.location} /> :
            <div className="trk-callout">الموقع غير متاح حاليًا. سيظهر هنا عندما يشارك المندوب موقعه.</div>}
        </section>}
      </div>
      <section className="card trk-history">
        <h2>سجلّ الشحنة</h2>
        <ol>{events.map((event, i) =>
          <li key={event.created_at + i}>
            <span><Check size={13} /></span>
            <div><strong>{statuses[event.status]}</strong><time dateTime={event.created_at}>{dateTime(event.created_at)}</time></div>
          </li>,
        )}</ol>
      </section>
    </div>
  </>;
}

export function TrackingPage({ code }: { code: string }) {
  return <div className="trk-public" dir="rtl">
    <header><div><Brand /><a href="/" className="btn sm">دخول الحساب <ArrowLeft size={15} /></a></div></header>
    <main><DemoNotice />{code ? <TrackingResult key={code} code={code} /> : <TrackingSearch />}</main>
  </div>;
}

function DriverLocation({ shipments }: Pick<PageProps, 'shipments'>) {
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState('');
  const [lastSent, setLastSent] = useState('');
  const uploads = useRef(new Map<string, Promise<unknown>>());
  useEffect(() => {
    if (!sharing) return;
    return () => {
      // keepalive lets the browser finish the revocation during a page transition.
      for (const [id, lastUpload] of uploads.current) {
        // Send the deletion after the last update, even if stop was pressed mid-request.
        void lastUpload.catch(() => null).then(() => fetch('/api/shipments/' + id + '/location/stop', {
          method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' }, keepalive: true,
        })).then(res => {
          if (!res.ok && res.status !== 409) throw Error();
        }).catch(() => setError('توقف الإرسال. قد يبقى آخر موقع ظاهرًا للمستلم حتى 15 دقيقة.'));
      }
      uploads.current.clear();
    };
  }, [sharing]);

  // The parent regularly replaces the list. Restart the GPS loop only if its recipients change.
  const activeIds = shipments.filter(isOnRoad).map(s => s.id).sort((a, b) => a - b).join(',');
  useEffect(() => {
    if (!activeIds) {
      setSharing(false);
      setError('');
      setLastSent('');
      return;
    }
    if (!sharing) return;
    let cancelled = false;
    let timer: number;
    const ids = activeIds.split(',');
    function position() {
      if (cancelled || document.hidden) return;
      navigator.geolocation.getCurrentPosition(async ({ coords }) => {
        if (cancelled || document.hidden) return;
        const fix = { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy };
        const results = await Promise.allSettled(ids.map(id => {
          const upload = api('/shipments/' + id + '/location', fix);
          uploads.current.set(id, upload);
          return upload;
        }));
        if (cancelled) return;
        const failed = results.filter(result => result.status === 'rejected').length;
        if (failed < ids.length) setLastSent(new Date().toISOString());
        setError(failed ? 'تعذّر إرسال الموقع لبعض الشحنات. سنعيد المحاولة تلقائيًا.' : '');
        timer = window.setTimeout(position, 25_000);
      }, err => {
        if (cancelled) return;
        if (err.code === err.PERMISSION_DENIED) {
          setError('لم تسمح بمشاركة الموقع. فعّل إذن الموقع في إعدادات المتصفح ثم أعد المحاولة.');
          setSharing(false);
        } else {
          setError('تعذّر تحديد موقعك. تأكد من تشغيل GPS. سنعيد المحاولة تلقائيًا.');
          timer = window.setTimeout(position, 25_000);
        }
      }, { enableHighAccuracy: true, maximumAge: 5_000, timeout: 15_000 });
    }
    const pause = () => { if (document.hidden) setSharing(false); };
    document.addEventListener('visibilitychange', pause);
    position();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', pause);
    };
  }, [activeIds, sharing]);

  function toggle() {
    setError('');
    if (!sharing && (!navigator.geolocation || !window.isSecureContext)) {
      setError('يتطلب تحديد الموقع متصفّحًا يدعم GPS واتصالًا آمنًا عبر HTTPS.');
      return;
    }
    setLastSent('');
    setSharing(!sharing);
  }

  return <section className={'card trk-gps' + (sharing ? ' trk-sharing' : '')}>
    <span className="trk-icon"><Navigation size={23} /></span>
    <div>
      <h2>مشاركة الموقع</h2>
      {demo && <p className="trk-warning">هذه بيئة تجريبية. عند التفعيل سيُرسل موقع جهازك الفعلي.</p>}
      <p>{!activeIds ? 'ابدأ التوصيل لتفعيل مشاركة موقعك.' :
        'يرى مستلمو الشحنات الجاري توصيلها موقعك التقريبي. يتوقف التحديث عند مغادرة الصفحة.'}</p>
      {sharing && !error && <p role="status">{lastSent ? 'آخر إرسال ' + dateTime(lastSent) : 'جارٍ تحديد موقعك…'}</p>}
      {error && <div className="error" role="alert">{error}</div>}
    </div>
    <button className={'btn' + (sharing ? '' : ' primary')} aria-pressed={sharing} disabled={!activeIds} onClick={toggle}>
      <Radio size={17} />{sharing ? 'إيقاف المشاركة' : 'مشاركة موقعي'}
    </button>
  </section>;
}

function Job({ shipment: s, open, driver }: { shipment: Shipment; open: PageProps['open']; driver: boolean }) {
  const action = s.status === 'assigned' ? 'بدء التوصيل' : s.status === 'in_transit' ? 'تسجيل الوصول'
    : s.status === 'arrived' && s.cod && !s.collected_at ? 'تسجيل التحصيل' : 'تفاصيل الشحنة';
  const active = isOnRoad(s) || s.status === 'assigned';
  return <article className="card trk-job">
    <div className="trk-pair"><bdi dir="ltr">{s.code}</bdi><Badge status={s.status} /></div>
    <h3>{s.recipient}</h3>
    <p><MapPin size={16} /><span>{s.destination}، {s.address}</span></p>
    <p><CalendarDays size={16} /> {s.delivered_at ? dateTime(s.delivered_at) : day(s.due_date)}
      {s.plate && <><Truck size={16} /><bdi>{s.plate}</bdi></>}
    </p>
    {s.cod > 0 && !['cancelled', 'returned'].includes(s.status) && <strong className="trk-cod">{s.settled_at ? 'تمت التسوية' : s.collected_at ? 'تم التحصيل' : 'الدفع عند الاستلام'} · {money(s.cod)}</strong>}
    {driver && s.status === 'arrived' && (!s.cod || s.collected_at) && <small>بانتظار تأكيد المستلم عبر رابط التتبّع.</small>}
    <div className="trk-actions">
      {driver ? <>
        <button className={'btn' + (active ? ' primary' : '')} onClick={() => open(s.id)}>{action}<ArrowLeft size={15} /></button>
        {active && <a className="btn" href={'tel:' + s.recipient_phone.replace(/[^+0-9]/g, '')}><Phone size={16} /> اتّصال</a>}
      </> : <a className="btn" href={trackUrl(s.code)}><Navigation size={16} /> تتبّع الشحنة</a>}
    </div>
  </article>;
}

function Jobs({ shipments, open, user }: PageProps) {
  const driver = user.role === 'driver';
  const [filter, setFilter] = useState('active');
  const [search, setSearch] = useState('');
  const active = shipments.filter(s => !['delivered', 'returned', 'cancelled', 'failed'].includes(s.status));
  const lists = [
    { id: 'active', label: driver ? 'المهام الجارية' : 'الشحنات الجارية', items: active, Icon: Truck },
    { id: 'delivered', label: 'تم التسليم', items: shipments.filter(s => s.status === 'delivered'), Icon: CircleCheck },
    { id: 'all', label: 'الكل', items: shipments, Icon: PackageCheck },
  ];
  const query = search.toLowerCase().trim();
  const visible = lists.find(l => l.id === filter)!.items.filter(s =>
    [s.code, s.recipient, s.recipient_phone, s.destination, s.address].some(field => field.toLowerCase().includes(query)));
  if (filter === 'active') visible.sort((a, b) => a.due_date.localeCompare(b.due_date));

  return <div className="trk-stack">
    {driver && <DriverLocation shipments={shipments} />}
    <div className="trk-toolbar">
      <div className="trk-tabs">{lists.map(({ id, label, items, Icon }) =>
        <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
          <Icon size={16} /> {label} <span>{items.length}</span>
        </button>,
      )}</div>
      <input type="search" aria-label="بحث في الشحنات" placeholder="ابحث برقم الشحنة أو المستلم أو الوجهة" value={search} onChange={e => setSearch(e.target.value)} />
    </div>
    {visible.length === 0 ? <Empty text={query ? 'لا توجد نتائج مطابقة' : 'لا توجد شحنات في هذه القائمة'} /> :
      <div className="trk-jobs">{visible.map(s => <Job key={s.id} shipment={s} open={open} driver={driver} />)}</div>}
  </div>;
}

export function Driver(props: PageProps) { return <Jobs {...props} />; }
export function Customer(props: PageProps) { return <Jobs {...props} />; }
