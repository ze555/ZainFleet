import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { History, Home, LogOut, User, Wallet } from 'lucide-react';
import { useAuth } from '../lib/auth';
import Notifications from '../components/Notifications';
import { Brand } from '../components/Brand';
import { cx } from '../components/ui';
import { LocationSharer } from '../pages/driver/LocationSharer';

export default function DriverLayout() {
  const { logout } = useAuth();
  const nav = useNavigate();
  const tabs = [
    { to: '/driver', label: 'مهامي', icon: Home, end: true },
    { to: '/driver/cash', label: 'العهدة', icon: Wallet },
    { to: '/driver/history', label: 'السجل', icon: History },
    { to: '/driver/profile', label: 'حسابي', icon: User },
  ];
  return (
    <div className="min-h-screen bg-surface pb-24" dir="rtl">
      <header className="sticky top-0 z-30 bg-gradient-to-l from-ink-900 to-brand-900 px-4 pb-3 pt-[max(env(safe-area-inset-top),12px)] text-white shadow-lg">
        <div className="mx-auto flex max-w-xl items-center justify-between">
          <Brand dark />
          <div className="flex items-center gap-1">
            <Notifications dark />
            <button
              onClick={() => {
                logout();
                nav('/login');
              }}
              className="inline-flex size-10 items-center justify-center rounded-xl text-white/80 hover:bg-white/10"
              aria-label="خروج"
            >
              <LogOut className="size-5" />
            </button>
          </div>
        </div>
        <div className="mx-auto mt-2 max-w-xl">
          <LocationSharer />
        </div>
      </header>
      <main className="mx-auto max-w-xl px-4 py-4">
        <Outlet />
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="mx-auto grid max-w-xl grid-cols-4">
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => cx('flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium', isActive ? 'text-brand-700' : 'text-slate-500')}>
              <t.icon className="size-5" />
              {t.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
