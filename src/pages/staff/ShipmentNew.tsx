import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../../components/ui';
import ShipmentForm from '../../components/ShipmentForm';

export default function ShipmentNew() {
  const nav = useNavigate();
  return (
    <div className="space-y-5">
      <PageHeader title="شحنة جديدة" subtitle="سيتم توليد رقم التتبع وإرسال رابط التتبع للمستلم تلقائياً" back="/app/shipments" />
      <ShipmentForm mode="staff" onCreated={(s) => nav(`/app/shipments/${s.id}?created=1`)} />
    </div>
  );
}
