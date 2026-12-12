import { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface MapMarker {
  id: string | number;
  lat: number;
  lng: number;
  kind: 'driver' | 'destination' | 'branch' | 'stop' | 'pickup' | 'me';
  label?: string;
  color?: string;
  popup?: string;
  heading?: number | null;
  active?: boolean;
  seq?: number;
  onClick?: () => void;
}

const SVG = {
  truck: '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>',
  home: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  warehouse: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35A2 2 0 0 1 3.26 6.5l8-3.2a2 2 0 0 1 1.48 0l8 3.2A2 2 0 0 1 22 8.35Z"/><path d="M6 18h12"/><path d="M6 14h12"/><rect width="12" height="12" x="6" y="10"/></svg>',
  box: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
};

function icon(m: MapMarker) {
  const color = m.color || '#148478';
  let html = '';
  let size: [number, number] = [34, 34];
  if (m.kind === 'driver' || m.kind === 'me') {
    size = [44, 44];
    html = `<div style="position:relative;width:44px;height:44px">
      ${m.active !== false ? `<span class="pulse-ring" style="position:absolute;inset:4px;border-radius:9999px;background:${color};opacity:.35"></span>` : ''}
      <div style="position:absolute;inset:6px;border-radius:9999px;background:${color};color:#fff;display:flex;align-items:center;justify-content:center;border:3px solid #fff;box-shadow:0 4px 14px rgba(15,37,48,.35)">${SVG.truck}</div>
      ${m.label ? `<div style="position:absolute;top:44px;left:50%;transform:translateX(-50%);white-space:nowrap;background:#0f2530;color:#fff;font-size:11px;padding:2px 8px;border-radius:999px;font-weight:600">${m.label}</div>` : ''}
    </div>`;
  } else if (m.kind === 'branch') {
    html = `<div style="width:34px;height:34px;border-radius:10px;background:#0f2530;color:#5eead4;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 4px 12px rgba(15,37,48,.3)">${SVG.warehouse}</div>`;
  } else if (m.kind === 'destination') {
    size = [36, 44];
    html = `<div style="position:relative;width:36px;height:44px"><svg viewBox="0 0 36 44" width="36" height="44"><path d="M18 43s15-13.5 15-25A15 15 0 0 0 3 18c0 11.5 15 25 15 25z" fill="${color}" stroke="#fff" stroke-width="2.5"/></svg><div style="position:absolute;top:8px;left:10px;color:#fff">${SVG.home}</div></div>`;
  } else {
    size = [28, 28];
    html = `<div style="width:28px;height:28px;border-radius:9999px;background:${m.kind === 'pickup' ? '#6a4ce2' : color};color:#fff;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 8px rgba(15,37,48,.3);font-size:12px;font-weight:700">${m.seq ?? SVG.box}</div>`;
  }
  return L.divIcon({ html, className: '', iconSize: size, iconAnchor: m.kind === 'destination' ? [18, 43] : [size[0] / 2, size[1] / 2], popupAnchor: [0, -size[1] / 2] });
}

interface Props {
  markers: MapMarker[];
  paths?: { points: [number, number][]; color?: string; dashed?: boolean }[];
  center?: [number, number];
  zoom?: number;
  className?: string;
  fitKey?: string | number; // change to refit bounds
  follow?: string | number | null; // marker id to keep centered
}

/** Leaflet map with OpenStreetMap tiles, diffed markers (no flicker on live updates). */
export default function MapView({ markers, paths = [], center = [24.7136, 46.6753], zoom = 11, className, fitKey, follow }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<Map<string, L.Marker>>(new Map());
  const pathLayer = useRef<L.LayerGroup | null>(null);
  const fitted = useRef<string | number | undefined>(undefined);

  useEffect(() => {
    if (!el.current || map.current) return;
    map.current = L.map(el.current, { zoomControl: true, attributionControl: true }).setView(center, zoom);
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      maxZoom: 19,
      subdomains: 'abcd',
      attribution: '&copy; OpenStreetMap &copy; CARTO',
    }).addTo(map.current);
    pathLayer.current = L.layerGroup().addTo(map.current);
    const ro = new ResizeObserver(() => map.current?.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      map.current?.remove();
      map.current = null;
      layer.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const seen = new Set<string>();
    for (const mk of markers) {
      if (mk.lat == null || mk.lng == null) continue;
      const key = `${mk.kind}:${mk.id}`;
      seen.add(key);
      let marker = layer.current.get(key);
      const sig = `${mk.color}|${mk.label}|${mk.active}|${mk.seq}`;
      if (!marker) {
        marker = L.marker([mk.lat, mk.lng], { icon: icon(mk), zIndexOffset: mk.kind === 'driver' || mk.kind === 'me' ? 1000 : 0 }).addTo(m);
        (marker as any)._sig = sig;
        layer.current.set(key, marker);
      } else {
        marker.setLatLng([mk.lat, mk.lng]);
        if ((marker as any)._sig !== sig) {
          marker.setIcon(icon(mk));
          (marker as any)._sig = sig;
        }
      }
      if (mk.popup) marker.bindPopup(mk.popup);
      marker.off('click');
      if (mk.onClick) marker.on('click', mk.onClick);
    }
    for (const [key, marker] of layer.current) {
      if (!seen.has(key)) {
        marker.remove();
        layer.current.delete(key);
      }
    }
    if (fitKey !== undefined && fitted.current !== fitKey) {
      const pts = markers.filter((x) => x.lat != null).map((x) => [x.lat, x.lng] as [number, number]);
      paths.forEach((p) => pts.push(...p.points));
      if (pts.length > 1) m.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 15 });
      else if (pts.length === 1) m.setView(pts[0], 14);
      fitted.current = fitKey;
    }
    if (follow != null) {
      const f = markers.find((x) => x.id === follow);
      if (f) m.panTo([f.lat, f.lng], { animate: true });
    }
  }, [markers, fitKey, follow, paths]);

  useEffect(() => {
    const g = pathLayer.current;
    if (!g) return;
    g.clearLayers();
    for (const p of paths) {
      if (p.points.length < 2) continue;
      L.polyline(p.points, { color: p.color || '#148478', weight: 4, opacity: 0.85, dashArray: p.dashed ? '6 8' : undefined, lineCap: 'round' }).addTo(g);
    }
  }, [paths]);

  return <div ref={el} className={className || 'h-96 w-full rounded-2xl'} />;
}
