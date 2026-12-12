import { Link, useParams } from 'react-router-dom';
import { Phone } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { patch, post } from '../../lib/api';
import { dateTime, telHref } from '../../lib/format';
import { TICKET_CATEGORIES, TICKET_STATUS } from '../../../shared/domain';
import { TICKET_PRIORITY, TICKET_SOURCE, TICKET_TONE } from '../../lib/labels';
import { Badge, Card, ErrorBox, Field, KV, Loading, PageHeader, Select, StatusBadge, useAction } from '../../components/ui';
import TicketThread from '../../components/TicketThread';

export default function TicketDetail() {
  const { id } = useParams();
  const { user, can } = useAuth();
  const { data: t, error, loading, reload, setData } = useApi<any>(`/tickets/${id}`);
  const { data: staff } = useApi<any[]>(can('tickets.manage') ? '/admin/staff' : null);
  const { run } = useAction();
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !t) return <Loading />;
  const update = async (body: any) => { if (await run(() => patch(`/tickets/${t.id}`, body), 'تم التحديث')) reload(); };
  return (
    <div className="space-y-5">
      <PageHeader back="/app/tickets" title={t.subject} subtitle={<span className="flex flex-wrap items-center gap-2"><span className="ltr num">{t.code}</span><Badge tone={TICKET_TONE[t.status]} dot>{TICKET_STATUS[t.status as keyof typeof TICKET_STATUS]}</Badge><span>• {dateTime(t.created_at)}</span></span>} />
      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <Card title="المحادثة">
          <TicketThread messages={t.messages} myName={user?.name} canInternal closed={t.status === 'closed'} onReply={can('tickets.manage') ? async (body, internal) => { const r = await run(() => post(`/tickets/${t.id}/reply`, { body, internal })); if (r) setData(r); } : undefined} />
        </Card>
        <div className="space-y-5">
          <Card title="الإدارة">
            <div className="space-y-3">
              <Field label="الحالة"><Select disabled={!can('tickets.manage')} value={t.status} onChange={(e) => update({ status: e.target.value })}>{Object.entries(TICKET_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              <Field label="الأولوية"><Select disabled={!can('tickets.manage')} value={t.priority} onChange={(e) => update({ priority: e.target.value })}>{Object.entries(TICKET_PRIORITY).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</Select></Field>
              <Field label="المسؤول"><Select disabled={!can('tickets.manage')} value={t.assigned_to || ''} onChange={(e) => update({ assigned_to: e.target.value ? Number(e.target.value) : null })}><option value="">غير مسندة</option>{staff?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
            </div>
          </Card>
          <Card title="التفاصيل">
            <div className="space-y-2.5">
              <KV label="التصنيف">{TICKET_CATEGORIES[t.category as keyof typeof TICKET_CATEGORIES]}</KV>
              <KV label="المصدر">{TICKET_SOURCE[t.source] || t.source}</KV>
              {t.merchant_name && <KV label="العميل"><Link to={`/app/merchants/${t.merchant_id}`} className="text-brand-700 hover:underline">{t.merchant_name}</Link></KV>}
              {t.contact_name && <KV label="المتصل">{t.contact_name}</KV>}
              {t.contact_phone && <KV label="الجوال"><a href={telHref(t.contact_phone)} className="ltr num flex items-center gap-1 text-brand-700"><Phone className="size-3.5" />{t.contact_phone}</a></KV>}
              {t.tracking_no && <KV label="الشحنة"><span className="flex items-center gap-2"><Link to={`/app/shipments/${t.shipment_id}`} className="ltr num text-brand-700 hover:underline">{t.tracking_no}</Link><StatusBadge status={t.shipment_status} size="sm" /></span></KV>}
              {t.resolved_at && <KV label="أُغلقت">{dateTime(t.resolved_at)}</KV>}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
