import { Clock, Landmark, Printer, Receipt, Wallet } from 'lucide-react';
import { useApi, useLive } from '../../lib/hooks';
import { date, money } from '../../lib/format';
import { SETTLEMENT_STATUS } from '../../lib/labels';
import { Badge, Button, Card, Empty, Loading, PageHeader, Stat, Table, Td, Th } from '../../components/ui';

export default function PortalFinance() {
  const { data, reload } = useApi<any>('/portal/finance');
  useLive('settlement', () => reload());
  if (!data) return <Loading />;
  const s = data.summary;
  return (
    <div className="space-y-5">
      <PageHeader title="المستحقات والتسويات" subtitle="مبالغ التحصيل المستلمة من عملائك بعد خصم رسوم الشحن" />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat label="صافي مستحق لك" value={money(s.net_due)} icon={<Wallet className="size-5" />} tone="emerald" sub="سيُضمَّن في التسوية القادمة" />
        <Stat label="تحصيل تم استلامه" value={money(s.cod_due)} icon={<Landmark className="size-5" />} tone="sky" />
        <Stat label="رسوم شحن مستحقة" value={money(s.fees_due)} icon={<Receipt className="size-5" />} tone="rose" />
        <Stat label="قيد التحصيل" value={money(s.cod_pending)} icon={<Clock className="size-5" />} tone="amber" sub="شحنات لم تُسلَّم بعد" />
      </div>
      <Card title="كشوف التسوية" subtitle={`إجمالي ما تم تحويله: ${money(s.cod_settled)}`} padded={false}>
        {!data.settlements.length ? <Empty title="لا توجد تسويات بعد" /> : (
          <Table>
            <thead><tr><Th>الكشف</Th><Th>الفترة</Th><Th>الشحنات</Th><Th>التحصيل</Th><Th>الرسوم</Th><Th>الصافي</Th><Th>الحالة</Th><Th></Th></tr></thead>
            <tbody>{data.settlements.map((st: any) => (
              <tr key={st.id}>
                <Td className="ltr num font-semibold">{st.code}</Td>
                <Td className="text-xs">{date(st.period_from)} – {date(st.period_to)}</Td>
                <Td>{st.shipments_count}</Td><Td className="num">{money(st.cod_total)}</Td><Td className="num text-rose-600">−{money(st.fees_total)}</Td>
                <Td className="num font-bold">{money(st.net_amount)}</Td>
                <Td><Badge tone={SETTLEMENT_STATUS[st.status][1]} dot>{SETTLEMENT_STATUS[st.status][0]}</Badge>{st.payment_ref && <div className="ltr text-[11px] text-slate-400">{st.payment_ref}</div>}</Td>
                <Td><Button size="sm" variant="ghost" icon={<Printer className="size-3.5" />} onClick={() => window.open(`/print/settlement/${st.id}`, '_blank')}>الكشف</Button></Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
