import { useEffect, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { patch, post } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { ROLES, type Role } from '../../../shared/domain';
import { Avatar, Badge, Button, Card, ErrorBox, Input, Loading, Modal, PageHeader, Select, Table, Td, Th, useAction } from '../../components/ui';
import FormGrid, { type FieldDef } from '../../components/FormGrid';

const ROLE_TONE: Record<string, string> = { admin: 'rose', manager: 'violet', dispatcher: 'sky', warehouse: 'amber', accountant: 'emerald', support: 'teal', driver: 'slate', merchant: 'orange' };

export default function Users() {
  const { data, error, loading, reload } = useApi<any[]>('/admin/users');
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [edit, setEdit] = useState<any>(null);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !data) return <Loading />;
  const rows = data.filter((u) => (!role || u.role === role) && (!q || u.name.includes(q) || u.email.includes(q.toLowerCase())));
  return (
    <div className="space-y-5">
      <PageHeader title="المستخدمون والصلاحيات" subtitle={`${data.length} حساب`} actions={<Button icon={<Plus className="size-4" />} onClick={() => setEdit({})}>مستخدم جديد</Button>} />
      <Card padded={false}>
        <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <div className="w-64"><Input icon={<Search className="size-4" />} value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث" /></div>
          <Select className="min-w-0 flex-1 sm:w-44 sm:flex-none" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">كل الأدوار</option>
            {Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
        </div>
        <Table>
          <thead><tr><Th>المستخدم</Th><Th>الدور</Th><Th>الفرع / العميل</Th><Th>آخر دخول</Th><Th>الحالة</Th><Th></Th></tr></thead>
          <tbody>{rows.map((u) => (
            <tr key={u.id} className="hover:bg-slate-50">
              <Td><div className="flex items-center gap-3"><Avatar name={u.name} className="size-9" /><div><p className="font-medium">{u.name}</p><p className="ltr text-right text-xs text-slate-400">{u.email}</p></div></div></Td>
              <Td><Badge tone={ROLE_TONE[u.role]}>{ROLES[u.role as Role].label}</Badge></Td>
              <Td>{u.branch_name || u.merchant_name || '—'}</Td>
              <Td className="text-xs text-slate-500">{dateTime(u.last_login_at)}</Td>
              <Td><Badge tone={u.active ? 'emerald' : 'slate'} dot>{u.active ? 'نشط' : 'موقوف'}</Badge></Td>
              <Td><Button size="sm" variant="ghost" onClick={() => setEdit(u)}>تعديل</Button></Td>
            </tr>
          ))}</tbody>
        </Table>
      </Card>
      <UserModal u={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />
    </div>
  );
}

function UserModal({ u, onClose, onDone }: { u: any; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState<Record<string, any>>({});
  const { data: branches } = useApi<any[]>(u ? '/network/branches' : null);
  const { data: merchants } = useApi<any[]>(u ? '/merchants' : null);
  const { run, busy } = useAction();
  useEffect(() => { if (u) setF({ role: 'dispatcher', active: true, password: '', ...u, branch_id: u.branch_id ?? '', merchant_id: u.merchant_id ?? '' }); }, [u]);
  const isNew = u && !u.id;
  const roleOptions = Object.entries(ROLES).filter(([k]) => k !== 'driver' || !isNew).map(([k, v]) => [k, v.label] as [string, string]);
  const fields: FieldDef[] = [
    { k: 'name', label: 'الاسم', required: true },
    { k: 'phone', label: 'الهاتف', dir: 'ltr' },
    ...(isNew ? ([{ k: 'email', label: 'البريد (اسم الدخول)', required: true, dir: 'ltr' }] as FieldDef[]) : []),
    { k: 'password', label: isNew ? 'كلمة المرور' : 'كلمة مرور جديدة', hint: isNew ? '8 أحرف على الأقل' : 'اتركها فارغة لعدم التغيير', dir: 'ltr', required: isNew },
    { k: 'role', label: 'الدور', type: 'select', options: roleOptions },
    { k: 'branch_id', label: 'الفرع', type: 'select', options: [['', '— كل الفروع —'], ...((branches || []).map((b) => [b.id, b.name]) as [number, string][])] },
    ...(f.role === 'merchant' ? ([{ k: 'merchant_id', label: 'العميل', type: 'select', options: [['', '—'], ...((merchants || []).map((m) => [m.id, m.name]) as [number, string][])] }] as FieldDef[]) : []),
    ...(!isNew ? ([{ k: 'active', label: 'الحساب نشط', type: 'toggle' }] as FieldDef[]) : []),
  ];
  return (
    <Modal open={!!u} onClose={onClose} title={isNew ? 'مستخدم جديد' : `تعديل ${u?.name}`} footer={<Button loading={busy} onClick={async () => {
      const body = { ...f, branch_id: f.branch_id ? Number(f.branch_id) : null, merchant_id: f.merchant_id ? Number(f.merchant_id) : null, password: f.password || undefined };
      if (await run(() => (isNew ? post('/admin/users', body) : patch(`/admin/users/${u.id}`, body)), 'تم الحفظ')) onDone();
    }}>حفظ</Button>}>
      <FormGrid value={f} onChange={(k, v) => setF((x) => ({ ...x, [k]: v }))} fields={fields} />
      <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">الصلاحيات تُحدَّد حسب الدور. المندوبون يُضافون من شاشة «المندوبين»، ومستخدمو العملاء من صفحة العميل.</p>
    </Modal>
  );
}
