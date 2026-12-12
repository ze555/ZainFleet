import { createContext, forwardRef, useCallback, useContext, useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Ban, CalendarClock, CheckCircle2, Circle, CircleAlert, CircleCheckBig, FilePlus2, Inbox, Info, Loader2, Navigation, PackageCheck, PackageX, PauseCircle, Truck, Undo2, Warehouse, X, XCircle } from 'lucide-react';
import { STATUS_META, type ShipmentStatus } from '../../shared/domain';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ------------------------------------------------------------------ Button
type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'outline' | 'dark';
const BTN: Record<BtnVariant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 shadow-sm shadow-brand-900/10',
  secondary: 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 hover:ring-slate-300',
  outline: 'bg-transparent text-brand-700 ring-1 ring-brand-200 hover:bg-brand-50',
  ghost: 'bg-transparent text-slate-600 hover:bg-slate-100',
  danger: 'bg-rose-600 text-white hover:bg-rose-700',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700',
  dark: 'bg-ink-900 text-white hover:bg-ink-800',
};
interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: BtnVariant;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: ReactNode;
  to?: string;
}
export const Button = forwardRef<HTMLButtonElement, BtnProps>(({ variant = 'primary', size = 'md', loading, icon, className, children, to, disabled, ...rest }, ref) => {
  const cls = cx(
    'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap select-none',
    size === 'sm' ? 'h-8 px-3 text-xs' : size === 'lg' ? 'h-12 px-6 text-base' : 'h-10 px-4 text-sm',
    BTN[variant],
    className,
  );
  const content = (
    <>
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </>
  );
  if (to)
    return (
      <Link to={to} className={cls}>
        {content}
      </Link>
    );
  return (
    <button ref={ref} className={cls} disabled={disabled || loading} {...rest}>
      {content}
    </button>
  );
});

export const IconButton = ({ className, children, title, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button title={title} aria-label={title} className={cx('inline-flex size-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors', className)} {...rest}>
    {children}
  </button>
);

// ------------------------------------------------------------------ Card
export function Card({ className, children, title, actions, subtitle, padded = true }: { className?: string; children?: ReactNode; title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; padded?: boolean }) {
  return (
    <section className={cx('rounded-2xl bg-white ring-1 ring-slate-200/70 shadow-[0_1px_2px_rgba(15,37,48,0.04)]', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <div className="min-w-0">
            {title && <h3 className="truncate text-[15px] font-semibold text-slate-800">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={padded ? 'p-5' : ''}>{children}</div>
    </section>
  );
}

// ------------------------------------------------------------------ Badges
const TONES: Record<string, string> = {
  slate: 'bg-slate-100 text-slate-700 ring-slate-200',
  sky: 'bg-sky-50 text-sky-700 ring-sky-200',
  indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  teal: 'bg-teal-50 text-teal-700 ring-teal-200',
  emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  rose: 'bg-rose-50 text-rose-700 ring-rose-200',
  orange: 'bg-orange-50 text-orange-700 ring-orange-200',
  zinc: 'bg-zinc-100 text-zinc-600 ring-zinc-200',
  brand: 'bg-brand-50 text-brand-700 ring-brand-200',
};
export const TONE_DOT: Record<string, string> = {
  slate: 'bg-slate-400', sky: 'bg-sky-500', indigo: 'bg-indigo-500', violet: 'bg-violet-500', amber: 'bg-amber-500', teal: 'bg-teal-500',
  emerald: 'bg-emerald-500', rose: 'bg-rose-500', orange: 'bg-orange-500', zinc: 'bg-zinc-400', brand: 'bg-brand-500',
};

export function Badge({ tone = 'slate', children, className, dot }: { tone?: string; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', TONES[tone] || TONES.slate, className)}>
      {dot && <span className={cx('size-1.5 rounded-full', TONE_DOT[tone])} />}
      {children}
    </span>
  );
}

const STATUS_ICONS: Record<string, typeof Circle> = { FilePlus2, CalendarClock, PackageCheck, Warehouse, Truck, Navigation, CircleCheckBig, CircleAlert, PauseCircle, Undo2, PackageX, Ban };

export function DynIcon({ name, className }: { name: string; className?: string }) {
  const C = STATUS_ICONS[name] || Circle;
  return <C className={className} />;
}

export function StatusBadge({ status, publicLabel, size = 'md' }: { status: string; publicLabel?: boolean; size?: 'sm' | 'md' }) {
  const m = STATUS_META[status as ShipmentStatus];
  if (!m) return <Badge>{status}</Badge>;
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-medium ring-1 ring-inset', TONES[m.tone], size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs')}>
      <DynIcon name={m.icon} className="size-3.5" />
      {publicLabel ? m.publicLabel : m.label}
    </span>
  );
}

// ------------------------------------------------------------------ Form controls
const field = 'rounded-xl border-0 bg-white px-3.5 text-sm text-slate-800 ring-1 ring-slate-200 placeholder:text-slate-400 focus:ring-2 focus:ring-brand-500 focus:outline-none transition disabled:bg-slate-50 disabled:text-slate-500';

/** Full width unless the caller sets an explicit base width (w-40 …); responsive widths (sm:w-40) keep full width on phones. */
const fieldW = (className?: string) => (/(^|\s)w-/.test(className || '') ? '' : 'w-full');

export function Field({ label, hint, error, children, className, required }: { label?: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string; required?: boolean }) {
  return (
    <label className={cx('block', className)}>
      {label && (
        <span className="mb-1.5 block text-[13px] font-medium text-slate-700">
          {label} {required && <span className="text-rose-500">*</span>}
        </span>
      )}
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-rose-600">{error}</span>}
    </label>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { icon?: ReactNode }>(({ className, icon, ...rest }, ref) =>
  icon ? (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-slate-400">{icon}</span>
      <input ref={ref} className={cx(field, 'h-10 w-full pr-10', className)} {...rest} />
    </div>
  ) : (
    <input ref={ref} className={cx(field, fieldW(className), 'h-10', className)} {...rest} />
  ),
);

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...rest }, ref) => (
  <select ref={ref} className={cx(field, fieldW(className), 'h-10 pl-8 appearance-none bg-[url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%2394a3b8%27 stroke-width=%272%27%3E%3Cpath d=%27m6 9 6 6 6-6%27/%3E%3C/svg%3E")] bg-[length:16px] bg-[left_0.6rem_center] bg-no-repeat', className)} {...rest}>
    {children}
  </select>
));

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...rest }, ref) => (
  <textarea ref={ref} className={cx(field, fieldW(className), 'min-h-[84px] py-2.5', className)} {...rest} />
));

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx('relative mt-0.5 inline-flex h-6 w-11 shrink-0 rounded-full transition-colors', checked ? 'bg-brand-600' : 'bg-slate-300')}
      >
        <span className={cx('absolute top-0.5 size-5 rounded-full bg-white shadow transition-all', checked ? 'right-[22px]' : 'right-0.5')} />
      </button>
      {(label || hint) && (
        <span>
          <span className="block text-sm font-medium text-slate-700">{label}</span>
          {hint && <span className="block text-xs text-slate-500">{hint}</span>}
        </span>
      )}
    </label>
  );
}

// ------------------------------------------------------------------ Layout bits
export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: string }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back && (
          <Link to={back} className="mb-1 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-brand-700">
            <ArrowRight className="size-3.5" /> رجوع
          </Link>
        )}
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, icon, tone = 'brand', sub, to, trend }: { label: string; value: ReactNode; icon?: ReactNode; tone?: string; sub?: ReactNode; to?: string; trend?: ReactNode }) {
  const toneBg: Record<string, string> = {
    brand: 'bg-brand-50 text-brand-700', sky: 'bg-sky-50 text-sky-700', amber: 'bg-amber-50 text-amber-700', rose: 'bg-rose-50 text-rose-700',
    emerald: 'bg-emerald-50 text-emerald-700', violet: 'bg-violet-50 text-violet-700', slate: 'bg-slate-100 text-slate-700', teal: 'bg-teal-50 text-teal-700', orange: 'bg-orange-50 text-orange-700',
  };
  const body = (
    <div className="flex h-full flex-col items-start gap-2.5 rounded-2xl bg-white p-3.5 ring-1 ring-slate-200/70 transition hover:ring-slate-300 sm:flex-row sm:gap-3.5 sm:p-4">
      {icon && <div className={cx('flex size-9 shrink-0 items-center justify-center rounded-xl sm:size-11', toneBg[tone])}>{icon}</div>}
      <div className="w-full min-w-0 flex-1">
        <p className="line-clamp-2 text-xs font-medium leading-snug text-slate-500">{label}</p>
        <p className="num mt-1 whitespace-nowrap text-lg font-bold leading-tight text-slate-900 min-[400px]:text-xl sm:text-2xl">{value}</p>
        {sub && <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-slate-500">{sub}</p>}
      </div>
      {trend}
    </div>
  );
  return to ? <Link to={to} className="block">{body}</Link> : body;
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('size-5 animate-spin text-brand-600', className)} />;
}

export function Loading({ label = 'جارٍ التحميل…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-sm text-slate-500">
      <Spinner /> {label}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl bg-rose-50 p-4 text-sm text-rose-700 ring-1 ring-rose-200">
      <span className="flex items-center gap-2">
        <AlertTriangle className="size-4" /> {error}
      </span>
      {onRetry && (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          إعادة المحاولة
        </Button>
      )}
    </div>
  );
}

export function Empty({ title = 'لا توجد بيانات', hint, icon, action }: { title?: string; hint?: ReactNode; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 flex size-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">{icon || <Inbox className="size-7" />}</div>
      <p className="font-medium text-slate-700">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-sm text-slate-500">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items, className }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode; count?: number }[]; className?: string }) {
  return (
    <div className={cx('flex gap-1 overflow-x-auto rounded-xl bg-slate-100/80 p-1', className)}>
      {items.map((it) => (
        <button
          key={it.value}
          onClick={() => onChange(it.value)}
          className={cx(
            'flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition',
            value === it.value ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600 hover:text-slate-900',
          )}
        >
          {it.label}
          {it.count !== undefined && <span className={cx('num rounded-full px-1.5 text-[11px]', value === it.value ? 'bg-brand-100 text-brand-700' : 'bg-slate-200 text-slate-600')}>{it.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Avatar({ name, className, tone = 'brand' }: { name?: string | null; className?: string; tone?: 'brand' | 'slate' | 'amber' }) {
  const t = { brand: 'bg-brand-100 text-brand-800', slate: 'bg-slate-200 text-slate-700', amber: 'bg-amber-100 text-amber-800' }[tone];
  const initials = (name || '؟').split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('');
  return <span className={cx('inline-flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold', t, className)}>{initials}</span>;
}

export function KV({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cx('flex items-start justify-between gap-4 py-2 text-sm', className)}>
      <span className="shrink-0 text-slate-500">{label}</span>
      <span className="min-w-0 text-left font-medium text-slate-800">{children}</span>
    </div>
  );
}

// ------------------------------------------------------------------ Table
export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('overflow-x-auto', className)}>
      <table className="w-full min-w-max text-sm">{children}</table>
    </div>
  );
}
export const Th = ({ children, className }: { children?: ReactNode; className?: string }) => (
  <th className={cx('border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 text-right text-xs font-semibold text-slate-500', className)}>{children}</th>
);
export const Td = ({ children, className, colSpan }: { children?: ReactNode; className?: string; colSpan?: number }) => (
  <td colSpan={colSpan} className={cx('border-b border-slate-100 px-4 py-3 text-slate-700', className)}>
    {children}
  </td>
);

export function Pagination({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-slate-500">
      <span className="num">
        {total ? `${(page - 1) * size + 1}–${Math.min(page * size, total)} من ${total}` : '0'}
      </span>
      <div className="flex items-center gap-1">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          السابق
        </Button>
        <span className="num px-2">
          {page} / {pages}
        </span>
        <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          التالي
        </Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Modal & Drawer
export function Modal({ open, onClose, title, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);
  if (!open) return null;
  const w = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' }[size];
  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-end justify-center p-0 sm:items-center sm:p-4" dir="rtl">
      <div className="absolute inset-0 bg-ink-900/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className={cx('fade-up relative flex max-h-[92vh] w-full flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl', w)}>
        <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <IconButton title="إغلاق" onClick={onClose}>
            <X className="size-5" />
          </IconButton>
        </header>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ Toasts & confirm
type Toast = { id: number; type: 'success' | 'error' | 'info'; text: string };
const ToastCtx = createContext<{ toast: (text: string, type?: Toast['type']) => void; confirm: (o: ConfirmOpts) => Promise<boolean> }>(null as any);
interface ConfirmOpts { title: string; body?: ReactNode; confirmText?: string; danger?: boolean }

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirmState, setConfirm] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const toast = useCallback((text: string, type: Toast['type'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, type, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setConfirm({ ...o, resolve })), []);
  const close = (v: boolean) => {
    confirmState?.resolve(v);
    setConfirm(null);
  };
  return (
    <ToastCtx.Provider value={{ toast, confirm }}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed inset-x-0 top-4 z-[2000] flex flex-col items-center gap-2 px-4" dir="rtl">
          {toasts.map((t) => (
            <div key={t.id} className="fade-up pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl bg-ink-900 px-4 py-3 text-sm text-white shadow-xl">
              {t.type === 'success' ? <CheckCircle2 className="size-5 shrink-0 text-emerald-400" /> : t.type === 'error' ? <XCircle className="size-5 shrink-0 text-rose-400" /> : <Info className="size-5 shrink-0 text-sky-300" />}
              <span>{t.text}</span>
            </div>
          ))}
        </div>,
        document.body,
      )}
      <Modal
        open={!!confirmState}
        onClose={() => close(false)}
        title={confirmState?.title}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => close(false)}>
              تراجع
            </Button>
            <Button variant={confirmState?.danger ? 'danger' : 'primary'} onClick={() => close(true)}>
              {confirmState?.confirmText || 'تأكيد'}
            </Button>
          </>
        }
      >
        <div className="text-sm text-slate-600">{confirmState?.body}</div>
      </Modal>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Wrap an async action with toast feedback. */
export function useAction() {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
      setBusy(true);
      try {
        const r = await fn();
        if (success) toast(success);
        return r;
      } catch (e: any) {
        toast(e.message || 'حدث خطأ', 'error');
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return { run, busy };
}

export function Progress({ value, tone = 'brand', className }: { value: number; tone?: 'brand' | 'emerald' | 'amber' | 'rose'; className?: string }) {
  const c = { brand: 'bg-brand-500', emerald: 'bg-emerald-500', amber: 'bg-amber-500', rose: 'bg-rose-500' }[tone];
  return (
    <div className={cx('h-1.5 w-full overflow-hidden rounded-full bg-slate-100', className)}>
      <div className={cx('h-full rounded-full transition-all', c)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Section({ title, children, actions }: { title: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold text-slate-700">{title}</h4>
        {actions}
      </div>
      {children}
    </div>
  );
}
