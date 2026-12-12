import { PageHeader } from '../../components/ui';
import ProfilePanel from '../../components/ProfilePanel';

export default function Profile() {
  return (
    <div className="space-y-5">
      <PageHeader title="الملف الشخصي" />
      <ProfilePanel />
    </div>
  );
}
