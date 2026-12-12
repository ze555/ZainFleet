import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../../components/ui';
import ShipmentForm from '../../components/ShipmentForm';

export default function PortalShipmentNew() {
  const nav = useNavigate();
  return (
    <div className="space-y-5">
      <PageHeader title="شحنة جديدة" subtitle="يتم استلامها من عنوانك المسجل — اطلب مندوب استلام بعد إنشاء شحناتك" back="/portal/shipments" />
      <ShipmentForm mode="merchant" onCreated={(s) => nav(`/portal/shipments/${s.id}?created=1`)} />
    </div>
  );
}
