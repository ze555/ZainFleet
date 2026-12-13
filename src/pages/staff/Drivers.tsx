import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bike, Car, Plus, Search, Star, Truck, UserX } from 'lucide-react';
import { useApi, useLive } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { patch, post } from '../../lib/api';
import { ago, money } from '../../lib/format';
import { DRIVER_STATUS } from '../../../shared/domain';
import { Avatar, Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Table, Td, Th, useAction } from '../../components/ui';

export const DRIVER_TONE: Record<string, string> = { available: 'emerald', on_route: 'sky', on_break: 'amber', offline: 'slate' };

export default function Drivers() {
  const nav = useNavigate();
  const { can } = useAuth();
  const { data, error, loading, reload } = useApi<any[]>('/fleet/drivers');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [edit, setEdit] = useState<any>(null);
  useLive('driver', () => reload());
  const rows = (data || []).filter((d) => (!q || d.name.includes(q) || (d.phone || '').includes(q) || (d.plate || '').includes(q)) && (!status || d.status === status));
  return (
    <div className="space-y-5">
      <PageHeader title="المندوبون" subtitle={data ? `${data.filter((d) => d.active).length} مندوب نشط` : ' '} actions={can('fleet.manage') && <Button icon={<Plus className="size-4" />} onClick={() => setEdit({})}>إضافة مندوب</Button>} />
      <Card padded={false}>
        <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <div className="w-64"><Input icon={<Search className="size-4" />} value={q} onChange={(e) => setQ(e.target.value)} placeholder="الاسم، الهاتف، اللوحة" /></div>
          <Select className="min-w-0 flex-1 sm:w-40 sm:flex-none" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">كل الحالات</option>
            {Object.entries(DRIVER_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </div>
        {error ? <div className="p-4"><ErrorBox error={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : !rows.length ? <Empty title="لا يوجد مندوبون" /> : (
          <Table>
            <thead><tr><Th>المندوب</Th><Th>الفرع</Th><Th>المركبة</Th><Th>الحالة</Th><Th>نشطة</Th><Th>تسليمات الشهر</Th><Th>التقييم</Th><Th>عهدة نقدية</Th><Th>آخر ظهور</Th></tr></thead>
            <tbody>
              {rows.map((d) => {
                const VI = d.vehicle_type === 'motorcycle' ? Bike : d.vehicle_type === 'car' ? Car : Truck;
                return (
                  <tr key={d.id} className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/app/drivers/${d.id}`)}>
                    <Td><div className="flex items-center gap-3"><Avatar name={d.name} className="size-9" /><div><p className="font-medium text-slate-800">{d.name} {!d.active && <UserX className="inline size-3.5 text-rose-500" />}</p><p className="ltr text-right text-xs text-slate-400">{d.phone}</p></div></div></Td>
                    <Td>{d.branch_name || '—'}</Td>
                    <Td>{d.plate ? <span className="flex items-center gap-1.5"><VI className="size-4 text-slate-400" />{d.plate}</span> : '—'}</Td>
                    <Td><Badge tone={DRIVER_TONE[d.status]} dot>{DRIVER_STATUS[d.status as keyof typeof DRIVER_STATUS]}</Badge></Td>
                    <Td className="num">{d.active_count}</Td>
                    <Td className="num font-semibold">{d.delivered_month}</Td>
                    <Td>{d.rating ? <span className="flex items-center gap-1"><Star className="size-3.5 fill-amber-400 text-amber-400" />{Number(d.rating).toFixed(1)}</span> : '—'}</Td>
                    <Td className={d.cash_on_hand > 0 ? 'num font-semibold text-amber-700' : 'num text-slate-400'}>{money(d.cash_on_hand)}</Td>
                    <Td className="text-xs text-slate-500">{ago(d.last_seen_at)}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      <DriverFormModal driver={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />
    </div>
  );
}

export function DriverFormModal({ driver, onClose, onDone }: { driver: any; onClose: () => void; onDone: (id?: number) => void }) {
  const isNew = driver && !driver.id;
  const [f, setF] = useState<Record<string, any>>({});
  const { data: branches } = useApi<any[]>(driver ? '/network/branches' : null);
  const { data: vehicles } = useApi<any[]>(driver ? '/fleet/vehicles' : null);
  const { run, busy } = useAction();
  useEffect(() => {
    if (driver) setF({ name: driver.name || '', phone: driver.phone || '', email: driver.email || '', password: '', branch_id: driver.branch_id || '', vehicle_id: driver.vehicle_id || '', employee_no: driver.employee_no || '', national_id: driver.national_id || '', license_no: driver.license_no || '', license_expiry: driver.license_expiry || '', commission_per_delivery: driver.commission_per_delivery ?? 0, active: driver.active ?? true });
  }, [driver]);
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    const body = { ...f, branch_id: f.branch_id ? Number(f.branch_id) : null, vehicle_id: f.vehicle_id ? Number(f.vehicle_id) : null, password: f.password || undefined, license_expiry: f.license_expiry || null };
    const r = await run(() => (isNew ? post('/fleet/drivers', body) : patch(`/fleet/drivers/${driver.id}`, body)), isNew ? 'تمت إضافة المندوب' : 'تم الحفظ');
    if (r) onDone(r.id);
  };
  return (
    <Modal open={!!driver} onClose={onClose} size="lg" title={isNew ? 'إضافة مندوب' : `تعديل ${driver?.name || ''}`} footer={<Button loading={busy} onClick={save}>حفظ</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="الاسم الكامل" required><Input value={f.name || ''} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="الهاتف"><Input dir="ltr" value={f.phone || ''} onChange={(e) => set('phone', e.target.value)} /></Field>
        {isNew && <Field label="البريد (اسم الدخول)" required><Input dir="ltr" value={f.email || ''} onChange={(e) => set('email', e.target.value)} /></Field>}
        <Field label={isNew ? 'كلمة المرور' : 'كلمة مرور جديدة'} required={isNew} hint={isNew ? '6 أحرف على الأقل' : 'اتركها فارغة لعدم التغيير'}><Input type="text" dir="ltr" value={f.password || ''} onChange={(e) => set('password', e.target.value)} /></Field>
        <Field label="الفرع">
          <Select value={f.branch_id || ''} onChange={(e) => set('branch_id', e.target.value)}>
            <option value="">—</option>
            {branches?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        </Field>
        <Field label="المركبة">
          <Select value={f.vehicle_id || ''} onChange={(e) => set('vehicle_id', e.target.value)}>
            <option value="">بدون</option>
            {vehicles?.map((v) => <option key={v.id} value={v.id} disabled={!!v.driver_id && v.driver_id !== driver?.id}>{v.plate} — {v.model || v.type}{v.driver_name && v.driver_id !== driver?.id ? ` (مع ${v.driver_name})` : ''}</option>)}
          </Select>
        </Field>
        <Field label="الرقم الوظيفي"><Input value={f.employee_no || ''} onChange={(e) => set('employee_no', e.target.value)} /></Field>
        <Field label="الرقم الوطني / رقم الجواز"><Input value={f.national_id || ''} onChange={(e) => set('national_id', e.target.value)} /></Field>
        <Field label="رقم الرخصة"><Input value={f.license_no || ''} onChange={(e) => set('license_no', e.target.value)} /></Field>
        <Field label="انتهاء الرخصة"><Input type="date" value={f.license_expiry || ''} onChange={(e) => set('license_expiry', e.target.value)} /></Field>
        <Field label="عمولة لكل تسليم"><Input type="number" min="0" value={f.commission_per_delivery} onChange={(e) => set('commission_per_delivery', Number(e.target.value))} /></Field>
        {!isNew && (
          <Field label="حالة الحساب">
            <Select value={f.active ? '1' : '0'} onChange={(e) => set('active', e.target.value === '1')}>
              <option value="1">نشط</option>
              <option value="0">موقوف</option>
            </Select>
          </Field>
        )}
      </div>
    </Modal>
  );
}
