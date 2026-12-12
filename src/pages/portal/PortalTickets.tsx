import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Headset, Plus } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { post } from '../../lib/api';
import { ago } from '../../lib/format';
import { TICKET_CATEGORIES, TICKET_STATUS } from '../../../shared/domain';
import { TICKET_TONE } from '../../lib/labels';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, Table, Td, Textarea, Th, useAction } from '../../components/ui';

export default function PortalTickets() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const { data } = useApi<any[]>('/portal/tickets');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Record<string, string>>({ category: 'delay', priority: 'normal' });
  const { run, busy } = useAction();
  useEffect(() => { if (sp.get('new')) { setOpen(true); setF((x) => ({ ...x, tracking_no: sp.get('tracking') || '' })); } }, [sp]);
  return (
    <div className="space-y-5">
      <PageHeader title="الدعم الفني" subtitle="تواصل مع فريق خدمة العملاء بخصوص شحناتك أو حسابك" actions={<Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>تذكرة جديدة</Button>} />
      <Card padded={false}>
        {!data ? <Loading /> : !data.length ? <Empty icon={<Headset className="size-8" />} title="لا توجد تذاكر" /> : (
          <Table>
            <thead><tr><Th>التذكرة</Th><Th>الموضوع</Th><Th>الشحنة</Th><Th>الحالة</Th><Th>آخر تحديث</Th></tr></thead>
            <tbody>{data.map((t) => (
              <tr key={t.id} className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/portal/tickets/${t.id}`)}>
                <Td className="ltr num font-semibold text-brand-700">{t.code}</Td>
                <Td>{t.subject}<div className="text-xs text-slate-400">{TICKET_CATEGORIES[t.category as keyof typeof TICKET_CATEGORIES]}</div></Td>
                <Td className="ltr num text-xs">{t.tracking_no || '—'}</Td>
                <Td><Badge tone={TICKET_TONE[t.status]} dot>{TICKET_STATUS[t.status as keyof typeof TICKET_STATUS]}</Badge></Td>
                <Td className="text-xs text-slate-500">{ago(t.updated_at)}</Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="تذكرة دعم جديدة" footer={<Button loading={busy} onClick={async () => { const t = await run(() => post('/portal/tickets', f), 'تم إرسال التذكرة'); if (t) nav(`/portal/tickets/${t.id}`); }}>إرسال</Button>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="التصنيف"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{Object.entries(TICKET_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="رقم الشحنة (اختياري)"><Input dir="ltr" value={f.tracking_no || ''} onChange={(e) => setF({ ...f, tracking_no: e.target.value })} /></Field>
          <Field label="الأولوية"><Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="low">منخفضة</option><option value="normal">عادية</option><option value="high">عالية</option></Select></Field>
          <Field label="الموضوع" required><Input value={f.subject || ''} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
          <Field label="التفاصيل" required className="sm:col-span-2"><Textarea rows={4} value={f.body || ''} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
