import { useState } from 'react';
import { Lock, Send } from 'lucide-react';
import { dateTime } from '../lib/format';
import { Button, Textarea, Toggle, cx } from './ui';

export default function TicketThread({ messages, onReply, canInternal, myName, closed }: { messages: any[]; onReply?: (body: string, internal: boolean) => Promise<unknown>; canInternal?: boolean; myName?: string; closed?: boolean }) {
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-4">
      <ul className="space-y-3">
        {messages.map((m) => {
          const mine = m.author_name === myName;
          return (
            <li key={m.id} className={cx('flex', mine ? 'justify-start' : 'justify-end')}>
              <div className={cx('max-w-[85%] rounded-2xl px-4 py-3 text-sm', m.internal ? 'border border-dashed border-amber-300 bg-amber-50' : mine ? 'bg-brand-50' : 'bg-slate-100')}>
                <div className="mb-1 flex items-center gap-2 text-xs text-slate-500">
                  <b className="text-slate-700">{m.author_name}</b>
                  {m.internal && <span className="flex items-center gap-1 text-amber-700"><Lock className="size-3" />ملاحظة داخلية</span>}
                  <span>{dateTime(m.created_at)}</span>
                </div>
                <p className="whitespace-pre-wrap text-slate-800">{m.body}</p>
              </div>
            </li>
          );
        })}
      </ul>
      {onReply && !closed && (
        <div className="space-y-2 rounded-2xl border border-slate-200 p-3">
          <Textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="اكتب ردك…" className="border-0 p-0 shadow-none focus:ring-0" />
          <div className="flex items-center justify-between">
            {canInternal ? <Toggle checked={internal} onChange={setInternal} label="ملاحظة داخلية (لا تظهر للعميل)" /> : <span />}
            <Button icon={<Send className="size-4" />} loading={busy} disabled={!body.trim()} onClick={async () => { setBusy(true); try { await onReply(body, internal); setBody(''); setInternal(false); } finally { setBusy(false); } }}>إرسال</Button>
          </div>
        </div>
      )}
    </div>
  );
}
