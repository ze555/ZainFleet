import { useEffect, useState, type FormEvent } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3, Boxes, Building2, ClipboardList, FileClock, Gauge, Headset, LayoutDashboard, LogOut, Map, Menu, MessageSquareText, PackagePlus,
  PackageSearch, Route, ScanLine, Settings, Store, Truck, UserCog, Users, Wallet, X, Search, MapPinned, CalendarClock, Car,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Brand } from '../components/Brand';
import Notifications from '../components/Notifications';
import { Avatar, cx, useToast } from '../components/ui';
import { ROLES, type Permission } from '../../shared/domain';
import { get } from '../lib/api';

interface NavItem { to: string; label: string; icon: any; perm: Permission; end?: boolean }
const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'العمليات',
    items: [
      { to: '/app', label: 'لوحة التحكم', icon: LayoutDashboard, perm: 'dashboard.view', end: true },
      { to: '/app/shipments', label: 'الشحنات', icon: Boxes, perm: 'shipments.view' },
      { to: '/app/shipments/new', label: 'شحنة جديدة', icon: PackagePlus, perm: 'shipments.create' },
      { to: '/app/dispatch', label: 'التوزيع والجولات', icon: Route, perm: 'dispatch.manage' },
      { to: '/app/scan', label: 'المستودع والمسح', icon: ScanLine, perm: 'scan.use' },
      { to: '/app/live', label: 'الخريطة الحية', icon: Map, perm: 'livemap.view' },
      { to: '/app/pickups', label: 'طلبات الاستلام', icon: CalendarClock, perm: 'pickups.manage' },
    ],
  },
  {
    group: 'الأسطول والشبكة',
    items: [
      { to: '/app/drivers', label: 'المندوبون', icon: Truck, perm: 'fleet.view' },
      { to: '/app/vehicles', label: 'المركبات', icon: Car, perm: 'fleet.view' },
      { to: '/app/branches', label: 'الفروع والمستودعات', icon: Building2, perm: 'network.manage' },
      { to: '/app/zones', label: 'المناطق والتسعير', icon: MapPinned, perm: 'network.manage' },
    ],
  },
  {
    group: 'العملاء والمالية',
    items: [
      { to: '/app/merchants', label: 'العملاء والمتاجر', icon: Store, perm: 'merchants.view' },
      { to: '/app/finance', label: 'التحصيل والتسويات', icon: Wallet, perm: 'finance.view' },
      { to: '/app/tickets', label: 'الدعم والشكاوى', icon: Headset, perm: 'tickets.view' },
      { to: '/app/reports', label: 'التقارير والتحليلات', icon: BarChart3, perm: 'reports.view' },
    ],
  },
  {
    group: 'الإدارة',
    items: [
      { to: '/app/users', label: 'المستخدمون والصلاحيات', icon: Users, perm: 'users.manage' },
      { to: '/app/messages', label: 'سجل الرسائل', icon: MessageSquareText, perm: 'messages.view' },
      { to: '/app/audit', label: 'سجل التدقيق', icon: FileClock, perm: 'audit.view' },
      { to: '/app/settings', label: 'إعدادات النظام', icon: Settings, perm: 'settings.manage' },
    ],
  },
];

export default function StaffLayout() {
  const { user, logout, can } = useAuth();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const loc = useLocation();
  const nav = useNavigate();
  const { toast } = useToast();
  useEffect(() => setOpen(false), [loc.pathname]);

  const search = async (e: FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    if (!term) return;
    try {
      const s = await get(`/shipments/lookup/${encodeURIComponent(term)}`);
      nav(`/app/shipments/${s.id}`);
      setQ('');
    } catch {
      nav(`/app/shipments?q=${encodeURIComponent(term)}`);
    }
  };

  const sidebar = (
    <aside className="flex h-full w-72 flex-col bg-gradient-to-b from-ink-900 to-[#0b3a3a] text-white">
      <div className="flex h-16 items-center justify-between px-5">
        <Brand dark />
        <button className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)} aria-label="إغلاق">
          <X className="size-5" />
        </button>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-6 pt-2">
        {NAV.map((g) => {
          const items = g.items.filter((i) => can(i.perm));
          if (!items.length) return null;
          return (
            <div key={g.group}>
              <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wide text-white/40">{g.group}</p>
              <ul className="space-y-0.5">
                {items.map((i) => (
                  <li key={i.to}>
                    <NavLink
                      to={i.to}
                      end={i.end ?? i.to === '/app/shipments'}
                      className={({ isActive }) =>
                        cx('flex items-center gap-3 rounded-xl px-3 py-2 text-[14px] transition', isActive ? 'bg-white/12 font-semibold text-white shadow-inner ring-1 ring-white/10' : 'text-white/70 hover:bg-white/6 hover:text-white')
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <i.icon className={cx('size-[18px]', isActive ? 'text-brand-300' : 'text-white/50')} />
                          {i.label}
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="m-3 rounded-2xl bg-white/6 p-3 ring-1 ring-white/10">
        <div className="flex items-center gap-3">
          <Avatar name={user?.name} className="bg-brand-400/25 text-brand-100" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{user?.name}</p>
            <p className="truncate text-xs text-white/50">
              {user && ROLES[user.role].label}
              {user?.branch_name && ` • ${user.branch_name}`}
            </p>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <NavLink to="/app/profile" className="flex items-center justify-center gap-1.5 rounded-lg bg-white/8 py-1.5 text-xs text-white/80 hover:bg-white/12">
            <UserCog className="size-3.5" /> حسابي
          </NavLink>
          <button
            onClick={() => {
              logout();
              toast('تم تسجيل الخروج', 'info');
              nav('/login');
            }}
            className="flex items-center justify-center gap-1.5 rounded-lg bg-white/8 py-1.5 text-xs text-white/80 hover:bg-rose-500/30"
          >
            <LogOut className="size-3.5" /> خروج
          </button>
        </div>
      </div>
    </aside>
  );

  return (
    <div className="min-h-screen bg-surface" dir="rtl">
      <div className="fixed inset-y-0 right-0 z-40 hidden lg:block">{sidebar}</div>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink-900/50" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 right-0 fade-up">{sidebar}</div>
        </div>
      )}
      <div className="lg:pr-72">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-slate-200/70 bg-white/85 px-4 backdrop-blur lg:px-8">
          <button className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(true)} aria-label="القائمة">
            <Menu className="size-5" />
          </button>
          <form onSubmit={search} className="relative max-w-md flex-1">
            <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="ابحث برقم التتبع، الجوال، اسم المستلم…"
              className="h-10 w-full rounded-xl border-0 bg-slate-100 pr-10 pl-3 text-sm text-slate-800 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
            />
          </form>
          <div className="mr-auto flex items-center gap-1">
            <NavLink to="/track" target="_blank" className="hidden items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 md:inline-flex">
              <PackageSearch className="size-4" /> صفحة التتبع
            </NavLink>
            {can('shipments.view') && (
              <NavLink to="/app/runs" className="hidden items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 md:inline-flex">
                <ClipboardList className="size-4" /> الجولات
              </NavLink>
            )}
            <Notifications />
            <span className="hidden items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200 sm:inline-flex">
              <span className="relative flex size-2">
                <span className="pulse-ring absolute inline-flex size-full rounded-full bg-emerald-400" />
                <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
              </span>
              <Gauge className="size-3" /> مباشر
            </span>
          </div>
        </header>
        <main className="mx-auto max-w-[1500px] px-4 py-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
