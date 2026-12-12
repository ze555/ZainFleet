import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, PackagePlus, Printer, Search } from 'lucide-react';
import { useApi, useDebounced, useLive } from '../../lib/hooks';
import { download, qs } from '../../lib/api';
import { ago, date, money } from '../../lib/format';
import { COD_STATUS } from '../../../shared/domain';
import { Button, Card, Empty, ErrorBox, Input, Loading, PageHeader, Pagination, StatusBadge, Table, Tabs, Td, Th, cx } from '../../components/ui';

const TABS = [
  { value: '', label: 'الكل' },
  { value: 'created,pickup_assigned', label: 'بانتظار الاستلام' },
  { value: 'picked_up,at_hub,in_transit,out_for_delivery,failed_attempt,on_hold', label: 'قيد التوصيل' },
  { value: 'delivered', label: 'تم التسليم' },
  { value: 'returning,returned', label: 'مرتجعة' },
  { value: 'cancelled', label: 'ملغاة' },
];

export default function PortalShipments() {
  const nav = useNavigate();
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const dq = useDebounced(q);
  const filters = { status, q: dq, from, to };
  const { data, error, loading, reload } = useApi<any>(`/portal/shipments${qs({ ...filters, page, size: 25 })}`);
  useLive('shipment', () => reload());
  const rows: any[] = data?.rows || [];
  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  return (
    <div className="space-y-5">
      <PageHeader title="شحناتي" subtitle={data ? `${data.total} شحنة • تحصيل ${money(data.sums.cod)}` : ' '} actions={<>
        <Button variant="secondary" icon={<Download className="size-4" />} onClick={() => download(`/portal/shipments${qs({ ...filters, format: 'csv' })}`, 'my-shipments.csv')}>تصدير</Button>
        <Button icon={<PackagePlus className="size-4" />} to="/portal/shipments/new">شحنة جديدة</Button>
      </>} />
      <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} items={TABS} />
      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <div className="w-full min-w-0 sm:min-w-60 sm:flex-1"><Input icon={<Search className="size-4" />} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="رقم التتبع، رقم الطلب، اسم أو جوال المستلم" /></div>
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            <Input type="date" className="sm:w-40" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="من تاريخ" />
            <Input type="date" className="sm:w-40" value={to} onChange={(e) => setTo(e.target.value)} aria-label="إلى تاريخ" />
          </div>
          {selected.size > 0 && <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.open(`/print/labels?ids=${[...selected].join(',')}`, '_blank')}>طباعة {selected.size} ملصق</Button>}
        </div>
        {error ? <div className="p-4"><ErrorBox error={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : !rows.length ? <Empty title="لا توجد شحنات" /> : (
          <>
            <ul className="divide-y divide-slate-100 md:hidden">
              {rows.map((s) => (
                <li key={s.id} className={cx('flex gap-3 px-4 py-3.5 active:bg-slate-50', selected.has(s.id) && 'bg-brand-50/50')} onClick={() => nav(`/portal/shipments/${s.id}`)}>
                  <input type="checkbox" className="mt-1 size-4 shrink-0 accent-brand-600" checked={selected.has(s.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(s.id)} aria-label="تحديد" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="ltr num text-sm font-semibold text-brand-700">{s.tracking_no}</span>
                      <StatusBadge status={s.status} size="sm" />
                    </div>
                    <div className="mt-1 truncate text-sm font-medium text-slate-800">{s.recipient_name} <span className="font-normal text-slate-400">• {s.recipient_city}</span></div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      {s.reference && <span>{s.reference}</span>}
                      <span>{s.cod_amount > 0 ? <>تحصيل <span className="num font-semibold text-slate-800">{money(s.cod_amount)}</span></> : 'مدفوع'}</span>
                      <span>رسوم <span className="num">{money(s.total_fee)}</span></span>
                      <span>{date(s.expected_delivery)}</span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <Table className="hidden md:block">
              <thead><tr><Th className="w-10"><input type="checkbox" className="size-4 accent-brand-600" checked={rows.every((r) => selected.has(r.id))} onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></Th><Th>رقم التتبع</Th><Th>المستلم</Th><Th>المدينة</Th><Th>الحالة</Th><Th>التحصيل</Th><Th>الرسوم</Th><Th>التسليم المتوقع</Th><Th>آخر تحديث</Th></tr></thead>
              <tbody>{rows.map((s) => (
                <tr key={s.id} className={cx('cursor-pointer hover:bg-slate-50', selected.has(s.id) && 'bg-brand-50/50')} onClick={() => nav(`/portal/shipments/${s.id}`)}>
                  <Td><input type="checkbox" className="size-4 accent-brand-600" checked={selected.has(s.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(s.id)} /></Td>
                  <Td><span className="ltr num font-semibold text-brand-700">{s.tracking_no}</span>{s.reference && <div className="text-xs text-slate-400">{s.reference}</div>}</Td>
                  <Td>{s.recipient_name}<div className="ltr text-right text-xs text-slate-400">{s.recipient_phone}</div></Td>
                  <Td>{s.recipient_city}</Td>
                  <Td><StatusBadge status={s.status} size="sm" /></Td>
                  <Td>{s.cod_amount > 0 ? <><span className="num font-semibold">{money(s.cod_amount)}</span><div className="text-[11px] text-slate-400">{COD_STATUS[s.cod_status as keyof typeof COD_STATUS]}</div></> : '—'}</Td>
                  <Td className="num">{money(s.total_fee)}</Td>
                  <Td>{date(s.expected_delivery)}</Td>
                  <Td className="text-xs text-slate-500">{ago(s.updated_at)}</Td>
                </tr>
              ))}</tbody>
            </Table>
            <Pagination page={page} size={25} total={data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}
