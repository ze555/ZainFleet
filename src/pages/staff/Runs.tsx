import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useApi, useLive } from '../../lib/hooks';
import { qs } from '../../lib/api';
import { dateTime, money } from '../../lib/format';
import { RUN_STATUS, RUN_TYPES } from '../../../shared/domain';
import { Badge, Button, Card, Empty, ErrorBox, Input, Loading, PageHeader, Progress, Select, Table, Tabs, Td, Th } from '../../components/ui';

export const RUN_TONE: Record<string, string> = { planned: 'slate', in_progress: 'sky', completed: 'emerald', cancelled: 'zinc' };
export const RUN_TYPE_TONE: Record<string, string> = { delivery: 'teal', pickup: 'violet', transfer: 'amber', return: 'orange' };

export default function Runs() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [status, setStatus] = useState(sp.get('status') || 'active');
  const [type, setType] = useState('');
  const [day, setDay] = useState('');
  const statusParam = status === 'active' ? 'planned,in_progress' : status === 'all' ? '' : status;
  const { data, error, loading, reload } = useApi<any[]>(`/dispatch/runs${qs({ status: statusParam, type, date: day })}`);
  useLive('run', () => reload());
  useLive('shipment', () => reload());
  return (
    <div className="space-y-5">
      <PageHeader title="الجولات" subtitle="متابعة جولات التوصيل والاستلام والنقل بين الفروع" actions={<Button to="/app/dispatch" icon={<Plus className="size-4" />}>جولة جديدة</Button>} />
      <div className="flex flex-wrap items-end gap-3">
        <Tabs value={status} onChange={setStatus} items={[{ value: 'active', label: 'النشطة' }, { value: 'planned', label: 'المخططة' }, { value: 'in_progress', label: 'قيد التنفيذ' }, { value: 'completed', label: 'المكتملة' }, { value: 'all', label: 'الكل' }]} />
        <div className="ms-auto flex gap-2">
          <Select className="min-w-0 flex-1 sm:w-40 sm:flex-none" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">كل الأنواع</option>
            {Object.entries(RUN_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Input type="date" className="min-w-0 flex-1 sm:w-40 sm:flex-none" value={day} onChange={(e) => setDay(e.target.value)} />
        </div>
      </div>
      <Card padded={false}>
        {error ? <div className="p-4"><ErrorBox error={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : !data?.length ? <Empty title="لا توجد جولات" /> : (
          <Table>
            <thead><tr><Th>الجولة</Th><Th>النوع</Th><Th>المندوب</Th><Th>الفرع</Th><Th>التقدم</Th><Th>التحصيل</Th><Th>الحالة</Th><Th>التوقيت</Th></tr></thead>
            <tbody>
              {data.map((r) => {
                const done = r.total ? ((r.total - r.pending) / r.total) * 100 : 0;
                return (
                  <tr key={r.id} className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/app/runs/${r.id}`)}>
                    <Td><span className="ltr num font-semibold text-brand-700">{r.code}</span></Td>
                    <Td><Badge tone={RUN_TYPE_TONE[r.type]}>{RUN_TYPES[r.type as keyof typeof RUN_TYPES]}</Badge></Td>
                    <Td>{r.driver_name}<div className="text-xs text-slate-400">{r.plate}</div></Td>
                    <Td>{r.branch_name}{r.to_branch_name && <div className="text-xs text-slate-400">← {r.to_branch_name}</div>}</Td>
                    <Td className="min-w-40">
                      <div className="mb-1 flex justify-between text-xs text-slate-500"><span>{r.total} شحنة</span><span>✔ {r.delivered}{r.failed ? ` • ✖ ${r.failed}` : ''}</span></div>
                      <Progress value={done} tone={r.status === 'completed' ? 'emerald' : 'brand'} />
                    </Td>
                    <Td className="num">{r.cod_total > 0 ? money(r.cod_total) : '—'}</Td>
                    <Td><Badge tone={RUN_TONE[r.status]} dot>{RUN_STATUS[r.status as keyof typeof RUN_STATUS]}</Badge></Td>
                    <Td className="text-xs text-slate-500">{r.started_at ? `بدأت ${dateTime(r.started_at)}` : `مخططة ${r.planned_date}`}{r.completed_at && <div>انتهت {dateTime(r.completed_at)}</div>}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
