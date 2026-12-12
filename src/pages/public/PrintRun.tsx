import { useParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { useCompany } from '../../lib/company';
import { Button, Loading } from '../../components/ui';
import { Logo } from '../../components/Brand';
import { date, money } from '../../lib/format';
import { RUN_TYPES } from '../../../shared/domain';
import { Code128 } from '../../components/Barcode';

/** Driver run sheet / manifest (A4). */
export default function PrintRun() {
  const { id } = useParams();
  const { user } = useAuth();
  const { info } = useCompany();
  const { data: r } = useApi<any>(user?.role === 'driver' ? `/driver/runs/${id}` : `/dispatch/runs/${id}`);
  if (!r) return <Loading />;
  const cod = r.shipments.reduce((a: number, s: any) => a + Number(s.cod_amount || 0), 0);
  return (
    <div className="min-h-screen bg-slate-200 px-3 py-6 sm:py-8 print:bg-white print:p-0" dir="rtl">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] justify-end">
        <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>طباعة</Button>
      </div>
      <div className="print-area mx-auto max-w-[210mm] bg-white p-4 sm:p-8 text-xs text-slate-800 shadow-xl">
        <div className="flex items-center justify-between border-b-2 border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <Logo className="size-12" />
            <div>
              <h1 className="text-lg font-bold">{info?.company.name}</h1>
              <p className="text-slate-500">كشف {RUN_TYPES[r.type as keyof typeof RUN_TYPES]} — {r.branch_name}</p>
            </div>
          </div>
          <div className="w-52 text-center">
            <Code128 value={r.code} className="h-10 w-full" />
            <p className="ltr num font-bold">{r.code}</p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['المندوب', r.driver_name],
            ['المركبة', r.plate || '—'],
            ['التاريخ', date(r.planned_date)],
            ['المسافة التقديرية', `${r.distance_km ?? '—'} كم`],
            ['عدد الشحنات', r.shipments.length],
            ['إجمالي التحصيل', money(cod)],
            ['الفرع المستلم', r.to_branch_name || '—'],
            ['ملاحظات', r.notes || '—'],
          ].map(([k, v]) => (
            <div key={k as string} className="rounded-lg bg-slate-50 p-2">
              <p className="text-[10px] text-slate-500">{k}</p>
              <p className="font-bold">{v}</p>
            </div>
          ))}
        </div>
        <div className="mt-5 overflow-x-auto print:overflow-visible">
        <table className="w-full min-w-[600px] print:min-w-0">
          <thead>
            <tr className="bg-slate-800 text-white">
              <th className="p-2 text-right">#</th><th className="p-2 text-right">رقم الشحنة</th><th className="p-2 text-right">المستلم / الجوال</th>
              <th className="p-2 text-right">العنوان</th><th className="p-2 text-left">التحصيل</th><th className="w-28 p-2 text-right">التوقيع / الملاحظة</th>
            </tr>
          </thead>
          <tbody>
            {r.shipments.map((s: any, i: number) => (
              <tr key={s.id} className="border-b border-slate-200 align-top">
                <td className="num p-2 font-bold">{s.run_seq || i + 1}</td>
                <td className="ltr num p-2 text-right">{s.tracking_no}</td>
                <td className="p-2"><b>{s.recipient_name}</b><br /><span className="ltr">{s.recipient_phone}</span></td>
                <td className="p-2">{s.recipient_city} — {s.recipient_address}</td>
                <td className="num p-2 text-left font-bold">{s.cod_amount > 0 ? money(s.cod_amount, { cur: false }) : '—'}</td>
                <td className="p-2" />
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <div className="mt-10 grid grid-cols-3 gap-8 text-center">
          <div className="border-t border-slate-400 pt-2">توقيع المندوب</div>
          <div className="border-t border-slate-400 pt-2">توقيع أمين المستودع</div>
          <div className="border-t border-slate-400 pt-2">ختم الفرع</div>
        </div>
      </div>
    </div>
  );
}
