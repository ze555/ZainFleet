import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Copy, KeyRound, Package, Pencil, Plus, RefreshCcw } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { post } from '../../lib/api';
import { date, dateTime, money } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, KV, Loading, Modal, PageHeader, Stat, Table, Td, Th, useAction, useToast } from '../../components/ui';
import { BarChart, SERIES } from '../../components/charts';
import { CYCLES, MerchantModal } from './Merchants';
import { SETTLEMENT_STATUS } from '../../lib/labels';

export default function MerchantDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const { toast, confirm } = useToast();
  const { data: m, error, loading, reload, setData } = useApi<any>(`/merchants/${id}`);
  const [edit, setEdit] = useState<any>(null);
  const [userOpen, setUserOpen] = useState(false);
  const [u, setU] = useState({ name: '', email: '', phone: '', password: '' });
  const { run, busy } = useAction();
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !m) return <Loading />;
  const st = m.stats;
  return (
    <div className="space-y-5">
      <PageHeader back="/app/merchants" title={<span className="flex items-center gap-3">{m.name}<Badge tone={m.status === 'active' ? 'emerald' : 'rose'} dot>{m.status === 'active' ? 'نشط' : 'موقوف'}</Badge></span>} subtitle={`${m.code} • عميل منذ ${date(m.created_at)}`}
        actions={<>
          <Button variant="secondary" icon={<Package className="size-4" />} to={`/app/shipments?merchant_id=${m.id}`}>الشحنات</Button>
          {can('merchants.manage') && <Button icon={<Pencil className="size-4" />} onClick={() => setEdit(m)}>تعديل</Button>}
        </>} />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <Stat label="إجمالي الشحنات" value={st.total} />
        <Stat label="تم التسليم" value={st.delivered} tone="emerald" sub={st.total ? `${Math.round((st.delivered / st.total) * 100)}%` : undefined} />
        <Stat label="مرتجعات" value={st.returned} tone="rose" />
        <Stat label="تحصيل مستحق للعميل" value={money(st.cod_due)} tone="amber" />
        <Stat label="إيراد الشحن" value={money(st.revenue)} tone="sky" />
      </div>
      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <Card title="الشحنات الشهرية" subtitle="آخر 6 أشهر">
          {m.monthly.length ? <BarChart data={m.monthly} xKey="month" series={[{ key: 'shipments', label: 'مُنشأة', color: SERIES[0] }, { key: 'delivered', label: 'مُسلّمة', color: SERIES[1] }]} /> : <Empty title="لا توجد بيانات" />}
        </Card>
        <Card title="بيانات التعاقد">
          <div className="space-y-2.5">
            <KV label="المسؤول">{m.contact_name || '—'}</KV>
            <KV label="الهاتف"><span className="ltr num">{m.phone}</span></KV>
            <KV label="البريد"><span className="ltr">{m.email || '—'}</span></KV>
            <KV label="العنوان">{m.city} — {m.address}</KV>
            <KV label="الخصم">{m.discount_pct}%</KV>
            <KV label="دورة التسوية">{CYCLES[m.settlement_cycle]}</KV>
            <KV label="الحساب البنكي">{m.bank_name} <span className="ltr num text-xs">{m.iban}</span></KV>
            {m.notes && <KV label="ملاحظات">{m.notes}</KV>}
            <KV label="مفتاح API">
              <span className="flex items-center gap-2">
                <KeyRound className="size-3.5 text-slate-400" /><code className="ltr truncate text-xs">{m.api_key?.slice(0, 14)}…</code>
                <button className="text-slate-400 hover:text-brand-600" onClick={() => { navigator.clipboard.writeText(m.api_key); toast('تم النسخ'); }}><Copy className="size-3.5" /></button>
                {can('merchants.manage') && <button className="text-slate-400 hover:text-rose-600" title="توليد مفتاح جديد" onClick={async () => { if (await confirm({ title: 'توليد مفتاح API جديد؟', body: 'سيتوقف المفتاح الحالي عن العمل فوراً.', danger: true })) { const r = await run(() => post(`/merchants/${m.id}/api-key`), 'تم توليد مفتاح جديد'); if (r) setData({ ...m, api_key: r.api_key }); } }}><RefreshCcw className="size-3.5" /></button>}
              </span>
            </KV>
          </div>
        </Card>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="التسويات" padded={false}>
          {!m.settlements.length ? <Empty title="لا توجد تسويات" /> : (
            <Table>
              <thead><tr><Th>الكشف</Th><Th>الفترة</Th><Th>الشحنات</Th><Th>الصافي</Th><Th>الحالة</Th></tr></thead>
              <tbody>{m.settlements.map((s: any) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <Td><Link to={`/print/settlement/${s.id}`} target="_blank" className="ltr num text-brand-700 hover:underline">{s.code}</Link></Td>
                  <Td className="text-xs">{date(s.period_from)} – {date(s.period_to)}</Td>
                  <Td>{s.shipments_count}</Td>
                  <Td className="num font-semibold">{money(s.net_amount)}</Td>
                  <Td><Badge tone={SETTLEMENT_STATUS[s.status]?.[1]}>{SETTLEMENT_STATUS[s.status]?.[0]}</Badge></Td>
                </tr>
              ))}</tbody>
            </Table>
          )}
        </Card>
        <Card title="مستخدمو البوابة" actions={can('merchants.manage') && <Button size="sm" variant="secondary" icon={<Plus className="size-3.5" />} onClick={() => setUserOpen(true)}>مستخدم</Button>} padded={false}>
          {!m.users.length ? <Empty title="لا يوجد مستخدمون" /> : (
            <Table>
              <thead><tr><Th>الاسم</Th><Th>البريد</Th><Th>آخر دخول</Th><Th>الحالة</Th></tr></thead>
              <tbody>{m.users.map((x: any) => (
                <tr key={x.id}><Td>{x.name}</Td><Td className="ltr text-right text-xs">{x.email}</Td><Td className="text-xs">{dateTime(x.last_login_at)}</Td><Td><Badge tone={x.active ? 'emerald' : 'slate'}>{x.active ? 'نشط' : 'موقوف'}</Badge></Td></tr>
              ))}</tbody>
            </Table>
          )}
        </Card>
      </div>
      <MerchantModal m={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />
      <Modal open={userOpen} onClose={() => setUserOpen(false)} title="مستخدم بوابة جديد" footer={<Button loading={busy} onClick={async () => { if (await run(() => post(`/merchants/${m.id}/users`, u), 'تمت الإضافة')) { setUserOpen(false); setU({ name: '', email: '', phone: '', password: '' }); reload(); } }}>إضافة</Button>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="الاسم"><Input value={u.name} onChange={(e) => setU({ ...u, name: e.target.value })} /></Field>
          <Field label="الهاتف"><Input dir="ltr" value={u.phone} onChange={(e) => setU({ ...u, phone: e.target.value })} /></Field>
          <Field label="البريد"><Input dir="ltr" value={u.email} onChange={(e) => setU({ ...u, email: e.target.value })} /></Field>
          <Field label="كلمة المرور"><Input dir="ltr" value={u.password} onChange={(e) => setU({ ...u, password: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
