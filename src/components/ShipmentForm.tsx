import { useEffect, useMemo, useState } from 'react';
import { Box, CircleDollarSign, MapPin, Package, Send, User } from 'lucide-react';
import { post } from '../lib/api';
import { useApi, useDebounced } from '../lib/hooks';
import { money } from '../lib/format';
import { SERVICE_TYPES, PAYMENT_TYPES } from '../../shared/domain';
import { Button, Card, Field, Input, Select, Textarea, Toggle, cx, useAction } from './ui';

export interface ShipmentFormProps {
  mode: 'staff' | 'merchant';
  initial?: Record<string, any>;
  onCreated: (s: any) => void;
}

const empty = {
  reference: '', merchant_id: '', sender_name: '', sender_phone: '', sender_city: '', sender_address: '',
  recipient_name: '', recipient_phone: '', recipient_phone2: '', zone_id: '', recipient_district: '', recipient_address: '',
  delivery_instructions: '', origin_branch_id: '', service_type: 'standard', payment_type: 'cod', cod_amount: '', declared_value: '',
  weight_kg: '1', pieces: '1', dimensions: '', content_desc: '', fragile: false, notes: '', priority: 'normal', scheduled_date: '',
  initial_status: 'created',
};

export default function ShipmentForm({ mode, initial, onCreated }: ShipmentFormProps) {
  const [f, setF] = useState<Record<string, any>>({ ...empty, ...(initial || {}) });
  const set = (k: string, v: any) => setF((s) => ({ ...s, [k]: v }));
  const { run, busy } = useAction();
  const { data: zones } = useApi<any[]>(mode === 'staff' ? '/network/zones' : null);
  const { data: pubCfg } = useApi<any>(mode === 'merchant' ? '/public/config' : null);
  const { data: branches } = useApi<any[]>(mode === 'staff' ? '/network/branches' : null);
  const { data: merchants } = useApi<any[]>(mode === 'staff' ? '/merchants' : null);
  const zoneList: any[] = (mode === 'staff' ? zones?.filter((z) => z.active) : pubCfg?.zones) || [];

  // fill sender from merchant
  useEffect(() => {
    if (mode !== 'staff' || !f.merchant_id || !merchants) return;
    const m = merchants.find((x) => String(x.id) === String(f.merchant_id));
    if (m) setF((s) => ({ ...s, sender_name: m.name, sender_phone: m.phone || '', sender_city: m.city || '', sender_address: m.address || '' }));
  }, [f.merchant_id, merchants, mode]);

  const quoteKey = useDebounced(JSON.stringify([f.zone_id, f.weight_kg, f.service_type, f.payment_type, f.cod_amount, f.merchant_id]), 300);
  const [quote, setQuote] = useState<any>(null);
  useEffect(() => {
    if (!f.zone_id) return setQuote(null);
    const body = { zone_id: f.zone_id, weight_kg: Number(f.weight_kg) || 1, service_type: f.service_type, cod_amount: f.payment_type === 'cod' ? Number(f.cod_amount) || 0 : 0, merchant_id: f.merchant_id || undefined };
    post(mode === 'staff' ? '/shipments/quote' : '/portal/quote', body).then(setQuote).catch(() => setQuote(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteKey]);

  const valid = useMemo(() => f.recipient_name && f.recipient_phone && f.zone_id && f.recipient_address && (mode === 'merchant' || (f.sender_name && f.sender_phone)) && (f.payment_type !== 'cod' || f.cod_amount !== ''), [f, mode]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body: Record<string, any> = { ...f };
    for (const k of Object.keys(body)) if (body[k] === '') delete body[k];
    const r = await run(() => post(mode === 'staff' ? '/shipments' : '/portal/shipments', body), 'تم إنشاء الشحنة بنجاح');
    if (r) onCreated(r);
  };

  return (
    <form onSubmit={submit} className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <div className="space-y-5">
        {mode === 'staff' && (
          <Card title={<span className="flex items-center gap-2"><Send className="size-4 text-brand-600" />المرسل</span>}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="العميل / المتجر" hint="اختياري — لشحنات العملاء المتعاقدين" className="sm:col-span-2">
                <Select value={f.merchant_id} onChange={(e) => set('merchant_id', e.target.value)}>
                  <option value="">عميل فردي (بدون حساب)</option>
                  {merchants?.filter((m) => m.status === 'active').map((m) => <option key={m.id} value={m.id}>{m.name} — {m.code}</option>)}
                </Select>
              </Field>
              <Field label="اسم المرسل" required><Input value={f.sender_name} onChange={(e) => set('sender_name', e.target.value)} /></Field>
              <Field label="هاتف المرسل" required><Input dir="ltr" value={f.sender_phone} onChange={(e) => set('sender_phone', e.target.value)} placeholder="09xxxxxxxx" /></Field>
              <Field label="مدينة المرسل"><Input value={f.sender_city} onChange={(e) => set('sender_city', e.target.value)} /></Field>
              <Field label="عنوان المرسل"><Input value={f.sender_address} onChange={(e) => set('sender_address', e.target.value)} /></Field>
              <Field label="فرع الاستلام">
                <Select value={f.origin_branch_id} onChange={(e) => set('origin_branch_id', e.target.value)}>
                  <option value="">تلقائي حسب المدينة</option>
                  {branches?.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </Field>
              <Field label="الحالة الأولية">
                <Select value={f.initial_status} onChange={(e) => set('initial_status', e.target.value)}>
                  <option value="created">بانتظار الاستلام من المرسل</option>
                  <option value="at_hub">استُلمت في الفرع (العميل سلّمها للكاونتر)</option>
                </Select>
              </Field>
            </div>
          </Card>
        )}

        <Card title={<span className="flex items-center gap-2"><User className="size-4 text-brand-600" />المستلم</span>}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="اسم المستلم" required><Input value={f.recipient_name} onChange={(e) => set('recipient_name', e.target.value)} /></Field>
            <Field label="هاتف المستلم" required hint="سيصله رابط التتبع برسالة SMS"><Input dir="ltr" value={f.recipient_phone} onChange={(e) => set('recipient_phone', e.target.value)} placeholder="09xxxxxxxx" /></Field>
            <Field label="هاتف بديل"><Input dir="ltr" value={f.recipient_phone2} onChange={(e) => set('recipient_phone2', e.target.value)} /></Field>
            <Field label="رقم الطلب / المرجع"><Input value={f.reference} onChange={(e) => set('reference', e.target.value)} placeholder="مثال: ORD-1234" /></Field>
          </div>
        </Card>

        <Card title={<span className="flex items-center gap-2"><MapPin className="size-4 text-brand-600" />عنوان التوصيل</span>}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="المدينة / منطقة التوصيل" required>
              <Select value={f.zone_id} onChange={(e) => set('zone_id', e.target.value)}>
                <option value="">اختر…</option>
                {zoneList.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
              </Select>
            </Field>
            <Field label="الحي"><Input value={f.recipient_district} onChange={(e) => set('recipient_district', e.target.value)} /></Field>
            <Field label="العنوان التفصيلي" required className="sm:col-span-2"><Textarea rows={2} value={f.recipient_address} onChange={(e) => set('recipient_address', e.target.value)} placeholder="الشارع، رقم المبنى، معلم قريب، العنوان الوطني…" /></Field>
            <Field label="تعليمات التوصيل" className="sm:col-span-2"><Input value={f.delivery_instructions} onChange={(e) => set('delivery_instructions', e.target.value)} placeholder="مثال: الاتصال قبل الوصول بـ 15 دقيقة" /></Field>
            <Field label="موعد مفضل للتسليم"><Input type="date" value={f.scheduled_date} onChange={(e) => set('scheduled_date', e.target.value)} /></Field>
          </div>
        </Card>

        <Card title={<span className="flex items-center gap-2"><Package className="size-4 text-brand-600" />تفاصيل الشحنة</span>}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="الوزن (كجم)"><Input type="number" step="0.1" min="0.1" value={f.weight_kg} onChange={(e) => set('weight_kg', e.target.value)} /></Field>
            <Field label="عدد القطع"><Input type="number" min="1" value={f.pieces} onChange={(e) => set('pieces', e.target.value)} /></Field>
            <Field label="الأبعاد (سم)"><Input value={f.dimensions} onChange={(e) => set('dimensions', e.target.value)} placeholder="30×20×15" /></Field>
            <Field label="وصف المحتوى" className="sm:col-span-2"><Input value={f.content_desc} onChange={(e) => set('content_desc', e.target.value)} placeholder="ملابس، إلكترونيات، مستندات…" /></Field>
            <Field label="القيمة المصرّح بها"><Input type="number" min="0" value={f.declared_value} onChange={(e) => set('declared_value', e.target.value)} /></Field>
            <div className="sm:col-span-3"><Toggle checked={!!f.fragile} onChange={(v) => set('fragile', v)} label="قابل للكسر" hint="يُطبع تنبيه على الملصق ويُعامل بعناية" /></div>
            <Field label="ملاحظات داخلية" className="sm:col-span-3"><Textarea rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
          </div>
        </Card>
      </div>

      <div className="space-y-5 lg:sticky lg:top-20 lg:self-start">
        <Card title={<span className="flex items-center gap-2"><Box className="size-4 text-brand-600" />الخدمة</span>}>
          <div className="space-y-2">
            {Object.entries(SERVICE_TYPES).map(([k, v]) => (
              <button type="button" key={k} onClick={() => set('service_type', k)} className={cx('flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-start text-sm transition', f.service_type === k ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-slate-300')}>
                <span className="font-semibold text-slate-800">{v.label}</span>
                <span className="text-xs text-slate-500">{v.desc}</span>
              </button>
            ))}
          </div>
          <Field label="الأولوية" className="mt-4">
            <Select value={f.priority} onChange={(e) => set('priority', e.target.value)}>
              <option value="normal">عادية</option>
              <option value="high">مرتفعة</option>
              <option value="urgent">عاجلة</option>
            </Select>
          </Field>
        </Card>

        <Card title={<span className="flex items-center gap-2"><CircleDollarSign className="size-4 text-brand-600" />الدفع</span>}>
          <div className="space-y-3">
            <Select value={f.payment_type} onChange={(e) => set('payment_type', e.target.value)}>
              {Object.entries(PAYMENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
            {f.payment_type === 'cod' && (
              <Field label="المبلغ المطلوب تحصيله من المستلم" required><Input type="number" min="0" step="0.01" value={f.cod_amount} onChange={(e) => set('cod_amount', e.target.value)} /></Field>
            )}
          </div>
          {quote && (
            <dl className="mt-4 space-y-1.5 rounded-xl bg-slate-50 p-3.5 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">رسوم الشحن</dt><dd className="num">{money(quote.shipping)}</dd></div>
              {quote.discount > 0 && <div className="flex justify-between text-emerald-700"><dt>خصم العميل</dt><dd className="num">−{money(quote.discount)}</dd></div>}
              {quote.codFee > 0 && <div className="flex justify-between"><dt className="text-slate-500">رسوم التحصيل</dt><dd className="num">{money(quote.codFee)}</dd></div>}
              {Number(quote.vat) > 0 && <div className="flex justify-between"><dt className="text-slate-500">الضريبة</dt><dd className="num">{money(quote.vat)}</dd></div>}
              <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold text-slate-900"><dt>الإجمالي</dt><dd className="num">{money(quote.total)}</dd></div>
              <p className="pt-1 text-xs text-slate-500">مدة التوصيل المتوقعة: {quote.slaDays === 0 ? 'نفس اليوم' : `${quote.slaDays} يوم عمل`}</p>
            </dl>
          )}
        </Card>

        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!valid}>إنشاء الشحنة</Button>
        {!valid && <p className="text-center text-xs text-slate-400">أكمل الحقول المطلوبة (*) لتفعيل الإنشاء</p>}
      </div>
    </form>
  );
}
