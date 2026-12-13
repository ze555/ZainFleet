import { useState } from 'react';
import { Copy, Eye, EyeOff, KeyRound, RefreshCcw } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { post } from '../../lib/api';
import { Button, Card, Loading, PageHeader, useAction, useToast } from '../../components/ui';

function Code({ children }: { children: string }) {
  const { toast } = useToast();
  return (
    <div className="group relative">
      <pre dir="ltr" className="overflow-x-auto rounded-xl bg-ink-900 p-4 text-left text-xs leading-relaxed text-brand-100"><code>{children}</code></pre>
      <button onClick={() => { navigator.clipboard.writeText(children); toast('تم النسخ'); }} className="absolute left-2 top-2 rounded-lg bg-white/10 p-1.5 text-white/70 opacity-0 transition group-hover:opacity-100"><Copy className="size-3.5" /></button>
    </div>
  );
}

export default function PortalApi() {
  const { data, setData } = useApi<any>('/portal/api-key');
  const [show, setShow] = useState(false);
  const { run, busy } = useAction();
  const { toast, confirm } = useToast();
  if (!data) return <Loading />;
  const base = `${location.origin}/api/v1`;
  const key = data.api_key || '';
  return (
    <div className="space-y-5">
      <PageHeader title="الربط البرمجي (API)" subtitle="اربط متجرك (ووكومرس، شوبيفاي أو نظامك الخاص) لإنشاء الشحنات وتتبعها تلقائياً" />
      <Card title="مفتاح الربط">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-200">
            <KeyRound className="size-4 shrink-0 text-slate-400" />
            <code dir="ltr" className="truncate text-sm">{show ? key : `${key.slice(0, 8)}${'•'.repeat(24)}`}</code>
          </div>
          <Button variant="secondary" icon={show ? <EyeOff className="size-4" /> : <Eye className="size-4" />} onClick={() => setShow((s) => !s)} />
          <Button variant="secondary" icon={<Copy className="size-4" />} onClick={() => { navigator.clipboard.writeText(key); toast('تم نسخ المفتاح'); }}>نسخ</Button>
          <Button variant="ghost" icon={<RefreshCcw className="size-4" />} loading={busy} onClick={async () => { if (await confirm({ title: 'توليد مفتاح جديد؟', body: 'سيتوقف المفتاح الحالي فوراً وستحتاج لتحديثه في متجرك.', danger: true })) { const r = await run(() => post('/portal/api-key'), 'تم توليد مفتاح جديد'); if (r) setData(r); } }}>توليد جديد</Button>
        </div>
        <p className="mt-3 text-xs text-slate-500">أرسل المفتاح في الترويسة <code dir="ltr">X-API-Key</code> مع كل طلب. لا تشاركه علناً.</p>
      </Card>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="1) المدن المغطاة">
          <Code>{`curl ${base}/zones \\\n  -H "X-API-Key: ${show ? key : 'YOUR_KEY'}"`}</Code>
        </Card>
        <Card title="2) احتساب سعر الشحن">
          <Code>{`curl -X POST ${base}/quote \\\n  -H "X-API-Key: YOUR_KEY" -H "Content-Type: application/json" \\\n  -d '{"zone_id": 1, "weight_kg": 2, "service_type": "standard", "cod_amount": 150}'`}</Code>
        </Card>
        <Card title="3) إنشاء شحنة" subtitle="حقل reference يمنع التكرار: إرسال نفس الطلب مرتين يعيد نفس رقم التتبع">
          <Code>{`curl -X POST ${base}/shipments \\\n  -H "X-API-Key: YOUR_KEY" -H "Content-Type: application/json" \\\n  -d '{
    "reference": "ORDER-1001",
    "recipient_name": "محمد أحمد",
    "recipient_phone": "0912345678",
    "city": "طرابلس — غرب",
    "recipient_district": "الروضة",
    "recipient_address": "شارع الأمير سلطان، مبنى 12",
    "cod_amount": 199,
    "weight_kg": 1.5,
    "service_type": "express",
    "content_desc": "ملابس"
  }'`}</Code>
          <p className="mt-2 text-xs text-slate-500">الاستجابة: <code dir="ltr">{'{ "tracking_no": "ZF26…", "status": "created", "total_fee": 33.35, "tracking_url": "/track/ZF26…" }'}</code></p>
        </Card>
        <Card title="4) الاستعلام عن حالة شحنة">
          <Code>{`curl ${base}/shipments/ZF260000012 \\\n  -H "X-API-Key: YOUR_KEY"`}</Code>
          <p className="mt-2 text-xs text-slate-500">تُرجع الحالة الحالية، حالة التحصيل، وسجل الأحداث العام.</p>
        </Card>
      </div>
    </div>
  );
}
