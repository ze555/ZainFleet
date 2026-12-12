import { Bike, Building2, Car, Truck } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { date } from '../../lib/format';
import { VEHICLE_TYPES } from '../../../shared/domain';
import { Card, KV } from '../../components/ui';
import ProfilePanel from '../../components/ProfilePanel';

export default function DriverProfile() {
  const { data } = useApi<any>('/driver/summary');
  const p = data?.profile;
  const VI = p?.vehicle_type === 'motorcycle' ? Bike : p?.vehicle_type === 'car' ? Car : Truck;
  return (
    <div className="space-y-4">
      {p && (
        <Card title="العمل">
          <div className="space-y-2.5">
            <KV label="الفرع"><span className="flex items-center gap-1.5"><Building2 className="size-4 text-slate-400" />{p.branch_name || '—'}</span></KV>
            {p.branch_address && <KV label="عنوان الفرع">{p.branch_address}</KV>}
            <KV label="المركبة"><span className="flex items-center gap-1.5"><VI className="size-4 text-slate-400" />{p.plate ? `${p.plate} — ${VEHICLE_TYPES[p.vehicle_type as keyof typeof VEHICLE_TYPES]} ${p.vehicle_model || ''}` : 'غير مسندة'}</span></KV>
            <KV label="الرقم الوظيفي">{p.employee_no || '—'}</KV>
            <KV label="الرخصة">{p.license_no || '—'}{p.license_expiry && ` (تنتهي ${date(p.license_expiry)})`}</KV>
          </div>
        </Card>
      )}
      <ProfilePanel />
    </div>
  );
}
