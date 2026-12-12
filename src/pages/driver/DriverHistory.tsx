import { Star } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { dateTime, money } from '../../lib/format';
import { Card, Empty, Loading, StatusBadge } from '../../components/ui';

export default function DriverHistory() {
  const { data } = useApi<any[]>('/driver/history');
  if (!data) return <Loading />;
  return (
    <Card title="آخر الشحنات المنجزة" padded={false}>
      {!data.length ? <Empty title="لا يوجد سجل بعد" /> : (
        <ul className="divide-y divide-slate-50">
          {data.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium">{s.recipient_name} <span className="text-xs text-slate-400">• {s.recipient_city}</span></p>
                <p className="ltr num text-right text-xs text-slate-400">{s.tracking_no} • {dateTime(s.delivered_at || s.updated_at)}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <StatusBadge status={s.status} size="sm" />
                <span className="flex items-center gap-2 text-xs">
                  {s.rating && <span className="flex items-center gap-0.5 text-amber-500"><Star className="size-3 fill-amber-400" />{s.rating}</span>}
                  {s.cod_amount > 0 && <span className="num text-slate-500">{money(s.cod_amount)}</span>}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
