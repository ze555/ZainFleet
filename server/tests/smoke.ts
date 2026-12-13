/**
 * End-to-end smoke test against a running server (with demo data loaded).
 *   BASE_URL=http://localhost:8080 npm test
 * Exercises every role and the full shipment lifecycle: create → receive → dispatch → deliver (OTP) → cash → settlement.
 */
const BASE = process.env.BASE_URL || 'http://localhost:8080';
let passed = 0;
let failed = 0;

async function call(method: string, path: string, opts: { token?: string; body?: unknown; headers?: Record<string, string>; expect?: number } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}), ...(opts.headers || {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  const data: any = ct.includes('json') ? await res.json() : await res.text();
  const expect = opts.expect ?? (method === 'POST' ? -1 : 200);
  const ok = expect === -1 ? res.status >= 200 && res.status < 300 : res.status === expect;
  if (!ok) throw new Error(`${method} ${path} → ${res.status} ${typeof data === 'string' ? data.slice(0, 200) : JSON.stringify(data).slice(0, 300)}`);
  return data;
}

async function step(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✔ ${name}`);
  } catch (e: any) {
    failed++;
    console.log(`  ✖ ${name}\n      ${e.message}`);
  }
}

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

const login = async (email: string, password: string) => (await call('POST', '/api/auth/login', { body: { email, password } })).token as string;

async function main() {
  console.log(`Smoke test → ${BASE}`);
  const t: Record<string, string> = {};

  await step('health', async () => { const h = await call('GET', '/health'); assert(h.status === 'ok', 'health not ok'); });
  await step('SPA shell served', async () => { const html = await call('GET', '/track'); assert(String(html).includes('<div id="root">'), 'no root'); });
  await step('public config & quote', async () => {
    const c = await call('GET', '/api/public/config');
    assert(c.zones.length > 0, 'no zones');
    const q = await call('POST', '/api/public/quote', { body: { zone_id: c.zones[0].id, weight_kg: 2, service_type: 'express', cod_amount: 100 } });
    assert(q.total > 0, 'quote total');
  });

  await step('login all roles', async () => {
    t.admin = await login('admin@zainfleet.demo', 'Admin@123');
    t.ops = await login('ops@zainfleet.demo', 'Manager@123');
    t.dispatch = await login('dispatch@zainfleet.demo', 'Dispatch@123');
    t.wh = await login('warehouse@zainfleet.demo', 'Warehouse@123');
    t.fin = await login('finance@zainfleet.demo', 'Finance@123');
    t.support = await login('support@zainfleet.demo', 'Support@123');
    t.driver = await login('driver1@zainfleet.demo', 'Driver@123');
    t.merchant = await login('merchant@zainfleet.demo', 'Merchant@123');
  });
  await step('wrong password rejected', async () => { await call('POST', '/api/auth/login', { body: { email: 'admin@zainfleet.demo', password: 'nope' }, expect: 401 }); });
  await step('RBAC: driver cannot list staff shipments', async () => { await call('GET', '/api/shipments', { token: t.driver, expect: 403 }); });
  await step('RBAC: merchant cannot read finance', async () => { await call('GET', '/api/finance/summary', { token: t.merchant, expect: 403 }); });

  const staffGets = [
    '/api/auth/me', '/api/reports/dashboard', '/api/reports/overview', '/api/reports/drivers', '/api/reports/merchants', '/api/reports/branches',
    '/api/shipments?page=1', '/api/shipments/counts', '/api/dispatch/board', '/api/dispatch/runs', '/api/fleet/drivers', '/api/fleet/vehicles',
    '/api/network/branches', '/api/network/zones', '/api/merchants', '/api/pickups', '/api/finance/summary', '/api/finance/driver-cash',
    '/api/finance/handovers', '/api/finance/settlements', '/api/finance/settlements/eligible', '/api/tickets', '/api/live/map',
    '/api/admin/users', '/api/admin/settings', '/api/admin/audit', '/api/admin/messages', '/api/admin/system', '/api/notifications',
  ];
  await step(`admin GET endpoints (${staffGets.length})`, async () => { for (const p of staffGets) await call('GET', p, { token: t.admin }); });
  await step('CSV exports', async () => {
    const csv = await call('GET', '/api/shipments?format=csv&status=delivered', { token: t.admin });
    assert(String(csv).includes('رقم التتبع'), 'csv header');
    await call('GET', '/api/reports/drivers?format=csv', { token: t.admin });
  });

  // ---- lifecycle ----
  const config = await call('GET', '/api/public/config');
  const tripoliZone = (await call('GET', '/api/network/zones', { token: t.admin })).find((z: any) => z.code?.startsWith('TIP')) ?? config.zones[0];
  const me = await call('GET', '/api/auth/me', { token: t.driver });
  let shipment: any;
  let otp = '';
  await step('create shipment (staff, COD)', async () => {
    shipment = await call('POST', '/api/shipments', {
      token: t.ops,
      body: { sender_name: 'متجر الاختبار', sender_phone: '0910000001', recipient_name: 'مستلم تجريبي', recipient_phone: '0921112233', zone_id: tripoliZone.id, recipient_address: 'حي الاختبار، شارع 1', payment_type: 'cod', cod_amount: 150, weight_kg: 2 },
    });
    assert(/^[A-Z]{2}\d+/.test(shipment.tracking_no), 'tracking format');
  });
  await step('public tracking masks personal data', async () => {
    const pub = await call('GET', `/api/public/track/${shipment.tracking_no}`);
    assert(pub.shipment?.status === 'created' || pub.status === 'created', 'status');
    assert(!JSON.stringify(pub).includes('0921112233'), 'phone leaked');
  });
  await step('recipient verifies phone → track token', async () => {
    const v = await call('POST', `/api/public/track/${shipment.tracking_no}/verify`, { body: { phone_last4: '2233' } });
    assert(v.token, 'no token');
  });
  await step('warehouse scan receive', async () => {
    const r = await call('POST', '/api/scan', { token: t.wh, body: { code: shipment.tracking_no, action: 'receive' } });
    assert(r.shipment.status === 'at_hub', `status ${r.shipment.status}`);
  });
  let runId = 0;
  await step('dispatch run + start', async () => {
    const run = await call('POST', '/api/dispatch/runs', { token: t.dispatch, body: { type: 'delivery', driver_id: me.user?.id ?? me.id, shipment_ids: [shipment.id], start_now: true } });
    runId = run.id;
    const d = await call('GET', `/api/shipments/${shipment.id}`, { token: t.ops });
    assert(d.status === 'out_for_delivery', `status ${d.status}`);
    otp = d.otp_code;
  });
  await step('driver sees task (without OTP)', async () => {
    const tasks = await call('GET', '/api/driver/tasks', { token: t.driver });
    assert(tasks.some((x: any) => x.id === shipment.id), 'task missing');
    const det = await call('GET', `/api/driver/shipments/${shipment.id}`, { token: t.driver });
    assert(!('otp_code' in det), 'otp leaked to driver');
  });
  await step('driver location ping', async () => { await call('POST', '/api/driver/location', { token: t.driver, body: { lat: 32.86, lng: 13.19, speed: 30 } }); });
  await step('deliver rejects wrong OTP', async () => {
    await call('POST', `/api/driver/shipments/${shipment.id}/deliver`, { token: t.driver, body: { method: 'otp', otp: '0000' === otp ? '1111' : '0000', cod_confirmed: true }, expect: 400 });
  });
  await step('deliver with OTP + COD', async () => {
    const r = await call('POST', `/api/driver/shipments/${shipment.id}/deliver`, { token: t.driver, body: { method: 'otp', otp, cod_confirmed: true, lat: 32.86, lng: 13.19 } });
    assert(r.status === 'delivered', 'not delivered');
    const d = await call('GET', `/api/shipments/${shipment.id}`, { token: t.ops });
    assert(d.cod_status === 'collected', `cod ${d.cod_status}`);
  });
  await step('recipient rates delivery', async () => {
    const v = await call('POST', `/api/public/track/${shipment.tracking_no}/verify`, { body: { phone_last4: '2233' } });
    await call('POST', `/api/public/track/${shipment.tracking_no}/rate`, { headers: { 'X-Track-Token': v.token }, body: { rating: 5, feedback: 'ممتاز' } });
  });
  await step('cash handover by accountant', async () => {
    const h = await call('POST', '/api/finance/handovers', { token: t.fin, body: { driver_id: me.user?.id ?? me.id } });
    assert(h.status === 'confirmed', 'handover');
  });
  await step('run detail + print data', async () => { await call('GET', `/api/dispatch/runs/${runId}`, { token: t.dispatch }); });

  // ---- merchant portal ----
  let ms: any;
  await step('portal dashboard & create shipment', async () => {
    await call('GET', '/api/portal/dashboard', { token: t.merchant });
    ms = await call('POST', '/api/portal/shipments', { token: t.merchant, body: { recipient_name: 'عميل البوابة', recipient_phone: '0919998877', zone_id: tripoliZone.id, recipient_address: 'عنوان', payment_type: 'prepaid' } });
    assert(ms.merchant_id, 'merchant id');
  });
  await step('portal import CSV rows', async () => {
    const r = await call('POST', '/api/portal/shipments/import', { token: t.merchant, body: { rows: [{ recipient_name: 'أ', recipient_phone: '0911231234', city: tripoliZone.name.replace('—', ' - '), recipient_address: 'x' }, { recipient_name: 'ب', recipient_phone: '091', city: 'مدينة غير موجودة', recipient_address: 'y' }] } });
    assert(r.created.length === 1 && r.errors.length === 1, `import ${JSON.stringify(r)}`);
  });
  await step('portal cancel + pickups + tickets + finance + api key', async () => {
    await call('POST', `/api/portal/shipments/${ms.id}/cancel`, { token: t.merchant });
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    await call('POST', '/api/portal/pickups', { token: t.merchant, body: { pickup_date: tomorrow, est_pieces: 3 } });
    const tk = await call('POST', '/api/portal/tickets', { token: t.merchant, body: { subject: 'اختبار', body: 'تفاصيل', category: 'other' } });
    await call('POST', `/api/tickets/${tk.id}/reply`, { token: t.support, body: { body: 'تم الاطلاع' } });
    await call('GET', '/api/portal/finance', { token: t.merchant });
    const k = await call('GET', '/api/portal/api-key', { token: t.merchant });
    assert(k.api_key, 'api key');
    const v1 = await call('POST', '/api/v1/shipments', { headers: { 'X-API-Key': k.api_key }, body: { reference: `SMOKE-${Date.now()}`, recipient_name: 'API', recipient_phone: '0921110000', city: tripoliZone.name, recipient_address: 'api st' } });
    assert(v1.tracking_no, 'v1 create');
    await call('GET', `/api/v1/shipments/${v1.tracking_no}`, { headers: { 'X-API-Key': k.api_key } });
    await call('GET', '/api/v1/zones', { headers: { 'X-API-Key': 'bad' }, expect: 401 });
  });

  await step('settlement for merchant', async () => {
    const el = await call('GET', '/api/finance/settlements/eligible', { token: t.fin });
    if (el.length) {
      const st = await call('POST', '/api/finance/settlements', { token: t.fin, body: { merchant_id: el[0].merchant_id } });
      await call('POST', `/api/finance/settlements/${st.id}/status`, { token: t.fin, body: { status: 'paid', payment_ref: 'TRX-1' } });
    }
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
