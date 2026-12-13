import { useNavigate } from 'react-router-dom';
import { Card, PageHeader } from '../../components/ui';
import { ImportPanel } from '../../components/ImportDialog';

export default function PortalImport() {
  const nav = useNavigate();
  return (
    <div className="space-y-5">
      <PageHeader title="رفع شحنات من ملف" subtitle="أنشئ مئات الشحنات دفعة واحدة من ملف Excel (CSV)" back="/portal/shipments" />
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <Card><ImportPanel endpoint="/portal/shipments/import" /></Card>
        <Card title="الأعمدة المدعومة">
          <ul className="space-y-1.5 text-sm text-slate-600">
            <li><b>اسم المستلم</b> و <b>هاتف المستلم</b> — إلزامية</li>
            <li><b>المدينة</b> — بنفس اسم المنطقة في قائمة التغطية (مثل: طرابلس — غرب، مصراتة)</li>
            <li><b>العنوان</b> — إلزامي، و<b>الحي</b> اختياري</li>
            <li><b>مبلغ التحصيل</b> — اتركه 0 للشحنات المدفوعة</li>
            <li>اختياري: المرجع، الوزن، عدد القطع، المحتوى، الخدمة (عادي/سريع/نفس اليوم)، ملاحظات</li>
          </ul>
          <button onClick={() => nav('/portal/shipments')} className="mt-4 text-sm text-brand-700 hover:underline">← العودة لشحناتي</button>
        </Card>
      </div>
    </div>
  );
}
