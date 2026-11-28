import React from 'react';

export type Role = 'admin' | 'company_admin' | 'employee' | 'user';

export async function api<T>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(url, {
    method: init?.method || 'GET',
    cache: 'no-store',
    headers: init?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || 'تعذر تنفيذ الطلب (' + res.status + ')');
  return data as T;
}

export interface SafetyEvent {
  id: number;
  imei: string;
  vehicle: string;
  type: string;
  typeLabel: string;
  severity: 'info' | 'warning' | 'critical';
  occurredAt: string;
  latitude: number | null;
  longitude: number | null;
  speedKmh: number | null;
  driver: string | null;
  details: Record<string, unknown>;
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
  ackNote: string | null;
}

export interface ScoreRow {
  driverKey: string;
  driver: string;
  vehicles: string[];
  distanceKm: number;
  drivingHours: number;
  idleHours: number;
  events: Record<string, number>;
  violations: number;
  score: number;
  grade: string;
}

export interface Geofence {
  id: number;
  companyId: string | null;
  name: string;
  kind: 'restricted' | 'site' | 'speed_zone';
  shape: 'circle' | 'polygon';
  centerLat: number | null;
  centerLon: number | null;
  radiusM: number | null;
  polygon: [number, number][] | null;
  speedLimitKmh: number | null;
  enabled: boolean;
}

export const KIND_LABELS: Record<Geofence['kind'], string> = { restricted: 'منطقة محظورة', site: 'موقع عمل / حقل', speed_zone: 'منطقة سرعة محددة' };
export const KIND_COLORS: Record<Geofence['kind'], string> = { restricted: '#ef4444', site: '#22c55e', speed_zone: '#f59e0b' };

export function rangeQuery(days: number, extra: Record<string, string> = {}): string {
  const to = new Date();
  const from = new Date(to.getTime() - days * 86400_000);
  return new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), ...extra }).toString();
}

export const fmtTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ar-LY', { dateStyle: 'short', timeStyle: 'short' }) : '—');

export function SeverityBadge({ severity }: { severity: string }) {
  const map: Record<string, [string, string]> = {
    critical: ['حرج', 'bg-red-900/70 text-red-200 border-red-700'],
    warning: ['تحذير', 'bg-amber-900/60 text-amber-200 border-amber-700'],
    info: ['معلومة', 'bg-sky-900/60 text-sky-200 border-sky-700'],
  };
  const [label, cls] = map[severity] || [severity, 'bg-slate-800 text-slate-200 border-slate-600'];
  return <span className={'inline-block rounded-full border px-2 py-0.5 text-xs font-bold ' + cls}>{label}</span>;
}

export function GradeBadge({ score, grade }: { score: number; grade: string }) {
  const color = score >= 90 ? '#22c55e' : score >= 80 ? '#84cc16' : score >= 70 ? '#eab308' : score >= 60 ? '#f97316' : '#ef4444';
  return (
    <span className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-bold" style={{ background: color + '22', color, border: '1px solid ' + color }}>
      {score}
      <small>{grade}</small>
    </span>
  );
}

export function Card({ title, children, actions }: { title?: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-100">
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h3 className="font-bold text-cyan-300">{title}</h3>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Kpi({ label, value, hint, color = '#67e8f9' }: { label: string; value: React.ReactNode; hint?: string; color?: string }) {
  return (
    <div className="rounded-2xl border border-slate-700 bg-gradient-to-br from-slate-800 to-slate-950 p-4">
      <small className="text-slate-300">{label}</small>
      <div className="mt-1 text-3xl font-bold" style={{ color }}>{value}</div>
      {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

export function Message({ text, error }: { text: string; error?: boolean }) {
  if (!text) return null;
  return <p className={'my-2 rounded-lg p-2 text-sm ' + (error ? 'bg-red-950 text-red-200' : 'bg-emerald-950 text-emerald-200')}>{text}</p>;
}

export const inputCls = 'w-full rounded-xl border border-slate-600 bg-slate-800 p-2 text-white';
export const btnCls = 'rounded-xl bg-cyan-700 px-4 py-2 font-bold text-white disabled:opacity-50';
export const btnGhost = 'rounded-xl border border-slate-600 px-3 py-2 text-slate-200';

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-slate-300">{label}</span>
      {children}
      {hint && <small className="mt-1 block text-slate-500">{hint}</small>}
    </label>
  );
}

export function mapLink(lat: number | null, lon: number | null) {
  if (lat === null || lon === null) return null;
  return 'https://www.google.com/maps?q=' + lat.toFixed(6) + ',' + lon.toFixed(6);
}

export const escapeHtml = (v: unknown) => String(v ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
