import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { num as fmt } from '../lib/format';
import { cx } from './ui';

/** Fixed categorical order (validated palette). Color follows the series, never its rank. */
export const SERIES = ['var(--color-series-1)', 'var(--color-series-3)', 'var(--color-series-2)', 'var(--color-series-7)', 'var(--color-series-4)', 'var(--color-series-6)'];

export interface Series {
  key: string;
  label: string;
  color?: string;
}

/** Measure container width so SVG text is never stretched. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    setW(Math.max(200, Math.round(ref.current.getBoundingClientRect().width)));
    const ro = new ResizeObserver((e) => setW(Math.max(200, Math.round(e[0].contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Left padding wide enough for the longest y-axis label (10px font ≈ 6px per char). */
function axisPad(labels: string[]) {
  const longest = Math.max(...labels.map((l) => String(l).length));
  return Math.min(96, Math.max(32, Math.round(longest * 6 + 14)));
}

function niceMax(v: number) {
  if (v <= 0) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  const nice = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return nice * p;
}

function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-4 text-xs text-slate-600">
      {series.map((s, i) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className="h-2 w-3.5 rounded-full" style={{ background: s.color || SERIES[i] }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

/** Line / area chart with crosshair tooltip. Data rows: { [xKey]: label, [series.key]: number } */
export function TrendChart({
  data, xKey, series, height = 220, area = true, formatX, formatY = (v) => fmt(v),
}: { data: any[]; xKey: string; series: Series[]; height?: number; area?: boolean; formatX?: (v: any) => string; formatY?: (v: number) => string }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = height;
  const max = useMemo(() => niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0)))), [data, series]);
  const pad = { t: 10, r: 8, b: 26, l: axisPad([0, max].map(formatY)) };
  const x = (i: number) => pad.l + (data.length <= 1 ? 0 : (i * (W - pad.l - pad.r)) / (data.length - 1));
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.min(7, Math.floor((W - pad.l - pad.r) / 70)))));

  const onMove = (e: React.MouseEvent) => {
    const rect = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (data.length - 1));
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  };

  return (
    <div>
      <Legend series={series} />
      <div ref={ref} className="chart-box relative" style={{ minHeight: H }} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {W > 0 && <svg width={W} height={H} className="block" role="img">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#eef2f5" strokeWidth={1} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" direction="ltr" fontSize={10} fill="#94a3b8">
                {formatY(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) =>
            i === data.length - 1 || (i % labelEvery === 0 && data.length - 1 - i >= labelEvery / 2) ? (
              <text key={i} x={x(i)} y={H - 6} textAnchor="middle" fontSize={10} fill="#94a3b8">
                {formatX ? formatX(d[xKey]) : d[xKey]}
              </text>
            ) : null,
          )}
          {series.map((s, si) => {
            const color = s.color || SERIES[si];
            const pts = data.map((d, i) => `${x(i)},${y(Number(d[s.key]) || 0)}`);
            return (
              <g key={s.key}>
                {area && <path d={`M${x(0)},${y(0)} L${pts.join(' L')} L${x(data.length - 1)},${y(0)} Z`} fill={color} opacity={0.08} />}
                <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              </g>
            );
          })}
          {hover !== null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} stroke="#94a3b8" strokeDasharray="3 3" />
              {series.map((s, si) => (
                <circle key={s.key} cx={x(hover)} cy={y(Number(data[hover][s.key]) || 0)} r={4} fill={s.color || SERIES[si]} stroke="#fff" strokeWidth={2} />
              ))}
            </g>
          )}
        </svg>}
        {hover !== null && data[hover] && (
          <div
            className="pointer-events-none absolute top-2 z-10 min-w-36 rounded-xl bg-ink-900/95 px-3 py-2 text-xs text-white shadow-lg"
            style={{ left: `${Math.min(78, Math.max(2, (x(hover) / W) * 100 - 10))}%` }}
          >
            <div className="mb-1 font-semibold">{formatX ? formatX(data[hover][xKey]) : data[hover][xKey]}</div>
            {series.map((s, si) => (
              <div key={s.key} className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full" style={{ background: s.color || SERIES[si] }} />
                  {s.label}
                </span>
                <span className="num font-semibold">{formatY(Number(data[hover][s.key]) || 0)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Vertical bars (grouped when more than one series). */
export function BarChart({
  data, xKey, series, height = 220, formatX, formatY = (v) => fmt(v),
}: { data: any[]; xKey: string; series: Series[]; height?: number; formatX?: (v: any) => string; formatY?: (v: number) => string }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = height;
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0))));
  const pad = { t: 10, r: 8, b: 26, l: axisPad([0, max / 2, max].map(formatY)) };
  const band = (W - pad.l - pad.r) / Math.max(1, data.length);
  const gap = 2;
  const bw = Math.min(28, (band * 0.7) / series.length);
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.min(10, Math.floor((W - pad.l - pad.r) / 56)))));
  return (
    <div>
      <Legend series={series} />
      <div ref={ref} className="chart-box relative" style={{ minHeight: H }}>
        {W > 0 && <svg width={W} height={H} className="block">
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={pad.l} x2={W - pad.r} y1={y(f * max)} y2={y(f * max)} stroke="#eef2f5" />
              <text x={pad.l - 8} y={y(f * max) + 4} textAnchor="end" direction="ltr" fontSize={10} fill="#94a3b8">
                {formatY(f * max)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx0 = pad.l + band * i + band / 2 - (series.length * (bw + gap)) / 2;
            return (
              <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={pad.l + band * i} y={pad.t} width={band} height={H - pad.t - pad.b} fill={hover === i ? '#f1f5f9' : 'transparent'} />
                {series.map((s, si) => {
                  const v = Number(d[s.key]) || 0;
                  const h = Math.max(v > 0 ? 2 : 0, y(0) - y(v));
                  return <rect key={s.key} x={cx0 + si * (bw + gap)} y={y(0) - h} width={bw} height={h} rx={Math.min(4, bw / 2)} fill={s.color || SERIES[si]} />;
                })}
                {(i === data.length - 1 || (i % labelEvery === 0 && data.length - 1 - i >= labelEvery / 2)) && (
                  <text x={pad.l + band * i + band / 2} y={H - 6} textAnchor="middle" fontSize={10} fill="#94a3b8">
                    {formatX ? formatX(d[xKey]) : d[xKey]}
                  </text>
                )}
              </g>
            );
          })}
        </svg>}
        {hover !== null && (
          <div className="pointer-events-none absolute top-2 z-10 rounded-xl bg-ink-900/95 px-3 py-2 text-xs text-white shadow-lg" style={{ left: `${Math.min(80, Math.max(2, ((pad.l + band * hover) / W) * 100 - 8))}%` }}>
            <div className="mb-1 font-semibold">{formatX ? formatX(data[hover][xKey]) : data[hover][xKey]}</div>
            {series.map((s, si) => (
              <div key={s.key} className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full" style={{ background: s.color || SERIES[si] }} />
                  {s.label}
                </span>
                <span className="num font-semibold">{formatY(Number(data[hover][s.key]) || 0)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Ranked horizontal bars with direct labels — the clearest form for categories. */
export function HBarList({ items, color = SERIES[0], format = (v) => fmt(v), max: maxProp, onClick }: { items: { label: ReactNode; value: number; sub?: ReactNode; key?: string | number }[]; color?: string; format?: (v: number) => string; max?: number; onClick?: (i: number) => void }) {
  const max = maxProp ?? Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <p className="py-6 text-center text-sm text-slate-400">لا توجد بيانات</p>;
  return (
    <ul className="space-y-3">
      {items.map((it, i) => (
        <li key={it.key ?? i} className={cx('group', onClick && 'cursor-pointer')} onClick={() => onClick?.(i)} title={`${format(it.value)}`}>
          <div className="mb-1 flex items-center justify-between gap-3 text-sm">
            <span className="truncate text-slate-700">{it.label}</span>
            <span className="num shrink-0 font-semibold text-slate-900">
              {format(it.value)} {it.sub && <span className="font-normal text-slate-400">{it.sub}</span>}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full transition-all group-hover:opacity-80" style={{ width: `${(it.value / max) * 100}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Part-to-whole as one segmented bar with legend + values (no donut). */
export function SegmentBar({ items }: { items: { label: string; value: number; color: string }[] }) {
  const total = items.reduce((a, i) => a + i.value, 0) || 1;
  return (
    <div>
      <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-slate-100">
        {items.filter((i) => i.value > 0).map((i) => (
          <div key={i.label} title={`${i.label}: ${i.value}`} style={{ width: `${(i.value / total) * 100}%`, background: i.color }} />
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
        {items.map((i) => (
          <div key={i.label} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="size-2 rounded-full" style={{ background: i.color }} />
              {i.label}
            </span>
            <span className="num font-semibold text-slate-800">
              {fmt(i.value)} <span className="font-normal text-slate-400">({Math.round((i.value / total) * 100)}%)</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Small ring gauge for a single rate (e.g. success %). */
export function RingGauge({ value, label, color = 'var(--color-series-3)', size = 92 }: { value: number | null; label: string; color?: string; size?: number }) {
  const r = 36;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value ?? 0));
  return (
    <div className="flex flex-col items-center gap-1">
      <svg viewBox="0 0 90 90" style={{ width: size, height: size }}>
        <circle cx="45" cy="45" r={r} fill="none" stroke="#eef2f5" strokeWidth="8" />
        <circle cx="45" cy="45" r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(v / 100) * c} ${c}`} transform="rotate(-90 45 45)" />
        <text x="45" y="50" textAnchor="middle" fontSize="17" fontWeight="700" fill="#0f172a">
          {value === null ? '—' : `${Math.round(v)}%`}
        </text>
      </svg>
      <span className="text-xs text-slate-500">{label}</span>
    </div>
  );
}

export function Sparkline({ values, color = SERIES[0], height = 36 }: { values: number[]; color?: string; height?: number }) {
  const W = 120;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * W},${height - 3 - (v / max) * (height - 6)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="w-24" style={{ height }} preserveAspectRatio="none">
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
