import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { Loading } from './components/ui';
import { ROLES, STAFF_ROLES, type Role } from '../shared/domain';
import StaffLayout from './layouts/StaffLayout';
import DriverLayout from './layouts/DriverLayout';
import PortalLayout from './layouts/PortalLayout';

const Landing = lazy(() => import('./pages/public/Landing'));
const Track = lazy(() => import('./pages/public/Track'));
const Login = lazy(() => import('./pages/public/Login'));
const PrintLabels = lazy(() => import('./pages/public/PrintLabels'));
const PrintSettlement = lazy(() => import('./pages/public/PrintSettlement'));
const PrintRun = lazy(() => import('./pages/public/PrintRun'));

const Dashboard = lazy(() => import('./pages/staff/Dashboard'));
const Shipments = lazy(() => import('./pages/staff/Shipments'));
const ShipmentNew = lazy(() => import('./pages/staff/ShipmentNew'));
const ShipmentDetail = lazy(() => import('./pages/staff/ShipmentDetail'));
const Dispatch = lazy(() => import('./pages/staff/Dispatch'));
const Runs = lazy(() => import('./pages/staff/Runs'));
const RunDetail = lazy(() => import('./pages/staff/RunDetail'));
const Scan = lazy(() => import('./pages/staff/Scan'));
const LiveMap = lazy(() => import('./pages/staff/LiveMap'));
const Pickups = lazy(() => import('./pages/staff/Pickups'));
const Drivers = lazy(() => import('./pages/staff/Drivers'));
const DriverDetail = lazy(() => import('./pages/staff/DriverDetail'));
const Vehicles = lazy(() => import('./pages/staff/Vehicles'));
const Branches = lazy(() => import('./pages/staff/Branches'));
const Zones = lazy(() => import('./pages/staff/Zones'));
const Merchants = lazy(() => import('./pages/staff/Merchants'));
const MerchantDetail = lazy(() => import('./pages/staff/MerchantDetail'));
const Finance = lazy(() => import('./pages/staff/Finance'));
const Tickets = lazy(() => import('./pages/staff/Tickets'));
const TicketDetail = lazy(() => import('./pages/staff/TicketDetail'));
const Reports = lazy(() => import('./pages/staff/Reports'));
const Users = lazy(() => import('./pages/staff/Users'));
const Settings = lazy(() => import('./pages/staff/Settings'));
const Audit = lazy(() => import('./pages/staff/Audit'));
const Messages = lazy(() => import('./pages/staff/Messages'));
const Profile = lazy(() => import('./pages/staff/Profile'));

const DriverHome = lazy(() => import('./pages/driver/DriverHome'));
const DriverTask = lazy(() => import('./pages/driver/DriverTask'));
const DriverCash = lazy(() => import('./pages/driver/DriverCash'));
const DriverHistory = lazy(() => import('./pages/driver/DriverHistory'));
const DriverProfile = lazy(() => import('./pages/driver/DriverProfile'));

const PortalDashboard = lazy(() => import('./pages/portal/PortalDashboard'));
const PortalShipments = lazy(() => import('./pages/portal/PortalShipments'));
const PortalShipmentNew = lazy(() => import('./pages/portal/PortalShipmentNew'));
const PortalShipmentDetail = lazy(() => import('./pages/portal/PortalShipmentDetail'));
const PortalImport = lazy(() => import('./pages/portal/PortalImport'));
const PortalPickups = lazy(() => import('./pages/portal/PortalPickups'));
const PortalFinance = lazy(() => import('./pages/portal/PortalFinance'));
const PortalTickets = lazy(() => import('./pages/portal/PortalTickets'));
const PortalTicketDetail = lazy(() => import('./pages/portal/PortalTicketDetail'));
const PortalApi = lazy(() => import('./pages/portal/PortalApi'));

function Guard({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <Loading />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (!roles.includes(user.role)) return <Navigate to={ROLES[user.role].home} replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/track" element={<Track />} />
        <Route path="/track/:no" element={<Track />} />
        <Route path="/login" element={<Login />} />
        <Route path="/print/labels" element={<Guard roles={[...STAFF_ROLES, 'merchant']}><PrintLabels /></Guard>} />
        <Route path="/print/settlement/:id" element={<Guard roles={['admin', 'manager', 'accountant', 'merchant']}><PrintSettlement /></Guard>} />
        <Route path="/print/run/:id" element={<Guard roles={[...STAFF_ROLES, 'driver']}><PrintRun /></Guard>} />

        <Route path="/app" element={<Guard roles={STAFF_ROLES}><StaffLayout /></Guard>}>
          <Route index element={<Dashboard />} />
          <Route path="shipments" element={<Shipments />} />
          <Route path="shipments/new" element={<ShipmentNew />} />
          <Route path="shipments/:id" element={<ShipmentDetail />} />
          <Route path="dispatch" element={<Dispatch />} />
          <Route path="runs" element={<Runs />} />
          <Route path="runs/:id" element={<RunDetail />} />
          <Route path="scan" element={<Scan />} />
          <Route path="live" element={<LiveMap />} />
          <Route path="pickups" element={<Pickups />} />
          <Route path="drivers" element={<Drivers />} />
          <Route path="drivers/:id" element={<DriverDetail />} />
          <Route path="vehicles" element={<Vehicles />} />
          <Route path="branches" element={<Branches />} />
          <Route path="zones" element={<Zones />} />
          <Route path="merchants" element={<Merchants />} />
          <Route path="merchants/:id" element={<MerchantDetail />} />
          <Route path="finance" element={<Finance />} />
          <Route path="tickets" element={<Tickets />} />
          <Route path="tickets/:id" element={<TicketDetail />} />
          <Route path="reports" element={<Reports />} />
          <Route path="users" element={<Users />} />
          <Route path="settings" element={<Settings />} />
          <Route path="audit" element={<Audit />} />
          <Route path="messages" element={<Messages />} />
          <Route path="profile" element={<Profile />} />
        </Route>

        <Route path="/driver" element={<Guard roles={['driver']}><DriverLayout /></Guard>}>
          <Route index element={<DriverHome />} />
          <Route path="shipments/:id" element={<DriverTask />} />
          <Route path="cash" element={<DriverCash />} />
          <Route path="history" element={<DriverHistory />} />
          <Route path="profile" element={<DriverProfile />} />
        </Route>

        <Route path="/portal" element={<Guard roles={['merchant']}><PortalLayout /></Guard>}>
          <Route index element={<PortalDashboard />} />
          <Route path="shipments" element={<PortalShipments />} />
          <Route path="shipments/new" element={<PortalShipmentNew />} />
          <Route path="shipments/import" element={<PortalImport />} />
          <Route path="shipments/:id" element={<PortalShipmentDetail />} />
          <Route path="pickups" element={<PortalPickups />} />
          <Route path="finance" element={<PortalFinance />} />
          <Route path="tickets" element={<PortalTickets />} />
          <Route path="tickets/:id" element={<PortalTicketDetail />} />
          <Route path="api" element={<PortalApi />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
