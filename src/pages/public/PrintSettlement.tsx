import { useParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { useCompany } from '../../lib/company';
import { Button, Loading } from '../../components/ui';
import { Logo } from '../../components/Brand';
import { date, money } from '../../lib/format';
import { STATUS_META, type ShipmentStatus } from '../../../shared/domain';

export default function PrintSettlement() {
  const { id } = useParams();
  const { user } = useAuth();
  const { info } = useCompany();
  const { data: s } = useApi<any>(user?.role === 'merchant' ? `/portal/settlements/${id}` : `/finance/settlements/${id}`);
  if (!s) return <Loading />;
  const c = info?.company;
  return (
    <div className="min-h-screen bg-slate-200 px-3 py-6 sm:py-8 print:bg-white print:p-0" dir="rtl">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] justify-end">
        <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>طباعة / حفظ PDF</Button>
      </div>
      <div className="print-area mx-auto max-w-[210mm] bg-white p-5 sm:p-10 text-sm text-slate-800 shadow-xl">
        <div className="flex items-start justify-between border-b-2 border-slate-800 pb-5">
          <div className="flex items-center gap-3">
            <Logo className="size-14" />
            <div>
              <h1 className="text-xl font-bold">{c?.name}</h1>
              <p className="text-xs text-slate-500">{c?.address} • {c?.phone}</p>
            </div>
          </div>
          <div className="text-left">
            <h2 className="text-lg font-bold">كشف تسوية مستحقات</h2>
            <p className="ltr num text-slate-600">{s.code}</p>
            <p className="text-xs text-slate-500">تاريخ الإصدار: {date(s.created_at)}</p>
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-6">
          <div className="rounded-xl bg-slate-50 p-4">
            <p className="text-xs text-slate-500">العميل</p>
            <p className="text-base font-bold">{s.merchant_name}</p>
            <p className="text-xs text-slate-500">رمز العميل: {s.merchant_code}</p>
            <p className="mt-2 text-xs">البنك: {s.bank_name || '—'}</p>
            <p className="ltr break-all text-right text-xs">{s.iban || '—'}</p>
          </div>
          <div className="rounded-xl bg-slate-50 p-4">
            <p className="text-xs text-slate-500">فترة التسوية</p>
            <p className="font-bold">{date(s.period_from)} — {date(s.period_to)}</p>
            <p className="mt-2 text-xs">الحالة: <b>{s.status === 'paid' ? 'مدفوعة' : s.status === 'approved' ? 'معتمدة' : 'مسودة'}</b></p>
            {s.payment_ref && <p className="text-xs">مرجع التحويل: <span className="ltr">{s.payment_ref}</span></p>}
          </div>
        </div>
        <div className="mt-6 overflow-x-auto print:overflow-visible">
        <table className="w-full min-w-[600px] text-xs print:min-w-0">
          <thead>
            <tr className="bg-slate-800 text-white">
              <th className="p-2 text-right">#</th><th className="p-2 text-right">رقم الشحنة</th><th className="p-2 text-right">المرجع</th><th className="p-2 text-right">المستلم</th>
              <th className="p-2 text-right">المدينة</th><th className="p-2 text-right">الحالة</th><th className="p-2 text-left">التحصيل</th><th className="p-2 text-left">الرسوم</th>
            </tr>
          </thead>
          <tbody>
            {s.shipments.map((x: any, i: number) => (
              <tr key={x.id} className="border-b border-slate-200 odd:bg-slate-50/60">
                <td className="num p-2">{i + 1}</td>
                <td className="ltr num p-2 text-right">{x.tracking_no}</td>
                <td className="p-2">{x.reference || '—'}</td>
                <td className="p-2">{x.recipient_name}</td>
                <td className="p-2">{x.recipient_city}</td>
                <td className="p-2">{STATUS_META[x.status as ShipmentStatus]?.label}</td>
                <td className="num p-2 text-left">{x.status === 'delivered' ? money(x.cod_amount, { cur: false }) : '0'}</td>
                <td className="num p-2 text-left">{x.payment_type === 'receiver_pays' ? '0' : money(x.total_fee, { cur: false })}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <div className="mr-auto mt-6 w-72 space-y-2 rounded-xl bg-slate-50 p-4">
          <div className="flex justify-between"><span>عدد الشحنات</span><b className="num">{s.shipments_count}</b></div>
          <div className="flex justify-between"><span>إجمالي مبالغ التحصيل</span><b className="num">{money(s.cod_total)}</b></div>
          <div className="flex justify-between"><span>(−) رسوم الشحن والتحصيل</span><b className="num">{money(s.fees_total)}</b></div>
          <div className="flex justify-between border-t border-slate-300 pt-2 text-base"><span className="font-bold">صافي المستحق</span><b className="num text-brand-700">{money(s.net_amount)}</b></div>
        </div>
        <p className="mt-10 text-center text-[11px] text-slate-400">{[c?.cr_number && `السجل التجاري: ${c.cr_number}`, c?.vat_number && `الرقم الضريبي: ${c.vat_number}`].filter(Boolean).join(' • ')}{(c?.cr_number || c?.vat_number) && ' — '}هذا الكشف صادر إلكترونياً من نظام {c?.name}</p>
      </div>
    </div>
  );
}
