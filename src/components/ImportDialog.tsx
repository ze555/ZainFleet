import { useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { post } from '../lib/api';
import { useApi } from '../lib/hooks';
import { Button, Field, Modal, Select, Table, Td, Th, useAction } from './ui';

/** Column headers accepted in the CSV (Arabic or English). */
const HEADER_MAP: Record<string, string> = {
  'المرجع': 'reference', 'رقم الطلب': 'reference', reference: 'reference', order: 'reference',
  'اسم المستلم': 'recipient_name', recipient_name: 'recipient_name', name: 'recipient_name',
  'جوال المستلم': 'recipient_phone', 'هاتف المستلم': 'recipient_phone', 'الجوال': 'recipient_phone', 'الهاتف': 'recipient_phone', 'رقم الهاتف': 'recipient_phone', recipient_phone: 'recipient_phone', phone: 'recipient_phone',
  'المدينة': 'city', city: 'city',
  'الحي': 'recipient_district', district: 'recipient_district', recipient_district: 'recipient_district',
  'العنوان': 'recipient_address', address: 'recipient_address', recipient_address: 'recipient_address',
  'مبلغ التحصيل': 'cod_amount', cod: 'cod_amount', cod_amount: 'cod_amount',
  'الوزن': 'weight_kg', weight: 'weight_kg', weight_kg: 'weight_kg',
  'عدد القطع': 'pieces', pieces: 'pieces',
  'المحتوى': 'content_desc', content: 'content_desc', content_desc: 'content_desc',
  'الخدمة': 'service_type', service: 'service_type', service_type: 'service_type',
  'ملاحظات': 'notes', notes: 'notes',
  'تعليمات التوصيل': 'delivery_instructions', instructions: 'delivery_instructions',
  'اسم المرسل': 'sender_name', sender_name: 'sender_name',
  'جوال المرسل': 'sender_phone', 'هاتف المرسل': 'sender_phone', sender_phone: 'sender_phone',
};
const SERVICE_ALIASES: Record<string, string> = { 'عادي': 'standard', 'سريع': 'express', 'نفس اليوم': 'same_day' };

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const t = text.replace(/^﻿/, '');
  const delim = (t.split('\n')[0].match(/;/g)?.length || 0) > (t.split('\n')[0].match(/,/g)?.length || 0) ? ';' : ',';
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (quoted) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

export function csvToShipments(text: string) {
  const rows = parseCsv(text);
  if (rows.length < 2) return { items: [], unknown: [] as string[] };
  const headers = rows[0].map((h) => h.trim());
  const keys = headers.map((h) => HEADER_MAP[h] || HEADER_MAP[h.toLowerCase()]);
  const items = rows.slice(1).map((r) => {
    const o: Record<string, any> = {};
    keys.forEach((k, i) => { if (k && r[i] !== undefined && r[i].trim() !== '') o[k] = r[i].trim(); });
    if (o.service_type) o.service_type = SERVICE_ALIASES[o.service_type] || o.service_type;
    if (o.cod_amount) { o.cod_amount = Number(String(o.cod_amount).replace(/[^\d.]/g, '')) || 0; if (o.cod_amount > 0) o.payment_type = 'cod'; }
    return o;
  });
  return { items, unknown: headers.filter((_, i) => !keys[i]) };
}

export const TEMPLATE_CSV = '\ufeffالمرجع,اسم المستلم,هاتف المستلم,المدينة,الحي,العنوان,مبلغ التحصيل,الوزن,عدد القطع,المحتوى,الخدمة,ملاحظات\nORD-1001,محمد الطرابلسي,0912345678,طرابلس - غرب,حي الأندلس,شارع جرابة، عمارة 12,250,1.5,1,ملابس,عادي,\nORD-1002,أسماء المصراتي,0927654321,مصراتة,قصر أحمد,طريق طرابلس قرب الجزيرة,0,2,1,عطور,سريع,الاتصال قبل الوصول\n';

export function downloadTemplate() {
  const blob = new Blob([TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'shipments-template.csv';
  a.click();
}

export function ImportPanel({ endpoint, staff, onDone }: { endpoint: string; staff?: boolean; onDone?: (r: any) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<any[]>([]);
  const [unknown, setUnknown] = useState<string[]>([]);
  const [fileName, setFileName] = useState('');
  const [merchantId, setMerchantId] = useState('');
  const [result, setResult] = useState<any>(null);
  const { run, busy } = useAction();
  const { data: merchants } = useApi<any[]>(staff ? '/merchants' : null);

  const onFile = async (f?: File) => {
    if (!f) return;
    setFileName(f.name);
    setResult(null);
    const text = await f.text();
    const r = csvToShipments(text);
    setItems(r.items);
    setUnknown(r.unknown);
  };

  const submit = async () => {
    const r = await run(() => post(endpoint, { rows: items, merchant_id: merchantId || undefined }));
    if (r) {
      setResult(r);
      onDone?.(r);
    }
  };

  if (result) {
    return (
      <div className="space-y-3 text-sm">
        <div className="rounded-2xl bg-emerald-50 p-4 text-emerald-800">تم إنشاء {result.created.length} شحنة بنجاح.</div>
        {result.errors.length > 0 && (
          <div className="rounded-2xl bg-rose-50 p-4 text-rose-800">
            <p className="mb-2 font-semibold">تعذّر استيراد {result.errors.length} صف:</p>
            <ul className="max-h-48 space-y-1 overflow-y-auto text-xs">
              {result.errors.map((e: any) => <li key={e.row}>صف {e.row}: {e.error}</li>)}
            </ul>
          </div>
        )}
        {result.created.length > 0 && (
          <Button variant="secondary" onClick={() => window.open(`/print/labels?ids=${result.created.map((c: any) => c.id).join(',')}`, '_blank')}>طباعة ملصقات الشحنات الجديدة</Button>
        )}
        <Button variant="ghost" onClick={() => { setResult(null); setItems([]); setFileName(''); }}>استيراد ملف آخر</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 p-6 text-center">
        <FileSpreadsheet className="mx-auto mb-2 size-10 text-brand-500" />
        <p className="text-sm text-slate-600">ارفع ملف CSV (يمكن حفظه من Excel بصيغة "CSV UTF-8")</p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <Button icon={<Upload className="size-4" />} onClick={() => fileRef.current?.click()}>اختيار ملف</Button>
          <Button variant="secondary" icon={<Download className="size-4" />} onClick={downloadTemplate}>تنزيل النموذج</Button>
        </div>
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
        {fileName && <p className="mt-3 text-xs text-slate-500">{fileName} — {items.length} صف</p>}
      </div>
      {unknown.length > 0 && <p className="text-xs text-amber-700">أعمدة غير معروفة سيتم تجاهلها: {unknown.join('، ')}</p>}
      {staff && (
        <Field label="العميل / المتجر (اختياري — تُستخدم بياناته كمرسل)">
          <Select value={merchantId} onChange={(e) => setMerchantId(e.target.value)}>
            <option value="">بدون — يجب تعبئة اسم وهاتف المرسل في الملف</option>
            {merchants?.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        </Field>
      )}
      {items.length > 0 && (
        <>
          <div className="max-h-64 overflow-auto rounded-xl border border-slate-100">
            <Table>
              <thead><tr><Th>#</Th><Th>المستلم</Th><Th>الهاتف</Th><Th>المدينة</Th><Th>التحصيل</Th></tr></thead>
              <tbody>
                {items.slice(0, 50).map((r, i) => (
                  <tr key={i}><Td>{i + 1}</Td><Td>{r.recipient_name}</Td><Td className="ltr text-right">{r.recipient_phone}</Td><Td>{r.city}</Td><Td>{r.cod_amount || '—'}</Td></tr>
                ))}
              </tbody>
            </Table>
          </div>
          {items.length > 50 && <p className="text-xs text-slate-500">يُعرض أول 50 صفاً من {items.length}</p>}
          <Button loading={busy} onClick={submit} className="w-full">استيراد {items.length} شحنة</Button>
        </>
      )}
    </div>
  );
}

export default function ImportDialog({ open, onClose, endpoint, onDone, staff }: { open: boolean; onClose: () => void; endpoint: string; onDone?: () => void; staff?: boolean }) {
  return (
    <Modal open={open} onClose={onClose} title="استيراد شحنات من ملف" size="lg">
      <ImportPanel endpoint={endpoint} staff={staff} onDone={onDone} />
    </Modal>
  );
}
