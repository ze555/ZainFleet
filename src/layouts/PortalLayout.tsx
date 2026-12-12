import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Boxes, CalendarClock, Code2, FileUp, Headset, LayoutDashboard, LogOut, Menu, PackagePlus, Wallet, X } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Brand } from '../components/Brand';
import Notifications from '../components/Notifications';
import { Avatar, cx } from '../components/ui';

const NAV = [
  { to: '/portal', label: 'الرئيسية', icon: LayoutDashboard, end: true },
  { to: '/portal/shipments/new', label: 'إنشاء شحنة', icon: PackagePlus },
  { to: '/portal/shipments', label: 'شحناتي', icon: Boxes, end: true },
  { to: '/portal/shipments/import', label: 'رفع شحنات (Excel/CSV)', icon: FileUp },
  { to: '/portal/pickups', label: 'طلبات الاستلام', icon: CalendarClock },
  { to: '/portal/finance', label: 'المستحقات والتسويات', icon: Wallet },
  { to: '/portal/tickets', label: 'الدعم الفني', icon: Headset },
  { to: '/portal/api', label: 'الربط البرمجي API', icon: Code2 },
];

export default function PortalLayout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [loc.pathname]);
  return (
    <div className="min-h-screen bg-surface" dir="rtl">
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4">
          <button className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setOpen((o) => !o)} aria-label="القائمة">
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          <Brand />
          <span className="hidden rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700 ring-1 ring-brand-200 sm:inline">بوابة العملاء</span>
          <div className="mr-auto flex items-center gap-2">
            <Notifications />
            <div className="hidden items-center gap-2 sm:flex">
              <Avatar name={user?.merchant_name || user?.name} />
              <div className="leading-tight">
                <p className="text-sm font-semibold text-slate-800">{user?.merchant_name}</p>
                <p className="text-xs text-slate-500">{user?.name}</p>
              </div>
            </div>
            <button
              onClick={() => {
                logout();
                nav('/login');
              }}
              className="inline-flex size-10 items-center justify-center rounded-xl text-slate-500 hover:bg-rose-50 hover:text-rose-600"
              aria-label="خروج"
            >
              <LogOut className="size-5" />
            </button>
          </div>
        </div>
      </header>
      <div className="mx-auto flex max-w-7xl gap-6 px-4 py-6">
        <aside className={cx('w-60 shrink-0', open ? 'fixed inset-x-0 top-16 z-20 block w-auto bg-white p-4 shadow-xl' : 'hidden lg:block')}>
          <nav className="sticky top-24 space-y-1">
            {NAV.map((i) => (
              <NavLink
                key={i.to}
                to={i.to}
                end={i.end}
                className={({ isActive }) => cx('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition', isActive ? 'bg-white font-semibold text-brand-700 shadow-sm ring-1 ring-slate-200' : 'text-slate-600 hover:bg-white/70')}
              >
                <i.icon className="size-[18px]" />
                {i.label}
              </NavLink>
            ))}
          </nav>
        </aside>
        <main className="min-w-0 flex-1">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
