import { useEffect, useState } from 'react';
import { Bike, Car, Plus, Trash2, Truck, Wrench } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { del, patch, post } from '../../lib/api';
import { ago, date, num } from '../../lib/format';
import { VEHICLE_TYPES } from '../../../shared/domain';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Table, Td, Th, useAction, useToast } from '../../components/ui';

const STATUS: Record<string, [string, string]> = { active: ['في الخدمة', 'emerald'], maintenance: ['في الصيانة', 'amber'], inactive: ['متوقفة', 'slate'] };
const soon = (d?: string | null) => d && new Date(d).getTime() - Date.now() < 30 * 86400000;

export default function Vehicles() {
  const { can } = useAuth();
  const { data, error, loading, reload } = useApi<any[]>('/fleet/vehicles');
  const [edit, setEdit] = useState<any>(null);
  const { run } = useAction();
  const { confirm } = useToast();
  const alerts = (data || []).filter((v) => soon(v.insurance_expiry) || soon(v.license_expiry));
  return (
    <div className="space-y-5">
      <PageHeader title="المركبات" subtitle={data ? `${data.length} مركبة • ${data.filter((v) => v.status === 'maintenance').length} في الصيانة` : ' '} actions={can('fleet.manage') && <Button icon={<Plus className="size-4" />} onClick={() => setEdit({})}>إضافة مركبة</Button>} />
      {alerts.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          <p className="mb-1 flex items-center gap-2 font-semibold"><Wrench className="size-4" />وثائق تنتهي خلال 30 يوماً</p>
          {alerts.map((v) => <p key={v.id}>• {v.plate}: {soon(v.insurance_expiry) && `التأمين ${date(v.insurance_expiry)} `}{soon(v.license_expiry) && `رخصة السير ${date(v.license_expiry)}`}</p>)}
        </div>
      )}
      <Card padded={false}>
        {error ? <div className="p-4"><ErrorBox error={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : !data?.length ? <Empty title="لا توجد مركبات" /> : (
          <Table>
            <thead><tr><Th>اللوحة</Th><Th>النوع</Th><Th>الفرع</Th><Th>المندوب</Th><Th>السعة</Th><Th>العداد</Th><Th>جهاز GPS</Th><Th>التأمين</Th><Th>الحالة</Th><Th></Th></tr></thead>
            <tbody>
              {data.map((v) => {
                const VI = v.type === 'motorcycle' ? Bike : v.type === 'car' ? Car : Truck;
                return (
                  <tr key={v.id} className="hover:bg-slate-50">
                    <Td><span className="font-semibold">{v.plate}</span><div className="text-xs text-slate-400">{v.model} {v.year} {v.color && `• ${v.color}`}</div></Td>
                    <Td><span className="flex items-center gap-1.5"><VI className="size-4 text-slate-400" />{VEHICLE_TYPES[v.type as keyof typeof VEHICLE_TYPES]}</span></Td>
                    <Td>{v.branch_name || '—'}</Td>
                    <Td>{v.driver_name || <span className="text-slate-300">غير مسندة</span>}</Td>
                    <Td className="num">{num(v.capacity_kg)} كجم</Td>
                    <Td className="num">{num(v.odometer_km)} كم</Td>
                    <Td>{v.device_imei ? <span className="text-xs"><span className="ltr num">{v.device_imei}</span><div className="text-slate-400">{ago(v.last_seen_at)}</div></span> : '—'}</Td>
                    <Td className={soon(v.insurance_expiry) ? 'font-semibold text-rose-600' : ''}>{date(v.insurance_expiry)}</Td>
                    <Td><Badge tone={STATUS[v.status][1]} dot>{STATUS[v.status][0]}</Badge></Td>
                    <Td>{can('fleet.manage') && <div className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => setEdit(v)}>تعديل</Button><Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5 text-rose-500" />} onClick={async () => { if (await confirm({ title: `حذف المركبة ${v.plate}؟`, danger: true })) { if (await run(() => del(`/fleet/vehicles/${v.id}`), 'تم الحذف')) reload(); } }} /></div>}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      <VehicleModal v={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />
    </div>
  );
}

function VehicleModal({ v, onClose, onDone }: { v: any; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState<Record<string, any>>({});
  const { data: branches } = useApi<any[]>(v ? '/network/branches' : null);
  const { run, busy } = useAction();
  useEffect(() => { if (v) setF({ type: 'van', status: 'active', capacity_kg: 500, odometer_km: 0, ...v }); }, [v]);
  const set = (k: string, val: any) => setF((x) => ({ ...x, [k]: val }));
  const inp = (k: string, label: string, type = 'text', extra: any = {}) => <Field label={label}><Input type={type} value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} {...extra} /></Field>;
  return (
    <Modal open={!!v} onClose={onClose} size="lg" title={v?.id ? `تعديل ${v.plate}` : 'إضافة مركبة'} footer={<Button loading={busy} onClick={async () => {
      const body: Record<string, any> = { ...f, branch_id: f.branch_id ? Number(f.branch_id) : null };
      for (const k of ['insurance_expiry', 'license_expiry', 'last_service_at', 'device_imei']) if (!body[k]) body[k] = null;
      if (await run(() => (v.id ? patch(`/fleet/vehicles/${v.id}`, body) : post('/fleet/vehicles', body)), 'تم الحفظ')) onDone();
    }}>حفظ</Button>}>
      <div className="grid gap-4 sm:grid-cols-3">
        {inp('plate', 'رقم اللوحة')}
        <Field label="النوع"><Select value={f.type} onChange={(e) => set('type', e.target.value)}>{Object.entries(VEHICLE_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="الحالة"><Select value={f.status} onChange={(e) => set('status', e.target.value)}>{Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l[0]}</option>)}</Select></Field>
        {inp('model', 'الطراز')}
        {inp('year', 'سنة الصنع', 'number')}
        {inp('color', 'اللون')}
        {inp('capacity_kg', 'السعة (كجم)', 'number')}
        {inp('odometer_km', 'العداد (كم)', 'number')}
        <Field label="الفرع"><Select value={f.branch_id || ''} onChange={(e) => set('branch_id', e.target.value)}><option value="">—</option>{branches?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
        {inp('device_imei', 'IMEI جهاز التتبع', 'text', { dir: 'ltr' })}
        {inp('insurance_expiry', 'انتهاء التأمين', 'date')}
        {inp('license_expiry', 'انتهاء رخصة السير', 'date')}
        {inp('last_service_at', 'آخر صيانة', 'date')}
      </div>
    </Modal>
  );
}
