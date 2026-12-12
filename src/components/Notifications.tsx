import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { useApi, useLive } from '../lib/hooks';
import { post } from '../lib/api';
import { ago } from '../lib/format';
import { cx, useToast } from './ui';

const LEVEL: Record<string, string> = { info: 'bg-sky-500', success: 'bg-emerald-500', warning: 'bg-amber-500', danger: 'bg-rose-500' };

export default function Notifications({ dark }: { dark?: boolean }) {
  const { data, reload } = useApi<{ rows: any[]; unread: number }>('/notifications');
  const [open, setOpen] = useState(false);
  const { toast } = useToast();
  const box = useRef<HTMLDivElement>(null);
  useLive('notification', (n) => {
    reload();
    toast(n.title, n.level === 'danger' ? 'error' : 'info');
  });
  useEffect(() => {
    const onDoc = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  const markAll = async () => {
    await post('/notifications/read', {});
    reload();
  };
  return (
    <div className="relative" ref={box}>
      <button
        onClick={() => setOpen((o) => !o)}
        className={cx('relative inline-flex size-10 items-center justify-center rounded-xl transition', dark ? 'text-white/80 hover:bg-white/10' : 'text-slate-500 hover:bg-slate-100')}
        aria-label="الإشعارات"
      >
        <Bell className="size-5" />
        {!!data?.unread && <span className="num absolute -top-0.5 -left-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white ring-2 ring-white">{data.unread > 9 ? '9+' : data.unread}</span>}
      </button>
      {open && (
        <div className="fade-up absolute left-0 top-12 z-50 w-[22rem] max-w-[90vw] overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <span className="text-sm font-semibold text-slate-800">الإشعارات</span>
            <button onClick={markAll} className="inline-flex items-center gap-1 text-xs text-brand-700 hover:underline">
              <CheckCheck className="size-3.5" /> تعليم الكل كمقروء
            </button>
          </div>
          <ul className="max-h-[60vh] overflow-y-auto">
            {data?.rows.length ? (
              data.rows.map((n) => (
                <li key={n.id}>
                  <Link
                    to={n.link || '#'}
                    onClick={() => {
                      setOpen(false);
                      if (!n.read_at) post('/notifications/read', { id: n.id }).then(reload);
                    }}
                    className={cx('flex gap-3 border-b border-slate-50 px-4 py-3 hover:bg-slate-50', !n.read_at && 'bg-brand-50/40')}
                  >
                    <span className={cx('mt-1.5 size-2 shrink-0 rounded-full', LEVEL[n.level] || LEVEL.info)} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-slate-800">{n.title}</span>
                      {n.body && <span className="block truncate text-xs text-slate-500">{n.body}</span>}
                      <span className="mt-0.5 block text-[11px] text-slate-400">{ago(n.created_at)}</span>
                    </span>
                  </Link>
                </li>
              ))
            ) : (
              <li className="px-4 py-10 text-center text-sm text-slate-400">لا توجد إشعارات</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
