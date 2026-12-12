import { useEffect, useState } from 'react';
import { Building2, MapPin, Phone, Plus, Trash2, Users, Warehouse } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { del, patch, post } from '../../lib/api';
import { Badge, Button, Card, ErrorBox, Loading, Modal, PageHeader, useAction, useToast } from '../../components/ui';
import FormGrid from '../../components/FormGrid';
import MapView from '../../components/MapView';

export default function Branches() {
  const { can } = useAuth();
  const { data, error, loading, reload } = useApi<any[]>('/network/branches');
  const [edit, setEdit] = useState<any>(null);
  const { run } = useAction();
  const { confirm } = useToast();
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !data) return <Loading />;
  return (
    <div className="space-y-5">
      <PageHeader title="الفروع والمستودعات" subtitle="شبكة مراكز الفرز والفروع" actions={can('network.manage') && <Button icon={<Plus className="size-4" />} onClick={() => setEdit({})}>إضافة فرع</Button>} />
      <Card padded={false} className="overflow-hidden">
        <MapView markers={data.filter((b) => b.lat).map((b) => ({ id: b.id, kind: 'branch', lat: b.lat, lng: b.lng, popup: `<b>${b.name}</b><br/>${b.in_stock} شحنة في المستودع` }))} className="h-72" center={[23.8, 44.5]} zoom={5} fitKey={data.length} />
      </Card>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.map((b) => (
          <Card key={b.id} className={!b.active ? 'opacity-60' : ''}>
            <div className="flex items-start gap-3">
              <div className="flex size-11 items-center justify-center rounded-xl bg-ink-900 text-brand-300">{b.type === 'hub' ? <Warehouse className="size-5" /> : <Building2 className="size-5" />}</div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900">{b.name}</p>
                <p className="text-xs text-slate-500">{b.code} • {b.city}</p>
              </div>
              <Badge tone={b.type === 'hub' ? 'violet' : 'sky'}>{b.type === 'hub' ? 'مركز فرز رئيسي' : 'فرع'}</Badge>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-slate-50 p-2"><p className="text-lg font-bold text-slate-900">{b.in_stock}</p><p className="text-[11px] text-slate-500">في المستودع</p></div>
              <div className="rounded-xl bg-slate-50 p-2"><p className="text-lg font-bold text-slate-900">{b.drivers}</p><p className="text-[11px] text-slate-500">مندوب</p></div>
              <div className="rounded-xl bg-slate-50 p-2"><p className="text-lg font-bold text-slate-900">{b.zones}</p><p className="text-[11px] text-slate-500">منطقة</p></div>
            </div>
            <div className="mt-3 space-y-1 text-sm text-slate-600">
              {b.address && <p className="flex items-center gap-2"><MapPin className="size-3.5 text-slate-400" />{b.address}</p>}
              {b.phone && <p className="flex items-center gap-2"><Phone className="size-3.5 text-slate-400" /><span className="ltr num">{b.phone}</span></p>}
              {b.manager_name && <p className="flex items-center gap-2"><Users className="size-3.5 text-slate-400" />{b.manager_name}</p>}
            </div>
            {can('network.manage') && (
              <div className="mt-4 flex gap-2">
                <Button size="sm" variant="secondary" className="flex-1" onClick={() => setEdit(b)}>تعديل</Button>
                <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5 text-rose-500" />} onClick={async () => { if (await confirm({ title: `حذف ${b.name}؟`, body: 'يُفضّل إيقاف الفرع بدلاً من حذفه إذا كانت له شحنات.', danger: true })) { if (await run(() => del(`/network/branches/${b.id}`), 'تم الحذف')) reload(); } }} />
              </div>
            )}
          </Card>
        ))}
      </div>
      <BranchModal b={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />
    </div>
  );
}

function BranchModal({ b, onClose, onDone }: { b: any; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState<Record<string, any>>({});
  const { run, busy } = useAction();
  useEffect(() => { if (b) setF({ type: 'branch', active: true, ...b }); }, [b]);
  return (
    <Modal open={!!b} onClose={onClose} size="lg" title={b?.id ? `تعديل ${b.name}` : 'فرع جديد'} footer={<Button loading={busy} onClick={async () => { if (await run(() => (b.id ? patch(`/network/branches/${b.id}`, f) : post('/network/branches', f)), 'تم الحفظ')) onDone(); }}>حفظ</Button>}>
      <FormGrid value={f} onChange={(k, v) => setF((x) => ({ ...x, [k]: v }))} fields={[
        { k: 'code', label: 'الرمز', required: true, dir: 'ltr' },
        { k: 'name', label: 'الاسم', required: true },
        { k: 'city', label: 'المدينة', required: true },
        { k: 'type', label: 'النوع', type: 'select', options: [['branch', 'فرع'], ['hub', 'مركز فرز رئيسي']] },
        { k: 'address', label: 'العنوان', span: 2 },
        { k: 'phone', label: 'الهاتف', dir: 'ltr' },
        { k: 'manager_name', label: 'مدير الفرع' },
        { k: 'lat', label: 'خط العرض', type: 'number' },
        { k: 'lng', label: 'خط الطول', type: 'number' },
        { k: 'active', label: 'فرع نشط', type: 'toggle' },
      ]} />
    </Modal>
  );
}
