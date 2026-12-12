import { useCallback, useEffect, useRef, useState } from 'react';
import { get, tokenStore } from './api';

/** Fetch JSON with loading/error state; re-runs when `path` changes. `null` path = skip. */
export function useApi<T = any>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!path);
  const [tick, setTick] = useState(0);
  const first = useRef(true);

  useEffect(() => {
    if (!path) return;
    const ctrl = new AbortController();
    if (first.current) setLoading(true);
    get<T>(path, ctrl.signal)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => {
        if (e?.name !== 'AbortError') setError(e.message);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) {
          setLoading(false);
          first.current = false;
        }
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload, setData };
}

type Handler = (data: any) => void;
let source: EventSource | null = null;
const listeners = new Map<string, Set<Handler>>();

function ensureSource() {
  const token = tokenStore.get();
  if (!token || source) return;
  source = new EventSource(`/api/live/stream?token=${encodeURIComponent(token)}`);
  for (const evt of ['shipment', 'location', 'notification', 'run', 'driver', 'settlement']) {
    source.addEventListener(evt, (e) => {
      const data = JSON.parse((e as MessageEvent).data);
      listeners.get(evt)?.forEach((h) => h(data));
    });
  }
  source.onerror = () => {
    source?.close();
    source = null;
    setTimeout(ensureSource, 5000);
  };
}

export function closeLive() {
  source?.close();
  source = null;
}

/** Subscribe to server-sent live events. */
export function useLive(event: string, handler: Handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    ensureSource();
    const h: Handler = (d) => ref.current(d);
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event)!.add(h);
    return () => {
      listeners.get(event)?.delete(h);
    };
  }, [event]);
}

/** Debounced value (for search boxes). */
export function useDebounced<T>(value: T, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useInterval(fn: () => void, ms: number | null) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (ms == null) return;
    const id = setInterval(() => ref.current(), ms);
    return () => clearInterval(id);
  }, [ms]);
}
