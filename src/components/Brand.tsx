import { useCompany } from '../lib/company';
import { cx } from './ui';

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="16" fill="#148478" />
      <path d="M14 24l18-9 18 9v18l-18 9-18-9z" fill="none" stroke="#fff" strokeWidth="4" strokeLinejoin="round" />
      <path d="M14 24l18 9 18-9M32 33v18" fill="none" stroke="#6fdac8" strokeWidth="4" strokeLinejoin="round" />
    </svg>
  );
}

export function Brand({ dark, compact }: { dark?: boolean; compact?: boolean }) {
  const { info } = useCompany();
  return (
    <div className="flex items-center gap-2.5">
      <Logo className="size-9 shrink-0" />
      {!compact && (
        <div className="leading-tight">
          <div className={cx('text-[15px] font-bold', dark ? 'text-white' : 'text-slate-900')}>{info?.company.name || 'زين فليت إكسبرس'}</div>
          <div className={cx('text-[11px] tracking-wide', dark ? 'text-brand-200/80' : 'text-slate-500')}>{info?.company.name_en || 'ZainFleet Express'}</div>
        </div>
      )}
    </div>
  );
}
