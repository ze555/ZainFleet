import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { patch, post } from '../../lib/api';
import { money } from '../../lib/format';
import { Badge, Button, Card, ErrorBox, Loading, Modal, PageHeader, Table, Td, Th, useAction } from '../../components/ui';
import FormGrid from '../../components/FormGrid';

export default function Zones() {
  const { can } = useAuth();
  const { data, error, loading, reload } = useApi<any[]>('/network/zones');
  const [edit, setEdit] = useState<any>(null);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !data) return <Loading />;
  return (
    <div className="space-y-5">
      <PageHeader title="مناطق التغطية والتسعير" subtitle="أسعار الشحن ومدة التوصيل لكل مدينة / منطقة — تُطبّق تلقائياً على الشحنات الجديدة" actions={can('network.manage') && <Button icon={<Plus className="size-4" />} onClick={() => setEdit({})}>منطقة جديدة</Button>} />
      <Card padded={false}>
        <Table>
          <thead><tr><Th>المنطقة</Th><Th>الفرع المسؤول</Th><Th>السعر الأساسي</Th><Th>الوزن المشمول</Th><Th>كل كجم إضافي</Th><Th>سريع +</Th><Th>نفس اليوم +</Th><Th>رسوم التحصيل</Th><Th>مدة التوصيل</Th><Th>شحنات مفتوحة</Th><Th></Th></tr></thead>
          <tbody>
            {data.map((z) => (
              <tr key={z.id} className={z.active ? 'hover:bg-slate-50' : 'opacity-50'}>
                <Td><span className="font-semibold">{z.name}</span><div className="text-xs text-slate-400">{z.code} • {z.region}</div></Td>
                <Td>{z.branch_name || '—'}</Td>
                <Td className="num font-semibold">{money(z.base_price)}</Td>
                <Td className="num">{z.included_kg} كجم</Td>
                <Td className="num">{money(z.per_kg)}</Td>
                <Td className="num">{money(z.express_extra)}</Td>
                <Td className="num">{Number(z.same_day_extra) > 0 ? money(z.same_day_extra) : '—'}</Td>
                <Td className="num">{z.cod_fee_pct}% (أدنى {money(z.cod_fee_min)})</Td>
                <Td>{z.sla_days === 0 ? 'نفس اليوم' : `${z.sla_days} يوم`}</Td>
                <Td><Badge tone={z.open_shipments ? 'sky' : 'slate'}>{z.open_shipments}</Badge></Td>
                <Td>{can('network.manage') && <Button size="sm" variant="ghost" onClick={() => setEdit(z)}>تعديل</Button>}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
      <ZoneModal z={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />
    </div>
  );
}

function ZoneModal({ z, onClose, onDone }: { z: any; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState<Record<string, any>>({});
  const { data: branches } = useApi<any[]>(z ? '/network/branches' : null);
  const { run, busy } = useAction();
  useEffect(() => { if (z) setF({ active: true, base_price: 25, included_kg: 3, per_kg: 3, express_extra: 15, same_day_extra: 0, cod_fee_pct: 1.5, cod_fee_min: 5, sla_days: 2, ...z }); }, [z]);
  return (
    <Modal open={!!z} onClose={onClose} size="lg" title={z?.id ? `تعديل ${z.name}` : 'منطقة جديدة'} footer={<Button loading={busy} onClick={async () => { const body = { ...f, branch_id: f.branch_id ? Number(f.branch_id) : null }; if (await run(() => (z.id ? patch(`/network/zones/${z.id}`, body) : post('/network/zones', body)), 'تم الحفظ')) onDone(); }}>حفظ</Button>}>
      <FormGrid cols={3} value={f} onChange={(k, v) => setF((x) => ({ ...x, [k]: v }))} fields={[
        { k: 'code', label: 'الرمز', required: true, dir: 'ltr' },
        { k: 'name', label: 'الاسم (يظهر للعملاء)', required: true },
        { k: 'region', label: 'المنطقة الإدارية' },
        { k: 'branch_id', label: 'الفرع المسؤول', type: 'select', options: [['', '—'], ...((branches || []).map((b) => [b.id, b.name]) as [number, string][])] },
        { k: 'base_price', label: 'السعر الأساسي', type: 'number', required: true },
        { k: 'included_kg', label: 'الوزن المشمول (كجم)', type: 'number' },
        { k: 'per_kg', label: 'سعر الكجم الإضافي', type: 'number' },
        { k: 'express_extra', label: 'إضافة الخدمة السريعة', type: 'number' },
        { k: 'same_day_extra', label: 'إضافة نفس اليوم', type: 'number', hint: '0 = غير متاحة' },
        { k: 'cod_fee_pct', label: 'رسوم التحصيل %', type: 'number' },
        { k: 'cod_fee_min', label: 'الحد الأدنى لرسوم التحصيل', type: 'number' },
        { k: 'sla_days', label: 'مدة التوصيل (أيام عمل)', type: 'number' },
        { k: 'lat', label: 'خط العرض (المركز)', type: 'number' },
        { k: 'lng', label: 'خط الطول (المركز)', type: 'number' },
        { k: 'active', label: 'منطقة مفعّلة', type: 'toggle' },
      ]} />
    </Modal>
  );
}
