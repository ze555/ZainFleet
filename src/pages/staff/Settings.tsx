import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useCompany } from '../../lib/company';
import { put } from '../../lib/api';
import { Button, Card, ErrorBox, Field, KV, Loading, PageHeader, Tabs, Textarea, useAction } from '../../components/ui';
import FormGrid from '../../components/FormGrid';

const TEMPLATE_LABELS: Record<string, string> = { created: 'عند تسجيل الشحنة', out_for_delivery: 'عند الخروج للتوصيل', delivered: 'عند التسليم', failed_attempt: 'عند فشل التسليم', returned: 'عند الإرجاع' };

export default function Settings() {
  const { data, error, reload } = useApi<any>('/admin/settings');
  const { data: sys } = useApi<any>('/admin/system');
  const { reload: reloadCompany } = useCompany();
  const [f, setF] = useState<any>(null);
  const [tab, setTab] = useState('company');
  const { run, busy } = useAction();
  useEffect(() => { if (data) setF(data); }, [data]);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!f) return <Loading />;
  const set = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  return (
    <div className="space-y-5">
      <PageHeader title="الإعدادات" subtitle="بيانات الشركة وسياسات التشغيل والرسائل" actions={<Button icon={<Save className="size-4" />} loading={busy} onClick={async () => { const r = await run(() => put('/admin/settings', f), 'تم حفظ الإعدادات'); if (r) { setF(r); reloadCompany(); } }}>حفظ التغييرات</Button>} />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'company', label: 'بيانات الشركة' }, { value: 'ops', label: 'سياسات التشغيل' }, { value: 'sms', label: 'قوالب الرسائل' }, { value: 'system', label: 'النظام' }]} />
      {tab === 'company' && (
        <Card>
          <FormGrid cols={3} value={f} onChange={set} fields={[
            { k: 'name', label: 'اسم الشركة' }, { k: 'name_en', label: 'الاسم بالإنجليزية', dir: 'ltr' }, { k: 'tagline', label: 'الشعار النصي' },
            { k: 'phone', label: 'الرقم الموحد', dir: 'ltr' }, { k: 'whatsapp', label: 'واتساب (بالصيغة الدولية)', dir: 'ltr' }, { k: 'email', label: 'البريد', dir: 'ltr' },
            { k: 'address', label: 'العنوان' }, { k: 'website', label: 'الموقع', dir: 'ltr' }, { k: 'working_hours', label: 'ساعات العمل' },
            { k: 'cr_number', label: 'السجل التجاري', dir: 'ltr' }, { k: 'vat_number', label: 'الرقم الضريبي (اختياري)', dir: 'ltr' }, { k: 'currency', label: 'العملة' },
            { k: 'public_url', label: 'الرابط العام للنظام', dir: 'ltr', hint: 'يُستخدم في روابط التتبع المرسلة بالرسائل، مثال: https://track.company.com' },
          ]} />
        </Card>
      )}
      {tab === 'ops' && (
        <Card>
          <FormGrid value={f} onChange={set} fields={[
            { k: 'tracking_prefix', label: 'بادئة رقم التتبع', dir: 'ltr', hint: 'حروف إنجليزية فقط (حتى 4)' },
            { k: 'vat_pct', label: 'نسبة الضريبة على الشحن % (0 = بدون ضريبة)', type: 'number' },
            { k: 'max_attempts', label: 'أقصى عدد لمحاولات التسليم', type: 'number' },
            { k: 'require_otp', label: 'إلزام رمز التحقق OTP عند التسليم', type: 'toggle', hint: 'لا يستطيع المندوب التسليم إلا بإدخال الرمز المرسل للمستلم' },
            { k: 'allow_recipient_confirm', label: 'السماح للمستلم بتأكيد الاستلام من صفحة التتبع', type: 'toggle' },
            { k: 'auto_return_after_max_attempts', label: 'تحويل الشحنة للإرجاع تلقائياً بعد استنفاد المحاولات', type: 'toggle' },
            { k: 'sms_enabled', label: 'إرسال الرسائل النصية للمستلمين', type: 'toggle', hint: 'تُرسل عبر بوابة SMS المحددة في SMS_WEBHOOK_URL، أو تُسجّل كتجريبية' },
          ]} />
        </Card>
      )}
      {tab === 'sms' && (
        <Card subtitle="المتغيرات المتاحة: {name} {tracking} {sender} {driver} {otp} {reason} {link} {company}">
          <div className="space-y-4">
            {Object.entries(TEMPLATE_LABELS).map(([k, l]) => (
              <Field key={k} label={l}><Textarea rows={2} value={f.templates?.[k] || ''} onChange={(e) => set('templates', { ...f.templates, [k]: e.target.value })} /></Field>
            ))}
          </div>
        </Card>
      )}
      {tab === 'system' && sys && (
        <Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <KV label="قاعدة البيانات">{sys.db.db} ({sys.db.size})</KV>
            <KV label="إصدار PostgreSQL"><span className="ltr text-xs">{String(sys.db.version).split(' ').slice(0, 2).join(' ')}</span></KV>
            <KV label="Node.js"><span className="ltr">{sys.node}</span></KV>
            <KV label="مدة التشغيل">{Math.round(sys.uptime / 60)} دقيقة</KV>
            <KV label="الشحنات">{sys.counts.shipments}</KV>
            <KV label="المستخدمون">{sys.counts.users}</KV>
            <KV label="نقاط التتبع المسجلة">{sys.counts.pings}</KV>
            <KV label="اتصالات مباشرة (SSE)">{sys.sse_clients}</KV>
            <KV label="محاكي البيانات التجريبية">{sys.simulator ? 'مفعّل (DEMO_MODE)' : 'متوقف'}</KV>
          </div>
        </Card>
      )}
    </div>
  );
}
