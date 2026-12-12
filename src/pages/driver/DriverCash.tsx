import { HandCoins, Wallet } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { post } from '../../lib/api';
import { ago, dateTime, money } from '../../lib/format';
import { HANDOVER_STATUS } from '../../lib/labels';
import { Badge, Button, Card, Empty, Loading, useAction, useToast } from '../../components/ui';

export default function DriverCash() {
  const { data, reload } = useApi<any>('/driver/cash');
  const { run, busy } = useAction();
  const { confirm } = useToast();
  if (!data) return <Loading />;
  const unsubmitted = data.shipments.filter((s: any) => !s.cash_handover_id);
  const pending = data.shipments.filter((s: any) => s.cash_handover_id);
  const total = unsubmitted.reduce((a: number, s: any) => a + Number(s.cod_amount), 0);
  const pendingTotal = pending.reduce((a: number, s: any) => a + Number(s.cod_amount), 0);
  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-gradient-to-l from-amber-500 to-orange-500 p-5 text-white shadow-lg">
        <p className="flex items-center gap-2 text-sm text-amber-50"><Wallet className="size-4" />النقد بحوزتك (غير مورّد)</p>
        <p className="num mt-1 text-3xl font-bold">{money(total)}</p>
        <p className="mt-1 text-xs text-amber-50">{unsubmitted.length} شحنة{pendingTotal > 0 && ` • ${money(pendingTotal)} بانتظار تأكيد المحاسب`}</p>
        <Button variant="dark" className="mt-4 w-full" icon={<HandCoins className="size-4" />} disabled={!unsubmitted.length} loading={busy} onClick={async () => {
          if (await confirm({ title: `توريد ${money(total)}؟`, body: 'سلّم المبلغ للمحاسب في الفرع، وسيتم تأكيده من النظام.' })) { if (await run(() => post('/driver/cash/handover'), 'تم إرسال طلب التوريد')) reload(); }
        }}>طلب توريد للخزينة</Button>
      </div>
      <Card title="تفاصيل المبالغ" padded={false}>
        {!data.shipments.length ? <Empty title="لا توجد مبالغ بحوزتك" /> : (
          <ul className="divide-y divide-slate-50">
            {data.shipments.map((s: any) => (
              <li key={s.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div><p className="font-medium">{s.recipient_name}</p><p className="ltr num text-right text-xs text-slate-400">{s.tracking_no} • {ago(s.cod_collected_at)}</p></div>
                <div className="text-left"><p className="num font-bold">{money(s.cod_amount)}</p>{s.cash_handover_id && <Badge tone="amber">قيد التأكيد</Badge>}</div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="سجل التوريدات" padded={false}>
        {!data.handovers.length ? <Empty title="لا توجد توريدات" /> : (
          <ul className="divide-y divide-slate-50">
            {data.handovers.map((h: any) => (
              <li key={h.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div><p className="ltr num text-right font-medium">{h.code}</p><p className="text-xs text-slate-400">{dateTime(h.created_at)} • {h.shipments_count} شحنة</p></div>
                <div className="text-left"><p className="num font-bold">{money(h.amount)}</p><Badge tone={HANDOVER_STATUS[h.status][1]}>{HANDOVER_STATUS[h.status][0]}</Badge></div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
