import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { get } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useCompany } from '../../lib/company';
import { Code128, QR } from '../../components/Barcode';
import { Button, Loading } from '../../components/ui';
import { date, money } from '../../lib/format';
import { SERVICE_TYPES } from '../../../shared/domain';
import { Logo } from '../../components/Brand';

/** 100×150mm thermal labels (A6). /print/labels?ids=1,2,3 */
export default function PrintLabels() {
  const [params] = useSearchParams();
  const { user } = useAuth();
  const { info } = useCompany();
  const [rows, setRows] = useState<any[] | null>(null);
  const ids = (params.get('ids') || '').split(',').filter(Boolean);
  useEffect(() => {
    const base = user?.role === 'merchant' ? '/portal/shipments/' : '/shipments/';
    Promise.all(ids.map((id) => get(base + id))).then(setRows).catch(() => setRows([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);
  if (!rows) return <Loading />;
  const origin = window.location.origin;
  return (
    <div className="min-h-screen overflow-x-auto bg-slate-200 px-3 py-6 print:overflow-visible print:bg-white print:p-0" dir="rtl">
      <div className="no-print mx-auto mb-4 flex max-w-[110mm] flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-slate-600">{rows.length} ملصق — مقاس 100×150 مم</span>
        <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>طباعة</Button>
      </div>
      <style>{`@media print { @page { size: 100mm 150mm; margin: 0 } }`}</style>
      {rows.map((s) => (
        <div key={s.id} className="print-area mx-auto mb-4 flex h-[150mm] w-[100mm] flex-col overflow-hidden bg-white p-[4mm] text-[11px] text-black shadow-lg print:mb-0 print:break-after-page print:shadow-none">
          <div className="flex items-center justify-between border-b-2 border-black pb-2">
            <div className="flex items-center gap-2">
              <Logo className="size-8" />
              <div className="leading-tight">
                <div className="text-[13px] font-bold">{info?.company.name}</div>
                <div className="text-[9px]">{info?.company.phone}</div>
              </div>
            </div>
            <div className="text-left">
              <div className="rounded bg-black px-2 py-0.5 text-[13px] font-bold text-white">{SERVICE_TYPES[s.service_type as keyof typeof SERVICE_TYPES]?.label}</div>
              <div className="mt-0.5 text-[9px]">{date(s.created_at)}</div>
            </div>
          </div>
          <div className="py-2 text-center">
            <Code128 value={s.tracking_no} className="mx-auto h-[16mm] w-full" />
            <div className="ltr num mt-1 text-[15px] font-bold tracking-widest">{s.tracking_no}</div>
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-2 border-y-2 border-black py-2">
            <div>
              <div className="text-[9px] font-bold">إلى / TO</div>
              <div className="text-[14px] font-bold">{s.recipient_name}</div>
              <div className="ltr text-right text-[12px] font-bold">{s.recipient_phone}</div>
              <div className="mt-0.5 leading-snug">{s.recipient_address}</div>
              <div className="mt-1 text-[16px] font-bold">{s.recipient_city}{s.recipient_district ? ` — ${s.recipient_district}` : ''}</div>
            </div>
            <QR value={`${origin}/track/${s.tracking_no}`} size={74} />
          </div>
          <div className="grid grid-cols-2 gap-2 border-b border-black py-2">
            <div>
              <div className="text-[9px] font-bold">من / FROM</div>
              <div className="font-bold">{s.merchant_name || s.sender_name}</div>
              <div className="ltr text-right">{s.sender_phone}</div>
              <div className="truncate">{s.sender_city}</div>
            </div>
            <div className="text-left">
              <div className="text-[9px] font-bold">المرجع</div>
              <div className="ltr">{s.reference || '—'}</div>
              <div className="mt-1">القطع: <b>{s.pieces}</b> • الوزن: <b>{s.weight_kg} كجم</b></div>
            </div>
          </div>
          <div className="mt-auto flex items-stretch gap-2 pt-2">
            <div className={`flex-1 rounded border-2 border-black p-2 text-center ${s.cod_amount > 0 ? 'bg-black text-white' : ''}`}>
              <div className="text-[10px] font-bold">{s.cod_amount > 0 ? 'المبلغ المطلوب تحصيله COD' : 'مدفوع مسبقاً'}</div>
              <div className="num text-[20px] font-bold">{s.cod_amount > 0 ? money(s.cod_amount) : '0'}</div>
            </div>
            <div className="flex w-[30mm] flex-col items-center justify-center rounded border-2 border-black p-1 text-center">
              <div className="text-[9px]">فرع الوجهة</div>
              <div className="text-[13px] font-bold">{s.destination_branch_name || s.zone_name}</div>
              {s.fragile && <div className="mt-1 rounded bg-black px-1 text-[10px] font-bold text-white">قابل للكسر</div>}
            </div>
          </div>
          {s.delivery_instructions && <div className="mt-1 border border-dashed border-black p-1 text-[10px]">ملاحظة: {s.delivery_instructions}</div>}
        </div>
      ))}
    </div>
  );
}
