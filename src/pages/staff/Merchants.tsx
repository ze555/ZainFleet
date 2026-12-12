import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { useApi, useDebounced } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { patch, post, qs } from '../../lib/api';
import { money, num } from '../../lib/format';
import { Avatar, Badge, Button, Card, Empty, ErrorBox, Input, Loading, Modal, PageHeader, Table, Td, Th, useAction } from '../../components/ui';
import FormGrid, { type FieldDef } from '../../components/FormGrid';

export const CYCLES: Record<string, string> = { daily: 'يومي', weekly: 'أسبوعي', biweekly: 'كل أسبوعين', monthly: 'شهري' };

export default function Merchants() {
  const nav = useNavigate();
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const { data, error, loading, reload } = useApi<any[]>(`/merchants${qs({ q: dq })}`);
  const [edit, setEdit] = useState<any>(null);
  return (
    <div className="space-y-5">
      <PageHeader title="العملاء والمتاجر" subtitle="العملاء المتعاقدون، شروط التسوية، وبوابات الدخول" actions={can('merchants.manage') && <Button icon={<Plus className="size-4" />} onClick={() => setEdit({})}>عميل جديد</Button>} />
      <Card padded={false}>
        <div className="border-b border-slate-100 p-3"><div className="w-72"><Input icon={<Search className="size-4" />} value={q} onChange={(e) => setQ(e.target.value)} placeholder="الاسم، الرمز، الهاتف" /></div></div>
        {error ? <div className="p-4"><ErrorBox error={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : !data?.length ? <Empty title="لا يوجد عملاء" /> : (
          <Table>
            <thead><tr><Th>العميل</Th><Th>المدينة</Th><Th>شحنات الشهر</Th><Th>الإجمالي</Th><Th>نسبة التسليم</Th><Th>مستحق التحصيل</Th><Th>الإيراد</Th><Th>التسوية</Th><Th>الحالة</Th></tr></thead>
            <tbody>
              {data.map((m) => (
                <tr key={m.id} className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/app/merchants/${m.id}`)}>
                  <Td><div className="flex items-center gap-3"><Avatar name={m.name} tone="amber" className="size-9" /><div><p className="font-medium text-slate-800">{m.name}</p><p className="text-xs text-slate-400">{m.code} • {m.contact_name}</p></div></div></Td>
                  <Td>{m.city}</Td>
                  <Td className="num font-semibold">{num(m.month_shipments)}</Td>
                  <Td className="num">{num(m.shipments)}</Td>
                  <Td className="num">{m.shipments ? `${Math.round((m.delivered / m.shipments) * 100)}%` : '—'}</Td>
                  <Td className="num text-amber-700">{money(m.cod_due)}</Td>
                  <Td className="num">{money(m.revenue)}</Td>
                  <Td>{CYCLES[m.settlement_cycle]}{m.discount_pct > 0 && <div className="text-xs text-emerald-600">خصم {m.discount_pct}%</div>}</Td>
                  <Td><Badge tone={m.status === 'active' ? 'emerald' : 'rose'} dot>{m.status === 'active' ? 'نشط' : 'موقوف'}</Badge></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <MerchantModal m={edit} onClose={() => setEdit(null)} onDone={(r) => { setEdit(null); if (r?.id && !edit?.id) nav(`/app/merchants/${r.id}`); else reload(); }} />
    </div>
  );
}

export function MerchantModal({ m, onClose, onDone }: { m: any; onClose: () => void; onDone: (r: any) => void }) {
  const [f, setF] = useState<Record<string, any>>({});
  const { run, busy } = useAction();
  useEffect(() => { if (m) setF({ settlement_cycle: 'weekly', status: 'active', discount_pct: 0, ...m }); }, [m]);
  const isNew = m && !m.id;
  const fields: FieldDef[] = [
    { k: 'name', label: 'اسم العميل / المتجر', required: true },
    { k: 'contact_name', label: 'الشخص المسؤول' },
    { k: 'phone', label: 'الهاتف', required: true, dir: 'ltr' },
    { k: 'email', label: 'البريد', dir: 'ltr' },
    { k: 'city', label: 'المدينة' },
    { k: 'address', label: 'عنوان الاستلام' },
    { k: 'discount_pct', label: 'خصم على الشحن %', type: 'number' },
    { k: 'settlement_cycle', label: 'دورة التسوية', type: 'select', options: Object.entries(CYCLES) },
    { k: 'bank_name', label: 'البنك' },
    { k: 'iban', label: 'IBAN', dir: 'ltr' },
    { k: 'lat', label: 'خط العرض', type: 'number' },
    { k: 'lng', label: 'خط الطول', type: 'number' },
    { k: 'status', label: 'الحالة', type: 'select', options: [['active', 'نشط'], ['suspended', 'موقوف']] },
    { k: 'notes', label: 'ملاحظات' },
    ...(isNew ? ([{ k: 'login_email', label: 'بريد دخول البوابة (اختياري)', dir: 'ltr' }, { k: 'login_password', label: 'كلمة مرور البوابة' }] as FieldDef[]) : []),
  ];
  return (
    <Modal open={!!m} onClose={onClose} size="lg" title={isNew ? 'عميل جديد' : `تعديل ${m?.name}`} footer={<Button loading={busy} onClick={async () => { const r = await run(() => (isNew ? post('/merchants', f) : patch(`/merchants/${m.id}`, f)), 'تم الحفظ'); if (r) onDone(r); }}>حفظ</Button>}>
      <FormGrid value={f} onChange={(k, v) => setF((x) => ({ ...x, [k]: v }))} fields={fields} />
    </Modal>
  );
}
