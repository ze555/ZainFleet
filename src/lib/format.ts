const LOCALE = 'ar-LY-u-ca-gregory-nu-latn';
let currency = 'د.ل';
export const setCurrency = (c: string) => (currency = c || currency);
export const getCurrency = () => currency;

export const num = (n: number | string | null | undefined, digits = 0) =>
  n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

export const money = (n: number | string | null | undefined, opts: { cur?: boolean } = {}) =>
  n === null || n === undefined ? '—' : `${Number(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}${opts.cur === false ? '' : ` ${currency}`}`;

export const pct = (n: number | null | undefined, digits = 1) => (n === null || n === undefined || Number.isNaN(n) ? '—' : `${Number(n).toFixed(digits)}%`);

export function date(d: string | Date | null | undefined) {
  if (!d) return '—';
  const x = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00`) : new Date(d);
  return x.toLocaleDateString(LOCALE, { year: 'numeric', month: 'short', day: 'numeric' });
}
export function dateTime(d: string | Date | null | undefined) {
  if (!d) return '—';
  return new Date(d).toLocaleString(LOCALE, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
export function time(d: string | Date | null | undefined) {
  if (!d) return '—';
  return new Date(d).toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' });
}
export function weekday(d: string) {
  return new Date(`${d}T12:00:00`).toLocaleDateString(LOCALE, { weekday: 'short', day: 'numeric' });
}
export function ago(d: string | Date | null | undefined) {
  if (!d) return '—';
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 45) return 'الآن';
  const m = Math.round(s / 60);
  if (m < 60) return `قبل ${m} د`;
  const h = Math.round(m / 60);
  if (h < 24) return `قبل ${h} س`;
  const dd = Math.round(h / 24);
  if (dd < 30) return `قبل ${dd} يوم`;
  return date(d);
}
export const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const daysAgo = (n: number) => new Date(Date.now() - n * 86400000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const initials = (name?: string | null) => (name || '؟').split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('');
export const telHref = (p?: string | null) => (p ? `tel:${p}` : undefined);
export const waHref = (p?: string | null, text = '') => {
  if (!p) return undefined;
  let d = p.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = `218${d.slice(1)}`; // Libyan local number (09x… / 021…) → +218
  return `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
};
export const mapsHref = (lat?: number | null, lng?: number | null, address?: string | null) =>
  lat != null && lng != null ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}` : address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : undefined;
