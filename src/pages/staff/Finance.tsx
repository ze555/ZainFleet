import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, Check, FileText, HandCoins, Landmark, Printer, Wallet, X } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { post } from '../../lib/api';
import { ago, date, dateTime, money } from '../../lib/format';
import { HANDOVER_STATUS, SETTLEMENT_STATUS } from '../../lib/labels';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Stat, Table, Tabs, Td, Th, Toggle, useAction, useToast } from '../../components/ui';
import { BarChart, SERIES } from '../../components/charts';

export default function Finance() {
  const { data: s, error, reload } = useApi<any>('/finance/summary');
  const [tab, setTab] = useState('cash');
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!s) return <Loading />;
  return (
    <div className="space-y-5">
      <PageHeader title="المالية" subtitle="دورة النقد: تحصيل المندوب ← توريد للخزينة ← تسوية العميل" />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat label="نقد لدى المندوبين" value={money(s.cod_with_drivers)} icon={<Wallet className="size-5" />} tone="amber" sub={s.pendingHandovers.n ? `${s.pendingHandovers.n} توريد بانتظار التأكيد` : 'لا توريدات معلقة'} />
        <Stat label="في الخزينة (مستحق للعملاء)" value={money(s.cod_in_treasury)} icon={<Landmark className="size-5" />} tone="sky" />
        <Stat label="تسويات غير مدفوعة" value={money(s.unpaidSettlements.amount)} icon={<FileText className="size-5" />} tone="rose" sub={`${s.unpaidSettlements.n} كشف`} />
        <Stat label="إيراد الشحن هذا الشهر" value={money(s.revenue_month)} icon={<Banknote className="size-5" />} tone="emerald" sub={Number(s.vat_month) > 0 ? `ضريبة: ${money(s.vat_month)}` : undefined} />
      </div>
      <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <Card title="الإيراد والتحصيل الشهري" subtitle="آخر 6 أشهر — حسب تاريخ التسليم">
          <BarChart data={s.monthly} xKey="month" formatY={(v) => money(v)} series={[{ key: 'revenue', label: 'إيراد الشحن', color: SERIES[0] }, { key: 'cod', label: 'مبالغ التحصيل', color: SERIES[2] }]} />
        </Card>
        <Card title="مسار مبالغ التحصيل">
          <ul className="space-y-3 text-sm">
            {[['بانتظار التحصيل', s.cod_pending, 'bg-slate-300'], ['مع المندوبين', s.cod_with_drivers, 'bg-amber-400'], ['في الخزينة', s.cod_in_treasury, 'bg-sky-500'], ['سُوّيت للعملاء', s.cod_settled, 'bg-emerald-500']].map(([l, v, c]) => (
              <li key={l as string} className="flex items-center justify-between"><span className="flex items-center gap-2"><span className={`size-2.5 rounded-full ${c}`} />{l}</span><span className="num font-semibold">{money(v as number)}</span></li>
            ))}
          </ul>
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">إجمالي إيراد الشحن منذ البداية: <b className="num">{money(s.revenue_total)}</b></p>
        </Card>
      </div>
      <Tabs value={tab} onChange={setTab} items={[{ value: 'cash', label: 'عهد المندوبين' }, { value: 'handovers', label: 'التوريدات', count: s.pendingHandovers.n || undefined }, { value: 'eligible', label: 'مستحقات العملاء' }, { value: 'settlements', label: 'كشوف التسوية' }]} />
      {tab === 'cash' && <DriverCash onChange={reload} />}
      {tab === 'handovers' && <Handovers onChange={reload} />}
      {tab === 'eligible' && <Eligible onChange={() => { reload(); setTab('settlements'); }} />}
      {tab === 'settlements' && <Settlements onChange={reload} />}
    </div>
  );
}

function DriverCash({ onChange }: { onChange: () => void }) {
  const { can } = useAuth();
  const { data, reload } = useApi<any[]>('/finance/driver-cash');
  const { run } = useAction();
  const { confirm } = useToast();
  if (!data) return <Loading />;
  return (
    <Card padded={false}>
      {!data.length ? <Empty icon={<HandCoins className="size-8" />} title="لا توجد عهد نقدية لدى المندوبين" /> : (
        <Table>
          <thead><tr><Th>المندوب</Th><Th>الفرع</Th><Th>الشحنات</Th><Th>المبلغ</Th><Th>أقدم تحصيل</Th><Th></Th></tr></thead>
          <tbody>{data.map((d) => {
            const old = d.oldest && Date.now() - new Date(d.oldest).getTime() > 24 * 3600000;
            return (
              <tr key={d.id} className="hover:bg-slate-50">
                <Td><Link to={`/app/drivers/${d.id}`} className="font-medium text-brand-700 hover:underline">{d.name}</Link><div className="ltr text-right text-xs text-slate-400">{d.phone}</div></Td>
                <Td>{d.branch_name}</Td>
                <Td>{d.shipments}</Td>
                <Td className="num text-base font-bold">{money(d.amount)}</Td>
                <Td className={old ? 'font-semibold text-rose-600' : 'text-slate-500'}>{ago(d.oldest)}</Td>
                <Td>{can('finance.manage') && <Button size="sm" icon={<HandCoins className="size-3.5" />} onClick={async () => { if (await confirm({ title: `استلام ${money(d.amount)} من ${d.name}؟`, body: 'يتم تأكيد التوريد مباشرة وتحويل المبالغ إلى الخزينة.' })) { if (await run(() => post('/finance/handovers', { driver_id: d.id }), 'تم استلام العهدة')) { reload(); onChange(); } } }}>استلام النقد</Button>}</Td>
              </tr>
            );
          })}</tbody>
        </Table>
      )}
    </Card>
  );
}

function Handovers({ onChange }: { onChange: () => void }) {
  const { can } = useAuth();
  const [status, setStatus] = useState('');
  const { data, reload } = useApi<any[]>(`/finance/handovers${status ? `?status=${status}` : ''}`);
  const { run } = useAction();
  const act = async (id: number, a: 'confirm' | 'reject') => { if (await run(() => post(`/finance/handovers/${id}/${a}`), a === 'confirm' ? 'تم تأكيد التوريد' : 'تم رفض التوريد')) { reload(); onChange(); } };
  return (
    <Card padded={false}>
      <div className="border-b border-slate-100 px-4 pt-3"><Tabs value={status} onChange={setStatus} items={[{ value: '', label: 'الكل' }, { value: 'pending', label: 'بانتظار التأكيد' }, { value: 'confirmed', label: 'مؤكدة' }, { value: 'rejected', label: 'مرفوضة' }]} /></div>
      {!data ? <Loading /> : !data.length ? <Empty title="لا توجد توريدات" /> : (
        <Table>
          <thead><tr><Th>الرقم</Th><Th>المندوب</Th><Th>الفرع</Th><Th>المبلغ</Th><Th>الشحنات</Th><Th>الحالة</Th><Th>المستلم</Th><Th>التاريخ</Th><Th></Th></tr></thead>
          <tbody>{data.map((h) => (
            <tr key={h.id}>
              <Td className="ltr num">{h.code}</Td><Td>{h.driver_name}</Td><Td>{h.branch_name}</Td>
              <Td className="num font-semibold">{money(h.amount)}</Td><Td>{h.shipments_count}</Td>
              <Td><Badge tone={HANDOVER_STATUS[h.status][1]} dot>{HANDOVER_STATUS[h.status][0]}</Badge></Td>
              <Td>{h.received_by_name || '—'}</Td><Td className="text-xs">{dateTime(h.created_at)}</Td>
              <Td>{h.status === 'pending' && can('finance.manage') && <div className="flex gap-1"><Button size="sm" variant="success" icon={<Check className="size-3.5" />} onClick={() => act(h.id, 'confirm')}>تأكيد</Button><Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => act(h.id, 'reject')} /></div>}</Td>
            </tr>
          ))}</tbody>
        </Table>
      )}
    </Card>
  );
}

function Eligible({ onChange }: { onChange: () => void }) {
  const { can } = useAuth();
  const [inc, setInc] = useState(false);
  const { data, reload } = useApi<any[]>(`/finance/settlements/eligible${inc ? '?include_collected=1' : ''}`);
  const { run } = useAction();
  const { confirm } = useToast();
  return (
    <Card padded={false}>
      <div className="flex items-center justify-between border-b border-slate-100 p-4">
        <p className="text-sm text-slate-500">الشحنات المكتملة التي لم تُسوَّ بعد — الصافي = مبالغ التحصيل − رسوم الشحن</p>
        <Toggle checked={inc} onChange={setInc} label="تضمين النقد الذي لم يُورَّد بعد" />
      </div>
      {!data ? <Loading /> : !data.length ? <Empty title="لا توجد مستحقات للتسوية" /> : (
        <Table>
          <thead><tr><Th>العميل</Th><Th>الدورة</Th><Th>الشحنات</Th><Th>التحصيل</Th><Th>الرسوم</Th><Th>الصافي</Th><Th>IBAN</Th><Th></Th></tr></thead>
          <tbody>{data.map((m) => (
            <tr key={m.merchant_id}>
              <Td><Link to={`/app/merchants/${m.merchant_id}`} className="font-medium text-brand-700 hover:underline">{m.name}</Link><div className="text-xs text-slate-400">{m.code}</div></Td>
              <Td>{({ daily: 'يومي', weekly: 'أسبوعي', biweekly: 'كل أسبوعين', monthly: 'شهري' } as any)[m.settlement_cycle]}</Td>
              <Td>{m.shipments}</Td><Td className="num">{money(m.cod_total)}</Td><Td className="num text-rose-600">−{money(m.fees_total)}</Td>
              <Td className={`num text-base font-bold ${m.net_amount < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{money(m.net_amount)}</Td>
              <Td className="ltr num text-xs">{m.iban || '—'}</Td>
              <Td>{can('finance.manage') && <Button size="sm" onClick={async () => { if (await confirm({ title: `إنشاء كشف تسوية لـ ${m.name}؟`, body: `${m.shipments} شحنة بصافي ${money(m.net_amount)}` })) { if (await run(() => post('/finance/settlements', { merchant_id: m.merchant_id, include_collected: inc }), 'تم إنشاء كشف التسوية')) { reload(); onChange(); } } }}>إنشاء تسوية</Button>}</Td>
            </tr>
          ))}</tbody>
        </Table>
      )}
    </Card>
  );
}

function Settlements({ onChange }: { onChange: () => void }) {
  const { can } = useAuth();
  const { data, reload } = useApi<any[]>('/finance/settlements');
  const [pay, setPay] = useState<any>(null);
  const [ref, setRef] = useState('');
  const { run, busy } = useAction();
  const setStatus = async (id: number, status: string, payment_ref?: string) => { if (await run(() => post(`/finance/settlements/${id}/status`, { status, payment_ref }), 'تم التحديث')) { reload(); onChange(); setPay(null); setRef(''); } };
  return (
    <Card padded={false}>
      {!data ? <Loading /> : !data.length ? <Empty title="لا توجد تسويات" /> : (
        <Table>
          <thead><tr><Th>الكشف</Th><Th>العميل</Th><Th>الفترة</Th><Th>الشحنات</Th><Th>الصافي</Th><Th>الحالة</Th><Th>مرجع الدفع</Th><Th></Th></tr></thead>
          <tbody>{data.map((st) => (
            <tr key={st.id}>
              <Td className="ltr num font-semibold">{st.code}</Td>
              <Td>{st.merchant_name}</Td>
              <Td className="text-xs">{date(st.period_from)} – {date(st.period_to)}</Td>
              <Td>{st.shipments_count}</Td>
              <Td className="num font-bold">{money(st.net_amount)}</Td>
              <Td><Badge tone={SETTLEMENT_STATUS[st.status][1]} dot>{SETTLEMENT_STATUS[st.status][0]}</Badge>{st.paid_at && <div className="text-[11px] text-slate-400">{date(st.paid_at)}</div>}</Td>
              <Td className="ltr num text-xs">{st.payment_ref || '—'}</Td>
              <Td>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" icon={<Printer className="size-3.5" />} onClick={() => window.open(`/print/settlement/${st.id}`, '_blank')} />
                  {can('finance.manage') && st.status === 'draft' && <Button size="sm" variant="secondary" onClick={() => setStatus(st.id, 'approved')}>اعتماد</Button>}
                  {can('finance.manage') && st.status !== 'paid' && <Button size="sm" variant="success" onClick={() => setPay(st)}>تسجيل الدفع</Button>}
                </div>
              </Td>
            </tr>
          ))}</tbody>
        </Table>
      )}
      <Modal open={!!pay} onClose={() => setPay(null)} title={`تسجيل دفع ${pay?.code || ''}`} footer={<Button loading={busy} onClick={() => setStatus(pay.id, 'paid', ref || undefined)}>تأكيد الدفع</Button>}>
        <p className="mb-3 text-sm text-slate-600">تحويل <b className="num">{money(pay?.net_amount)}</b> إلى {pay?.merchant_name}. سيتم إشعار العميل.</p>
        <Field label="مرجع التحويل البنكي"><Input dir="ltr" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="TRX-…" /></Field>
      </Modal>
    </Card>
  );
}
