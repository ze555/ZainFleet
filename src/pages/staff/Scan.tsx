import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, CameraOff, PackageCheck, PauseCircle, ScanLine, Search, Undo2 } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { post } from '../../lib/api';
import { time } from '../../lib/format';
import { Badge, Button, Card, Empty, Input, PageHeader, Select, StatusBadge, cx } from '../../components/ui';

type Action = 'receive' | 'hold' | 'return' | 'lookup';
const ACTIONS: { value: Action; label: string; icon: any; tone: string }[] = [
  { value: 'receive', label: 'استلام في الفرع', icon: PackageCheck, tone: 'bg-brand-600' },
  { value: 'lookup', label: 'استعلام', icon: Search, tone: 'bg-sky-600' },
  { value: 'hold', label: 'تعليق', icon: PauseCircle, tone: 'bg-orange-500' },
  { value: 'return', label: 'تحويل للإرجاع', icon: Undo2, tone: 'bg-rose-600' },
];

function beep(ok: boolean) {
  try {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = ok ? 880 : 220;
    o.connect(g);
    g.connect(ctx.destination);
    g.gain.value = 0.08;
    o.start();
    o.stop(ctx.currentTime + (ok ? 0.12 : 0.35));
  } catch {
    /* ignore */
  }
}

interface Entry { at: Date; code: string; ok: boolean; message: string; shipment?: any; action: Action }

export default function Scan() {
  const { user } = useAuth();
  const { data: branches } = useApi<any[]>('/network/branches');
  const [branchId, setBranchId] = useState(user?.branch_id ? String(user.branch_id) : '');
  const [action, setAction] = useState<Action>('receive');
  const [code, setCode] = useState('');
  const [log, setLog] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastScan = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const hasDetector = typeof window !== 'undefined' && 'BarcodeDetector' in window;

  useEffect(() => {
    if (!branchId && branches?.length) setBranchId(String(branches[0].id));
  }, [branches, branchId]);

  const submit = async (raw: string) => {
    const c = raw.trim().toUpperCase();
    if (!c || busy) return;
    if (lastScan.current.code === c && Date.now() - lastScan.current.at < 2500) return;
    lastScan.current = { code: c, at: Date.now() };
    setBusy(true);
    try {
      const r = await post('/scan', { code: c, action, branch_id: branchId ? Number(branchId) : undefined });
      beep(true);
      setLog((l) => [{ at: new Date(), code: c, ok: true, message: r.message, shipment: r.shipment, action }, ...l].slice(0, 200));
    } catch (e: any) {
      beep(false);
      setLog((l) => [{ at: new Date(), code: c, ok: false, message: e.message, action }, ...l].slice(0, 200));
    } finally {
      setBusy(false);
      setCode('');
      inputRef.current?.focus();
    }
  };

  // Camera scanning via the native BarcodeDetector API (Chrome/Android).
  useEffect(() => {
    if (!camera) return;
    let stream: MediaStream | null = null;
    let stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const detector = new (window as any).BarcodeDetector({ formats: ['code_128', 'qr_code', 'ean_13', 'code_39'] });
        const loop = async () => {
          if (stop || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes[0]?.rawValue) {
              const v: string = codes[0].rawValue;
              const m = v.match(/track\/([A-Z0-9]+)/i);
              await submit(m ? m[1] : v);
            }
          } catch {
            /* frame not ready */
          }
          setTimeout(loop, 350);
        };
        loop();
      } catch {
        setCamera(false);
        alert('تعذّر الوصول إلى الكاميرا');
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, action, branchId]);

  const okCount = log.filter((e) => e.ok && e.action === 'receive').length;
  const errCount = log.filter((e) => !e.ok).length;

  return (
    <div className="space-y-5">
      <PageHeader title="المسح والاستلام في المستودع" subtitle="امسح ملصق الشحنة بقارئ الباركود أو الكاميرا، أو اكتب رقم التتبع ثم Enter" />
      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          <Card>
            <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ACTIONS.map((a) => (
                <button key={a.value} onClick={() => { setAction(a.value); inputRef.current?.focus(); }} className={cx('flex flex-col items-center gap-1.5 rounded-2xl border p-3 text-sm font-medium transition', action === a.value ? 'border-transparent text-white shadow-lg ' + a.tone : 'border-slate-200 text-slate-600 hover:bg-slate-50')}>
                  <a.icon className="size-5" />
                  {a.label}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Select className="sm:w-56" value={branchId} onChange={(e) => setBranchId(e.target.value)} disabled={user?.role === 'warehouse' && !!user.branch_id}>
                {branches?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
              <form className="flex flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); submit(code); }}>
                <Input ref={inputRef} autoFocus dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} placeholder="ZF26XXXXXXXX" icon={<ScanLine className="size-5" />} className="text-lg font-semibold tracking-wider" />
                <Button type="submit" size="lg" loading={busy}>تنفيذ</Button>
              </form>
            </div>
            {hasDetector && (
              <div className="mt-4">
                <Button variant="secondary" icon={camera ? <CameraOff className="size-4" /> : <Camera className="size-4" />} onClick={() => setCamera((c) => !c)}>{camera ? 'إيقاف الكاميرا' : 'المسح بالكاميرا'}</Button>
                {camera && <video ref={videoRef} muted playsInline className="mt-3 aspect-video w-full max-w-lg rounded-2xl bg-black object-cover" />}
              </div>
            )}
          </Card>

          <Card title="سجل المسح" subtitle="هذه الجلسة" padded={false}>
            {!log.length ? <Empty icon={<ScanLine className="size-8" />} title="لم يتم مسح أي شحنة بعد" /> : (
              <ul className="max-h-[520px] divide-y divide-slate-50 overflow-y-auto">
                {log.map((e, i) => (
                  <li key={i} className={cx('flex items-center gap-3 px-4 py-3', i === 0 && 'fade-up', !e.ok && 'bg-rose-50/50')}>
                    <span className={cx('size-2.5 shrink-0 rounded-full', e.ok ? 'bg-emerald-500' : 'bg-rose-500')} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {e.shipment ? <Link to={`/app/shipments/${e.shipment.id}`} className="ltr num font-semibold text-brand-700 hover:underline">{e.code}</Link> : <span className="ltr num font-semibold text-slate-700">{e.code}</span>}
                        {e.shipment && <StatusBadge status={e.shipment.status} size="sm" />}
                      </div>
                      <p className={cx('text-sm', e.ok ? 'text-slate-600' : 'text-rose-700')}>{e.message}{e.shipment && ` — ${e.shipment.recipient_name}، ${e.shipment.recipient_city}`}</p>
                    </div>
                    <span className="text-xs text-slate-400">{time(e.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <div className="space-y-4">
          <Card>
            <div className="grid grid-cols-2 gap-4 text-center">
              <div><p className="text-3xl font-bold text-emerald-600">{okCount}</p><p className="text-xs text-slate-500">تم استلامها</p></div>
              <div><p className="text-3xl font-bold text-rose-600">{errCount}</p><p className="text-xs text-slate-500">أخطاء</p></div>
            </div>
          </Card>
          <Card title="إرشادات">
            <ul className="space-y-2 text-sm text-slate-600">
              <li>• قارئ الباركود USB/Bluetooth يعمل مباشرة — فقط أبقِ المؤشر في خانة الرقم.</li>
              <li>• <Badge tone="teal">استلام</Badge> يحوّل الشحنة إلى "في المستودع" بالفرع المحدد ويُبلغ المستلم.</li>
              <li>• الشحنات التي استنفدت محاولات التسليم تُحوَّل للإرجاع تلقائياً.</li>
              <li>• إذا كانت الشحنة لمدينة أخرى سيظهر تنبيه بالحاجة لنقلها — أنشئ رحلة نقل من شاشة التوزيع.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
