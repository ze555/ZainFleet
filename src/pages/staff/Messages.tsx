import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useApi, useDebounced } from '../../lib/hooks';
import { qs } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { Badge, Button, Card, Empty, Input, Loading, PageHeader, Table, Td, Th } from '../../components/ui';

const ST: Record<string, [string, string]> = { simulated: ['تجريبي', 'slate'], queued: ['بالانتظار', 'amber'], sent: ['أُرسلت', 'emerald'], failed: ['فشل', 'rose'] };

export default function Messages() {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  const { data } = useApi<any[]>(`/admin/messages${qs({ q: dq, page, size: 50 })}`);
  return (
    <div className="space-y-5">
      <PageHeader title="سجل الرسائل" subtitle="الرسائل النصية المرسلة للمستلمين (SMS / واتساب)" />
      <Card padded={false}>
        <div className="border-b border-slate-100 p-3"><div className="w-72"><Input icon={<Search className="size-4" />} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="الجوال أو رقم التتبع" /></div></div>
        {!data ? <Loading /> : !data.length ? <Empty /> : (
          <Table>
            <thead><tr><Th>الوقت</Th><Th>إلى</Th><Th>الشحنة</Th><Th>القالب</Th><Th>النص</Th><Th>الحالة</Th></tr></thead>
            <tbody>{data.map((m) => (
              <tr key={m.id}>
                <Td className="whitespace-nowrap text-xs">{dateTime(m.created_at)}</Td>
                <Td className="ltr num text-xs">{m.to_phone}</Td>
                <Td>{m.tracking_no ? <Link to={`/app/shipments/${m.shipment_id}`} className="ltr num text-xs text-brand-700 hover:underline">{m.tracking_no}</Link> : '—'}</Td>
                <Td className="text-xs">{m.template}</Td>
                <Td className="max-w-lg text-xs text-slate-600">{m.body}</Td>
                <Td><Badge tone={ST[m.status]?.[1] || 'slate'}>{ST[m.status]?.[0] || m.status}</Badge></Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
        <div className="flex justify-between p-3">
          <Button size="sm" variant="secondary" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>السابق</Button>
          <span className="text-sm text-slate-500">صفحة {page}</span>
          <Button size="sm" variant="secondary" disabled={(data?.length || 0) < 50} onClick={() => setPage((p) => p + 1)}>التالي</Button>
        </div>
      </Card>
    </div>
  );
}
