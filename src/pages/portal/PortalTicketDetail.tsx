import { useParams } from 'react-router-dom';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { post } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { TICKET_CATEGORIES, TICKET_STATUS } from '../../../shared/domain';
import { TICKET_TONE } from '../../lib/labels';
import { Badge, Card, ErrorBox, Loading, PageHeader, useAction } from '../../components/ui';
import TicketThread from '../../components/TicketThread';

export default function PortalTicketDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data: t, error, reload, setData } = useApi<any>(`/portal/tickets/${id}`);
  const { run } = useAction();
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!t) return <Loading />;
  return (
    <div className="space-y-5">
      <PageHeader back="/portal/tickets" title={t.subject} subtitle={<span className="flex flex-wrap items-center gap-2"><span className="ltr num">{t.code}</span><Badge tone={TICKET_TONE[t.status]} dot>{TICKET_STATUS[t.status as keyof typeof TICKET_STATUS]}</Badge>• {TICKET_CATEGORIES[t.category as keyof typeof TICKET_CATEGORIES]}{t.tracking_no && <span className="ltr num">• {t.tracking_no}</span>}<span>• {dateTime(t.created_at)}</span></span>} />
      <Card>
        <TicketThread messages={t.messages} myName={user?.name} onReply={async (body) => { const r = await run(() => post(`/portal/tickets/${t.id}/reply`, { body })); if (r) setData(r); }} />
      </Card>
    </div>
  );
}
