import { useEffect, useRef, useState } from 'react';
import { Coffee, Navigation, NavigationOff, Power } from 'lucide-react';
import { post } from '../../lib/api';
import { useApi, useLive } from '../../lib/hooks';
import { cx } from '../../components/ui';

const SEND_EVERY_MS = 12000;
const MIN_MOVE_M = 25;

function distM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000;
  const toR = (d: number) => (d * Math.PI) / 180;
  const dLat = toR(b.lat - a.lat);
  const dLng = toR(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Driver presence bar: availability status + continuous GPS sharing while on shift. */
export function LocationSharer() {
  const { data, setData, reload } = useApi<any>('/driver/summary');
  const status: string = data?.profile?.status || 'offline';
  const [gps, setGps] = useState<'off' | 'waiting' | 'on' | 'denied'>('off');
  const last = useRef<{ lat: number; lng: number; at: number } | null>(null);
  useLive('run', () => reload());

  const sharing = status !== 'offline';
  useEffect(() => {
    if (!sharing || !('geolocation' in navigator)) {
      setGps('off');
      return;
    }
    setGps('waiting');
    const id = navigator.geolocation.watchPosition(
      (p) => {
        setGps('on');
        const cur = { lat: p.coords.latitude, lng: p.coords.longitude };
        const prev = last.current;
        if (prev && Date.now() - prev.at < SEND_EVERY_MS && distM(prev, cur) < MIN_MOVE_M) return;
        last.current = { ...cur, at: Date.now() };
        post('/driver/location', {
          ...cur,
          speed: p.coords.speed != null ? Math.round(p.coords.speed * 3.6) : undefined,
          heading: p.coords.heading ?? undefined,
          accuracy: p.coords.accuracy,
        }).catch(() => {});
      },
      (e) => setGps(e.code === e.PERMISSION_DENIED ? 'denied' : 'waiting'),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [sharing]);

  const setStatus = async (s: string) => {
    setData((d: any) => d && { ...d, profile: { ...d.profile, status: s } });
    await post('/driver/status', { status: s }).catch(() => {});
  };

  const opts = [
    { v: 'available', label: 'متاح', icon: Power, on: 'bg-emerald-500' },
    { v: 'on_break', label: 'استراحة', icon: Coffee, on: 'bg-amber-500' },
    { v: 'offline', label: 'خارج الدوام', icon: Power, on: 'bg-slate-500' },
  ];
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-2xl bg-white/10 p-1.5">
      <div className="flex gap-1">
        {status === 'on_route' ? (
          <span className="rounded-xl bg-brand-500 px-3 py-1.5 text-xs font-semibold">في جولة</span>
        ) : (
          opts.map((o) => (
            <button key={o.v} onClick={() => setStatus(o.v)} className={cx('flex items-center gap-1 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-xs font-medium transition', status === o.v ? `${o.on} text-white shadow` : 'text-white/70 hover:bg-white/10')}>
              <o.icon className="size-3.5" />{o.label}
            </button>
          ))
        )}
      </div>
      <span className={cx('flex items-center gap-1.5 whitespace-nowrap px-2 py-1 text-[11px]', gps === 'on' ? 'text-emerald-300' : gps === 'denied' ? 'text-rose-300' : 'text-white/60')}>
        {gps === 'on' ? <Navigation className="size-3.5" /> : <NavigationOff className="size-3.5" />}
        {gps === 'on' ? 'الموقع مُشارك' : gps === 'waiting' ? 'جارٍ تحديد الموقع…' : gps === 'denied' ? 'فعّل إذن الموقع' : 'الموقع متوقف'}
      </span>
    </div>
  );
}
