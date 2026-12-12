import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Download, Filter, PackagePlus, Printer, RefreshCw, Search, SlidersHorizontal, Upload, X, AlertTriangle } from 'lucide-react';
import { useApi, useDebounced, useLive } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { download, post, qs } from '../../lib/api';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Pagination, Select, StatusBadge, Table, Tabs, Td, Th, Textarea, cx, useAction } from '../../components/ui';
import { date, money, ago } from '../../lib/format';
import { COD_STATUS, PAYMENT_TYPES, SERVICE_TYPES, STATUS_META, SHIPMENT_STATUSES, type ShipmentStatus } from '../../../shared/domain';
import ImportDialog from '../../components/ImportDialog';

const TABS: { value: string; label: string; statuses?: string }[] = [
  { value: 'all', label: 'الكل' },
  { value: 'new', label: 'جديدة', statuses: 'created,pickup_assigned' },
  { value: 'hub', label: 'في المستودع', statuses: 'picked_up,at_hub,in_transit' },
  { value: 'ofd', label: 'مع المندوب', statuses: 'out_for_delivery' },
  { value: 'failed', label: 'فاشلة / معلقة', statuses: 'failed_attempt,on_hold' },
  { value: 'delivered', label: 'تم التسليم', statuses: 'delivered' },
  { value: 'returns', label: 'مرتجعات', statuses: 'returning,returned' },
  { value: 'cancelled', label: 'ملغاة', statuses: 'cancelled' },
];

export default function Shipments() {
  const { can } = useAuth();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const dq = useDebounced(q);
  const [tab, setTab] = useState(() => {
    const s = params.get('status');
    return TABS.find((t) => t.statuses === s)?.value || (s ? 'custom' : 'all');
  });
  const [filters, setFilters] = useState({
    status: params.get('status') || '', zone_id: '', merchant_id: params.get('merchant_id') || '', driver_id: params.get('driver_id') || '',
    service_type: '', payment_type: '', cod_status: '', from: '', to: '', late: params.get('late') || '', sort: 'newest',
  });
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulk, setBulk] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const statusParam = tab === 'custom' ? filters.status : TABS.find((t) => t.value === tab)?.statuses;
  const query = qs({ ...filters, status: statusParam, q: dq, page, size: 25 });
  const { data, loading, error, reload } = useApi<any>(`/shipments${query}`);
  const { data: counts, reload: reloadCounts } = useApi<any>('/shipments/counts');
  const { data: zones } = useApi<any[]>('/network/zones');
  const { data: merchants } = useApi<any[]>(can('merchants.view') || can('shipments.create') ? '/merchants' : null);
  const { data: drivers } = useApi<any[]>(can('fleet.view') ? '/fleet/drivers' : null);
  useLive('shipment', () => {
    reload();
    reloadCounts();
  });

  const tabCount = (statuses?: string) => {
    if (!counts) return undefined;
    if (!statuses) return Object.values(counts.byStatus as Record<string, number>).reduce((a, b) => a + b, 0);
    return statuses.split(',').reduce((a, s) => a + (counts.byStatus[s] || 0), 0);
  };
  const activeFilters = Object.entries(filters).filter(([k, v]) => v && k !== 'sort' && k !== 'status').length;
  const rows: any[] = data?.rows || [];
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)));
  const toggle = (id: number) => setSelected((s) => {
    const n = new Set(s);
    n.has(id) ? n.delete(id) : n.add(id);
    return n;
  });
  const setF = (k: string, v: string) => {
    setFilters((f) => ({ ...f, [k]: v }));
    setPage(1);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="الشحنات"
        subtitle={data ? `${data.total.toLocaleString('en-US')} شحنة • مبالغ تحصيل ${money(data.sums.cod)} • رسوم ${money(data.sums.fees)}` : ' '}
        actions={
          <>
            <Button variant="secondary" icon={<Download className="size-4" />} onClick={() => download(`/shipments${qs({ ...filters, status: statusParam, q: dq, format: 'csv' })}`, 'shipments.csv')}>تصدير Excel</Button>
            {can('shipments.create') && <Button variant="secondary" icon={<Upload className="size-4" />} onClick={() => setImportOpen(true)}>استيراد</Button>}
            {can('shipments.create') && <Button to="/app/shipments/new" icon={<PackagePlus className="size-4" />}>شحنة جديدة</Button>}
          </>
        }
      />

      <Tabs
        value={tab}
        onChange={(v) => {
          setTab(v);
          setPage(1);
          setSelected(new Set());
          if (params.get('status')) setParams({});
        }}
        items={[...TABS.map((t) => ({ value: t.value, label: t.label, count: tabCount(t.statuses) })), ...(tab === 'custom' ? [{ value: 'custom', label: STATUS_META[filters.status as ShipmentStatus]?.label || 'مخصص' }] : [])]}
      />

      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <div className="w-full min-w-0 sm:w-auto sm:min-w-60 sm:flex-1">
            <Input icon={<Search className="size-4" />} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="رقم التتبع، المرجع، اسم أو جوال المستلم، المرسل" />
          </div>
          <Select className="min-w-0 flex-1 sm:w-44 sm:flex-none" value={filters.zone_id} onChange={(e) => setF('zone_id', e.target.value)}>
            <option value="">كل المدن</option>
            {zones?.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
          </Select>
          <Select className="min-w-0 flex-1 sm:w-40 sm:flex-none" value={filters.sort} onChange={(e) => setF('sort', e.target.value)}>
            <option value="newest">الأحدث أولاً</option>
            <option value="oldest">الأقدم أولاً</option>
            <option value="updated">آخر تحديث</option>
            <option value="expected">موعد التسليم</option>
            <option value="cod">مبلغ التحصيل</option>
          </Select>
          <Button variant={activeFilters ? 'outline' : 'secondary'} icon={<SlidersHorizontal className="size-4" />} onClick={() => setShowFilters((s) => !s)} aria-label="فلاتر" title="فلاتر">
            <span className="hidden sm:inline">فلاتر</span> {activeFilters ? `(${activeFilters})` : ''}
          </Button>
          <Button variant="ghost" className="max-sm:hidden" icon={<RefreshCw className="size-4" />} onClick={reload} title="تحديث" aria-label="تحديث" />
        </div>
        {showFilters && (
          <div className="grid gap-3 border-b border-slate-100 bg-slate-50/50 p-4 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="الحالة (دقيقة)">
              <Select value={filters.status} onChange={(e) => { setF('status', e.target.value); setTab(e.target.value ? 'custom' : 'all'); }}>
                <option value="">—</option>
                {SHIPMENT_STATUSES.map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
              </Select>
            </Field>
            {merchants && (
              <Field label="العميل / المتجر">
                <Select value={filters.merchant_id} onChange={(e) => setF('merchant_id', e.target.value)}>
                  <option value="">الكل</option>
                  {merchants.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </Select>
              </Field>
            )}
            {drivers && (
              <Field label="المندوب">
                <Select value={filters.driver_id} onChange={(e) => setF('driver_id', e.target.value)}>
                  <option value="">الكل</option>
                  {drivers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </Select>
              </Field>
            )}
            <Field label="نوع الخدمة">
              <Select value={filters.service_type} onChange={(e) => setF('service_type', e.target.value)}>
                <option value="">الكل</option>
                {Object.entries(SERVICE_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </Select>
            </Field>
            <Field label="طريقة الدفع">
              <Select value={filters.payment_type} onChange={(e) => setF('payment_type', e.target.value)}>
                <option value="">الكل</option>
                {Object.entries(PAYMENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </Select>
            </Field>
            <Field label="حالة التحصيل">
              <Select value={filters.cod_status} onChange={(e) => setF('cod_status', e.target.value)}>
                <option value="">الكل</option>
                {Object.entries(COD_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <Field label="من تاريخ"><Input type="date" value={filters.from} onChange={(e) => setF('from', e.target.value)} /></Field>
            <Field label="إلى تاريخ"><Input type="date" value={filters.to} onChange={(e) => setF('to', e.target.value)} /></Field>
            <Field label="التأخير">
              <Select value={filters.late} onChange={(e) => setF('late', e.target.value)}>
                <option value="">الكل</option>
                <option value="1">المتأخرة فقط</option>
              </Select>
            </Field>
            <div className="flex items-end">
              <Button variant="ghost" icon={<X className="size-4" />} onClick={() => { setFilters({ status: '', zone_id: '', merchant_id: '', driver_id: '', service_type: '', payment_type: '', cod_status: '', from: '', to: '', late: '', sort: 'newest' }); setTab('all'); setParams({}); }}>مسح الفلاتر</Button>
            </div>
          </div>
        )}

        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-brand-100 bg-brand-50 px-4 py-2.5 text-sm">
            <span className="font-semibold text-brand-800">تم تحديد {selected.size}</span>
            <Button size="sm" variant="secondary" icon={<Printer className="size-3.5" />} onClick={() => window.open(`/print/labels?ids=${[...selected].join(',')}`, '_blank')}>طباعة الملصقات</Button>
            {can('shipments.status') && <Button size="sm" variant="secondary" icon={<Filter className="size-3.5" />} onClick={() => setBulk(true)}>تغيير الحالة</Button>}
            {can('dispatch.manage') && <Button size="sm" variant="secondary" onClick={() => nav(`/app/dispatch?ids=${[...selected].join(',')}`)}>إنشاء جولة</Button>}
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>إلغاء التحديد</Button>
          </div>
        )}

        {error ? (
          <div className="p-4"><ErrorBox error={error} onRetry={reload} /></div>
        ) : loading && !data ? (
          <Loading />
        ) : rows.length === 0 ? (
          <Empty title="لا توجد شحنات مطابقة" hint="جرّب تغيير الفلاتر أو البحث" />
        ) : (
          <>
            {/* phones: card list */}
            <div className="md:hidden">
              <label className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5 text-xs text-slate-500">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} className="size-4 accent-brand-600" /> تحديد الكل في الصفحة
              </label>
              <ul className="divide-y divide-slate-100">
                {rows.map((s) => {
                  const late = s.expected_delivery && new Date(s.expected_delivery) < new Date(new Date().toDateString()) && !['delivered', 'returned', 'cancelled'].includes(s.status);
                  return (
                    <li key={s.id} className={cx('flex gap-3 px-4 py-3.5 active:bg-slate-50', selected.has(s.id) && 'bg-brand-50/50')} onClick={() => nav(`/app/shipments/${s.id}`)}>
                      <input type="checkbox" checked={selected.has(s.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(s.id)} className="mt-1 size-4 shrink-0 accent-brand-600" aria-label="تحديد" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className="ltr num text-sm font-semibold text-brand-700">{s.tracking_no}</span>
                          <StatusBadge status={s.status} size="sm" />
                        </div>
                        <div className="mt-1 truncate text-sm font-medium text-slate-800">
                          {s.recipient_name} <span className="font-normal text-slate-400">• {s.recipient_city}{s.recipient_district ? ` — ${s.recipient_district}` : ''}</span>
                        </div>
                        <div className="mt-0.5 truncate text-xs text-slate-500">{s.merchant_name || s.sender_name}{s.driver_name && ` • ${s.driver_name}`}</div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                          {s.cod_amount > 0 ? <span className="num font-semibold text-slate-800">{money(s.cod_amount)}</span> : <span className="text-slate-400">مدفوع</span>}
                          <span className={late ? 'font-semibold text-rose-600' : 'text-slate-500'}>{late && <AlertTriangle className="ml-0.5 inline size-3" />}{date(s.expected_delivery)}</span>
                          {s.attempts > 0 && <span className="text-rose-600">{s.attempts} محاولة</span>}
                          {s.service_type !== 'standard' && <Badge tone={s.service_type === 'same_day' ? 'rose' : 'amber'} className="px-1.5 text-[10px]">{SERVICE_TYPES[s.service_type as keyof typeof SERVICE_TYPES].label}</Badge>}
                          {s.priority !== 'normal' && <Badge tone="rose" className="px-1.5 text-[10px]">{s.priority === 'urgent' ? 'عاجل' : 'مرتفع'}</Badge>}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
            <Table className="hidden md:block">
              <thead>
                <tr>
                  <Th className="w-10"><input type="checkbox" checked={allSelected} onChange={toggleAll} className="size-4 accent-brand-600" /></Th>
                  <Th>رقم التتبع</Th>
                  <Th>المستلم</Th>
                  <Th>المدينة</Th>
                  <Th>الحالة</Th>
                  <Th>المتجر / المرسل</Th>
                  <Th>المندوب</Th>
                  <Th>التحصيل</Th>
                  <Th>التسليم المتوقع</Th>
                  <Th>آخر تحديث</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const late = s.expected_delivery && new Date(s.expected_delivery) < new Date(new Date().toDateString()) && !['delivered', 'returned', 'cancelled'].includes(s.status);
                  return (
                    <tr key={s.id} className={cx('cursor-pointer transition hover:bg-slate-50/80', selected.has(s.id) && 'bg-brand-50/50')} onClick={() => nav(`/app/shipments/${s.id}`)}>
                      <Td className="w-10" ><input type="checkbox" checked={selected.has(s.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(s.id)} className="size-4 accent-brand-600" /></Td>
                      <Td>
                        <Link to={`/app/shipments/${s.id}`} onClick={(e) => e.stopPropagation()} className="ltr num font-semibold text-brand-700 hover:underline">{s.tracking_no}</Link>
                        <div className="mt-0.5 flex items-center gap-1">
                          {s.service_type !== 'standard' && <Badge tone={s.service_type === 'same_day' ? 'rose' : 'amber'} className="px-1.5 text-[10px]">{SERVICE_TYPES[s.service_type as keyof typeof SERVICE_TYPES].label}</Badge>}
                          {s.priority !== 'normal' && <Badge tone="rose" className="px-1.5 text-[10px]">{s.priority === 'urgent' ? 'عاجل' : 'مرتفع'}</Badge>}
                          {s.reference && <span className="text-[11px] text-slate-400">{s.reference}</span>}
                        </div>
                      </Td>
                      <Td>
                        <div className="font-medium text-slate-800">{s.recipient_name}</div>
                        <div className="ltr text-right text-xs text-slate-400">{s.recipient_phone}</div>
                      </Td>
                      <Td>
                        <div>{s.recipient_city}</div>
                        <div className="text-xs text-slate-400">{s.recipient_district}</div>
                      </Td>
                      <Td>
                        <StatusBadge status={s.status} size="sm" />
                        {s.attempts > 0 && <div className="mt-1 text-[11px] text-rose-600">{s.attempts} محاولة</div>}
                      </Td>
                      <Td className="max-w-40 truncate">{s.merchant_name || s.sender_name}</Td>
                      <Td>{s.driver_name || <span className="text-slate-300">—</span>}{s.run_code && <div className="ltr text-right text-[11px] text-slate-400">{s.run_code}</div>}</Td>
                      <Td>
                        {s.cod_amount > 0 ? (
                          <>
                            <div className="num font-semibold text-slate-800">{money(s.cod_amount)}</div>
                            <div className="text-[11px] text-slate-400">{COD_STATUS[s.cod_status as keyof typeof COD_STATUS]}</div>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400">مدفوع</span>
                        )}
                      </Td>
                      <Td className={late ? 'font-semibold text-rose-600' : ''}>
                        {late && <AlertTriangle className="ml-1 inline size-3.5" />}
                        {date(s.expected_delivery)}
                      </Td>
                      <Td className="text-xs text-slate-500">{ago(s.updated_at)}</Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
            <Pagination page={page} size={25} total={data.total} onPage={setPage} />
          </>
        )}
      </Card>
      <BulkStatusModal open={bulk} ids={[...selected]} onClose={() => setBulk(false)} onDone={() => { setBulk(false); setSelected(new Set()); reload(); reloadCounts(); }} />
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} endpoint="/shipments/import" onDone={() => { reload(); reloadCounts(); }} staff />
    </div>
  );
}

function BulkStatusModal({ open, ids, onClose, onDone }: { open: boolean; ids: number[]; onClose: () => void; onDone: () => void }) {
  const [status, setStatus] = useState('at_hub');
  const [note, setNote] = useState('');
  const [result, setResult] = useState<any>(null);
  const { run, busy } = useAction();
  const options = useMemo(() => SHIPMENT_STATUSES.filter((s) => !['delivered', 'out_for_delivery', 'pickup_assigned', 'failed_attempt'].includes(s)), []);
  return (
    <Modal
      open={open}
      onClose={() => { setResult(null); onClose(); }}
      title={`تغيير حالة ${ids.length} شحنة`}
      footer={result ? <Button onClick={() => { setResult(null); onDone(); }}>تم</Button> : <Button loading={busy} onClick={async () => { const r = await run(() => post('/shipments/bulk/status', { ids, status, note })); if (r) setResult(r); }}>تنفيذ</Button>}
    >
      {result ? (
        <div className="space-y-2 text-sm">
          <p className="text-emerald-700">✔ نجح: {result.ok}</p>
          {result.failed > 0 && (
            <>
              <p className="text-rose-700">✖ تعذّر: {result.failed}</p>
              <ul className="max-h-48 overflow-y-auto rounded-xl bg-rose-50 p-3 text-xs text-rose-800">
                {result.results.filter((r: any) => !r.ok).map((r: any) => <li key={r.id}>{r.error}</li>)}
              </ul>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <Field label="الحالة الجديدة">
            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              {options.map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
            </Select>
          </Field>
          <Field label="ملاحظة (تظهر في سجل الشحنة)"><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <p className="text-xs text-slate-500">لتسليم أو إخراج الشحنات للتوصيل استخدم شاشة التوزيع والجولات أو تطبيق المندوب.</p>
        </div>
      )}
    </Modal>
  );
}
