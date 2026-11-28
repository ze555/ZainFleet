// Opens the HSE Safety Centre on top of the dashboard. Mounted from main.tsx so that it does not
// depend on App.tsx internals: a floating button for signed-in users, and the #safety URL.
import { useCallback, useEffect, useState } from 'react';
import type { DeviceInfo } from '../types/fleet.ts';
import { SafetyCenter } from './SafetyCenter.tsx';
import type { Role } from './SafetyCommon.tsx';

const ROLES: Role[] = ['admin', 'company_admin', 'employee', 'user'];

export function SafetyLauncher() {
  const [role, setRole] = useState<Role | null>(null);
  const [open, setOpen] = useState(() => window.location.hash === '#safety');
  const [devices, setDevices] = useState<DeviceInfo[]>([]);

  const show = useCallback(() => {
    window.history.replaceState(null, '', '#safety');
    setOpen(true);
  }, []);
  const close = useCallback(() => {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    setOpen(false);
  }, []);

  // Follow the dashboard's session: the button appears after login and disappears after logout.
  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const res = await fetch('/api/auth/session', { cache: 'no-store' });
        const s = await res.json();
        if (active) setRole(s?.authenticated && ROLES.includes(s.role) ? (s.role as Role) : null);
      } catch {
        if (active) setRole(null);
      }
    };
    void check();
    const timer = setInterval(check, 10000);
    const onFocus = () => void check();
    window.addEventListener('focus', onFocus);
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, []);

  useEffect(() => {
    const onHash = () => setOpen(window.location.hash === '#safety');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!open || !role) return;
    let active = true;
    fetch('/api/devices', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : []))
      .then(d => { if (active) setDevices(Array.isArray(d) ? d : []); })
      .catch(() => { if (active) setDevices([]); });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => { active = false; window.removeEventListener('keydown', onKey); };
  }, [open, role, close]);

  if (!role) return null;
  if (!open) {
    return (
      <button
        type="button"
        onClick={show}
        dir="rtl"
        className="fixed bottom-24 left-4 z-[10000] rounded-full border border-cyan-300 bg-cyan-700 px-4 py-3 text-sm font-bold text-white shadow-xl sm:bottom-6"
        aria-label="فتح مركز السلامة HSE"
      >
        ⛑ مركز السلامة HSE
      </button>
    );
  }
  return (
    <div className="fixed inset-0 z-[10000] overflow-auto bg-slate-950 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="مركز السلامة HSE">
      <div className="mx-auto max-w-7xl">
        <div className="mb-3 flex justify-end">
          <button type="button" onClick={close} className="rounded-xl border border-slate-600 bg-slate-900 px-4 py-2 text-white">
            ✕ إغلاق والعودة إلى لوحة التحكم
          </button>
        </div>
        <SafetyCenter role={role} devices={devices} />
      </div>
    </div>
  );
}
