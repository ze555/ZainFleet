import { useState } from 'react';
import { Search } from 'lucide-react';
import { useApi, useDebounced } from '../../lib/hooks';
import { qs } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { Button, Card, Empty, Input, Loading, PageHeader, Table, Td, Th } from '../../components/ui';

export default function Audit() {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  const { data } = useApi<any[]>(`/admin/audit${qs({ q: dq, page, size: 50 })}`);
  return (
    <div className="space-y-5">
      <PageHeader title="سجل التدقيق" subtitle="كل العمليات الحساسة مسجلة بالمستخدم والوقت وعنوان IP" />
      <Card padded={false}>
        <div className="border-b border-slate-100 p-3"><div className="w-72"><Input icon={<Search className="size-4" />} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="الإجراء، المستخدم، المعرّف" /></div></div>
        {!data ? <Loading /> : !data.length ? <Empty /> : (
          <Table>
            <thead><tr><Th>الوقت</Th><Th>المستخدم</Th><Th>الإجراء</Th><Th>الكيان</Th><Th>التفاصيل</Th><Th>IP</Th></tr></thead>
            <tbody>{data.map((a) => (
              <tr key={a.id}>
                <Td className="whitespace-nowrap text-xs">{dateTime(a.created_at)}</Td><Td>{a.user_name || '—'}</Td>
                <Td><code className="ltr rounded bg-slate-100 px-1.5 py-0.5 text-xs">{a.action}</code></Td>
                <Td className="text-xs">{a.entity} {a.entity_id && `#${a.entity_id}`}</Td>
                <Td className="max-w-md truncate text-xs text-slate-500"><span className="ltr">{a.details ? JSON.stringify(a.details) : ''}</span></Td>
                <Td className="ltr text-xs text-slate-400">{a.ip}</Td>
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
