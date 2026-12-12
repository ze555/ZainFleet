import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { useApi, useDebounced, useLive } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { post, qs } from '../../lib/api';
import { ago } from '../../lib/format';
import { TICKET_CATEGORIES, TICKET_STATUS } from '../../../shared/domain';
import { TICKET_PRIORITY, TICKET_SOURCE, TICKET_TONE } from '../../lib/labels';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Table, Tabs, Td, Textarea, Th, useAction } from '../../components/ui';

export default function Tickets() {
  const nav = useNavigate();
  const { can } = useAuth();
  const [status, setStatus] = useState('open,in_progress');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const { data, error, loading, reload } = useApi<any[]>(`/tickets${qs({ status, q: dq })}`);
  const [open, setOpen] = useState(false);
  useLive('notification', () => reload());
  return (
    <div className="space-y-5">
      <PageHeader title="خدمة العملاء" subtitle="تذاكر الدعم من العملاء والمستلمين والفريق" actions={can('tickets.manage') && <Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>تذكرة جديدة</Button>} />
      <div className="flex flex-wrap items-end gap-3">
        <Tabs value={status} onChange={setStatus} items={[{ value: 'open,in_progress', label: 'المفتوحة' }, { value: 'open', label: 'جديدة' }, { value: 'in_progress', label: 'قيد المعالجة' }, { value: 'resolved,closed', label: 'المغلقة' }, { value: '', label: 'الكل' }]} />
        <div className="ms-auto w-72"><Input icon={<Search className="size-4" />} value={q} onChange={(e) => setQ(e.target.value)} placeholder="رقم التذكرة، الموضوع، رقم الشحنة" /></div>
      </div>
      <Card padded={false}>
        {error ? <div className="p-4"><ErrorBox error={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : !data?.length ? <Empty title="لا توجد تذاكر 🎉" /> : (
          <Table>
            <thead><tr><Th>التذكرة</Th><Th>الموضوع</Th><Th>التصنيف</Th><Th>الشحنة</Th><Th>المصدر</Th><Th>الأولوية</Th><Th>المسؤول</Th><Th>الحالة</Th><Th>آخر تحديث</Th></tr></thead>
            <tbody>{data.map((t) => (
              <tr key={t.id} className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/app/tickets/${t.id}`)}>
                <Td className="ltr num font-semibold text-brand-700">{t.code}</Td>
                <Td className="max-w-72"><p className="truncate font-medium text-slate-800">{t.subject}</p><p className="text-xs text-slate-400">{t.merchant_name || t.contact_name} • {t.messages} رسالة</p></Td>
                <Td>{TICKET_CATEGORIES[t.category as keyof typeof TICKET_CATEGORIES]}</Td>
                <Td className="ltr num text-xs">{t.tracking_no || '—'}</Td>
                <Td className="text-xs">{TICKET_SOURCE[t.source] || t.source}</Td>
                <Td><Badge tone={TICKET_PRIORITY[t.priority][1]}>{TICKET_PRIORITY[t.priority][0]}</Badge></Td>
                <Td>{t.assigned_name || <span className="text-slate-300">—</span>}</Td>
                <Td><Badge tone={TICKET_TONE[t.status]} dot>{TICKET_STATUS[t.status as keyof typeof TICKET_STATUS]}</Badge></Td>
                <Td className="text-xs text-slate-500">{ago(t.updated_at)}</Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </Card>
      <NewTicketModal open={open} onClose={() => setOpen(false)} onDone={(t) => nav(`/app/tickets/${t.id}`)} />
    </div>
  );
}

function NewTicketModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (t: any) => void }) {
  const [f, setF] = useState<Record<string, string>>({ category: 'delay', priority: 'normal' });
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const { run, busy } = useAction();
  return (
    <Modal open={open} onClose={onClose} size="lg" title="تذكرة جديدة" footer={<Button loading={busy} onClick={async () => { const t = await run(() => post('/tickets', f), 'تم إنشاء التذكرة'); if (t) onDone(t); }}>إنشاء</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="رقم الشحنة (اختياري)"><Input dir="ltr" value={f.tracking_no || ''} onChange={(e) => set('tracking_no', e.target.value)} /></Field>
        <Field label="التصنيف"><Select value={f.category} onChange={(e) => set('category', e.target.value)}>{Object.entries(TICKET_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="اسم المتصل"><Input value={f.contact_name || ''} onChange={(e) => set('contact_name', e.target.value)} /></Field>
        <Field label="جوال المتصل"><Input dir="ltr" value={f.contact_phone || ''} onChange={(e) => set('contact_phone', e.target.value)} /></Field>
        <Field label="الأولوية"><Select value={f.priority} onChange={(e) => set('priority', e.target.value)}>{Object.entries(TICKET_PRIORITY).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</Select></Field>
        <Field label="الموضوع" required><Input value={f.subject || ''} onChange={(e) => set('subject', e.target.value)} /></Field>
        <Field label="التفاصيل" required className="sm:col-span-2"><Textarea rows={4} value={f.body || ''} onChange={(e) => set('body', e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
