import { STATUS_META, type ShipmentStatus } from '../../shared/domain';
import { cx, DynIcon, TONE_DOT } from './ui';
import { dateTime } from '../lib/format';
import { Lock } from 'lucide-react';

export interface TimelineEvent {
  status: string;
  title: string;
  description?: string | null;
  created_at: string;
  branch_name?: string | null;
  actor_name?: string | null;
  is_public?: boolean;
}

export default function Timeline({ events, showActor = true, newestFirst = true }: { events: TimelineEvent[]; showActor?: boolean; newestFirst?: boolean }) {
  const list = newestFirst ? [...events].reverse() : events;
  return (
    <ol className="relative space-y-5">
      {list.map((e, i) => {
        const m = STATUS_META[e.status as ShipmentStatus];
        const first = i === 0;
        return (
          <li key={i} className="relative flex gap-3.5">
            {i < list.length - 1 && <span className="absolute right-[15px] top-8 h-[calc(100%+4px)] w-px bg-slate-200" />}
            <span
              className={cx(
                'relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full ring-4 ring-white',
                first ? `${TONE_DOT[m?.tone || 'slate']} text-white` : 'bg-slate-100 text-slate-500',
              )}
            >
              <DynIcon name={m?.icon || 'Circle'} className="size-4" />
            </span>
            <div className="min-w-0 flex-1 pb-1">
              <div className="flex flex-wrap items-center gap-x-2">
                <p className={cx('text-sm font-semibold', first ? 'text-slate-900' : 'text-slate-700')}>{e.title}</p>
                {e.is_public === false && (
                  <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 text-[10px] text-slate-500">
                    <Lock className="size-3" /> داخلي
                  </span>
                )}
              </div>
              {e.description && <p className="mt-0.5 text-sm text-slate-600">{e.description}</p>}
              <p className="mt-1 text-xs text-slate-400">
                {dateTime(e.created_at)}
                {e.branch_name && ` • ${e.branch_name}`}
                {showActor && e.actor_name && ` • ${e.actor_name}`}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
