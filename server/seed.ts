/**
 * Demo data generator — realistic logistics operation in Tripoli and western Libya (fictitious names & numbers).
 * Run directly:  npm run seed          (only if DB is empty)
 *                npm run seed:reset    (wipes ALL data and re-seeds)
 */
import type pg from 'pg';
import { pathToFileURL } from 'node:url';
import { pool, migrate } from './lib/db.js';
import { hashPassword } from './lib/auth.js';
import { generateTrackingNo, newOtp } from './services/shipments.js';
import { computePrice, haversineKm, FAILURE_REASONS, type ShipmentStatus } from '../shared/domain.js';
import { DEFAULT_SETTINGS } from './services/settings.js';
import { orderStops } from './routes/dispatch.js';

/** Bump when the demo dataset changes: a demo deployment re-seeds itself once (see maybeReseedDemo). */
export const DEMO_DATA_VERSION = 'ly-2';

// ---------- deterministic PRNG ----------
let seedState = 20261212;
const rand = () => {
  seedState = (seedState * 1664525 + 1013904223) % 4294967296;
  return seedState / 4294967296;
};
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];
const between = (a: number, b: number) => a + rand() * (b - a);
const int = (a: number, b: number) => Math.floor(between(a, b + 1));
const chance = (p: number) => rand() < p;
// Libyan mobile numbers: 091 / 093 (Almadar) • 092 / 094 (Libyana)
const phone = () => `09${pick([1, 1, 2, 2, 3, 4])}${String(int(1000000, 9999999))}`;
// Libyan national number: 1 (male) / 2 (female) + birth year + 7 digits
const nationalNo = (male = true) => `${male ? 1 : 2}${int(1975, 2003)}${int(1000000, 9999999)}`;
// Libyan IBAN: LY + 2 check digits + 3 bank + 3 branch + 15 account digits (25 characters)
const iban = () => `LY${int(10, 99)}${String(int(1, 30)).padStart(3, '0')}${String(int(1, 99)).padStart(3, '0')}${int(100000000, 999999999)}${int(100000, 999999)}`;

const FIRST_M = ['محمد', 'أحمد', 'علي', 'عبدالسلام', 'مصطفى', 'صالح', 'عمر', 'خالد', 'أسامة', 'معاذ', 'مهند', 'طارق', 'عبدالرحمن', 'إبراهيم', 'حمزة', 'عبدالحكيم', 'فرج', 'المهدي'];
const FIRST_F = ['فاطمة', 'أسماء', 'مروة', 'هاجر', 'ريم', 'آمنة', 'خديجة', 'سارة', 'نسرين', 'رحاب', 'إيمان', 'سلمى', 'هبة', 'أميرة', 'منى', 'عائشة'];
const LAST = ['الطرابلسي', 'المصراتي', 'الزاوي', 'الغرياني', 'الترهوني', 'الورفلي', 'الزنتاني', 'الفيتوري', 'القماطي', 'الشريف', 'الككلي', 'السويحلي', 'الجنزوري', 'التاجوري', 'بن عمران', 'القرقني', 'الشيباني', 'المغربي'];
const personName = () => `${chance(0.5) ? pick(FIRST_M) : pick(FIRST_F)} ${pick(LAST)}`;

// districts per zone (keys = zone codes; branch codes double as their city's list)
const DISTRICTS: Record<string, string[]> = {
  'TIP-C': ['الظهرة', 'بن عاشور', 'فشلوم', 'زاوية الدهماني', 'باب بن غشير', 'ميزران'],
  'TIP-W': ['قرقارش', 'حي الأندلس', 'السراج', 'جنزور', 'قرجي', 'غوط الشعال', 'الدريبي'],
  'TIP-E': ['سوق الجمعة', 'عرادة', 'تاجوراء', 'النوفليين', 'الفرناج'],
  'TIP-S': ['أبوسليم', 'الهضبة الخضراء', 'عين زارة', 'صلاح الدين', 'طريق المطار', 'خلة الفرجان'],
  TIP: ['الظهرة', 'بن عاشور', 'حي الأندلس', 'قرقارش', 'سوق الجمعة', 'الهضبة الخضراء', 'طريق المطار', 'السراج'],
  ZAW: ['وسط المدينة', 'الحرشة', 'جودائم'],
  SBR: ['وسط المدينة', 'دحمان', 'العلالقة'],
  SRM: ['وسط المدينة'],
  ZWR: ['وسط المدينة'],
  AZZ: ['وسط المدينة'],
  GHR: ['وسط المدينة', 'القواسم', 'تغسات', 'أبوغيلان'],
  YFR: ['وسط المدينة', 'القلعة'],
  TRH: ['وسط المدينة', 'الداوون'],
  KMS: ['وسط المدينة', 'سوق الخميس', 'لبدة'],
  ZLT: ['وسط المدينة', 'الدافنية'],
  MRA: ['وسط المدينة', 'قصر أحمد', 'الزروق', 'الغيران', 'زاوية المحجوب'],
};
const TRIPOLI_STREETS = ['شارع عمر المختار', 'شارع الجمهورية', 'طريق الشط', 'شارع النصر', 'طريق المطار', 'شارع الجرابة', 'شارع بن عاشور', 'شارع ميزران', 'طريق السكة', 'شارع الزاوية', 'شارع الاستقلال'];
const TOWN_STREETS = ['الشارع الرئيسي', 'الطريق الساحلي', 'شارع عمر المختار', 'شارع الجمهورية', 'شارع المدارس'];
/** A street that exists in the kind of place (Tripoli zones / branch TIP get Tripoli streets). */
const street = (code: string, avoid?: string) => pick((code === 'TIP' || code.startsWith('TIP-') ? TRIPOLI_STREETS : TOWN_STREETS).filter((x) => x !== avoid));
const CONTENTS = ['ملابس', 'عطور', 'هواتف وإكسسوارات', 'أدوية ومستلزمات', 'كتب', 'ألعاب أطفال', 'أدوات منزلية', 'حلويات وهدايا', 'مستحضرات تجميل', 'أحذية', 'إلكترونيات', 'مستندات'];

// Coordinates are kept inland (the coast lies to the north of every point).
const BRANCHES = [
  { code: 'TIP', name: 'مركز طرابلس الرئيسي', city: 'طرابلس', type: 'hub', lat: 32.8290, lng: 13.1780, area: '021', address: 'طرابلس — طريق المطار، المنطقة الصناعية', manager: 'م. عبدالسلام القماطي' },
  { code: 'ZAW', name: 'فرع الزاوية', city: 'الزاوية', type: 'branch', lat: 32.7470, lng: 12.7320, area: '023', address: 'الزاوية — الطريق الساحلي، قرب الجزيرة', manager: 'أ. أسامة الزاوي' },
  { code: 'MRA', name: 'فرع مصراتة', city: 'مصراتة', type: 'branch', lat: 32.3580, lng: 15.0820, area: '051', address: 'مصراتة — طريق طرابلس، المنطقة الصناعية', manager: 'أ. مهند السويحلي' },
  { code: 'GHR', name: 'فرع غريان', city: 'غريان', type: 'branch', lat: 32.1700, lng: 13.0200, area: '041', address: 'غريان — الطريق العام، وسط المدينة', manager: 'أ. عمر الغرياني' },
  { code: 'KMS', name: 'فرع الخمس', city: 'الخمس', type: 'branch', lat: 32.6420, lng: 14.2580, area: '031', address: 'الخمس — الطريق الساحلي، مدخل المدينة الغربي', manager: 'أ. صالح الترهوني' },
] as const;

// base prices in Libyan dinars; r = scatter radius in degrees around the zone centre
const ZONES = [
  { code: 'TIP-C', name: 'طرابلس — المركز', region: 'طرابلس', branch: 'TIP', lat: 32.8750, lng: 13.1950, r: 0.018, base: 10, sla: 1, w: 14 },
  { code: 'TIP-W', name: 'طرابلس — غرب', region: 'طرابلس', branch: 'TIP', lat: 32.8350, lng: 13.0900, r: 0.020, base: 10, sla: 1, w: 12 },
  { code: 'TIP-E', name: 'طرابلس — شرق', region: 'طرابلس', branch: 'TIP', lat: 32.8580, lng: 13.2700, r: 0.025, base: 10, sla: 1, w: 11 },
  { code: 'TIP-S', name: 'طرابلس — جنوب', region: 'طرابلس', branch: 'TIP', lat: 32.8200, lng: 13.2000, r: 0.025, base: 10, sla: 1, w: 10 },
  { code: 'ZAW', name: 'الزاوية', region: 'الزاوية', branch: 'ZAW', lat: 32.7470, lng: 12.7320, r: 0.012, base: 15, sla: 1, w: 7 },
  { code: 'SRM', name: 'صرمان', region: 'الزاوية', branch: 'ZAW', lat: 32.7480, lng: 12.5720, r: 0.008, base: 15, sla: 2, w: 3 },
  { code: 'SBR', name: 'صبراتة', region: 'الزاوية', branch: 'ZAW', lat: 32.7760, lng: 12.4900, r: 0.008, base: 15, sla: 2, w: 3 },
  { code: 'ZWR', name: 'زوارة', region: 'النقاط الخمس', branch: 'ZAW', lat: 32.9180, lng: 12.0900, r: 0.008, base: 20, sla: 2, w: 2 },
  { code: 'AZZ', name: 'العزيزية', region: 'الجفارة', branch: 'TIP', lat: 32.5300, lng: 13.0200, r: 0.010, base: 15, sla: 1, w: 3 },
  { code: 'GHR', name: 'غريان', region: 'الجبل الغربي', branch: 'GHR', lat: 32.1700, lng: 13.0200, r: 0.012, base: 20, sla: 2, w: 4 },
  { code: 'YFR', name: 'يفرن', region: 'الجبل الغربي', branch: 'GHR', lat: 32.0630, lng: 12.5270, r: 0.008, base: 25, sla: 3, w: 2 },
  { code: 'TRH', name: 'ترهونة', region: 'المرقب', branch: 'KMS', lat: 32.4350, lng: 13.6340, r: 0.010, base: 18, sla: 2, w: 2 },
  { code: 'KMS', name: 'الخمس', region: 'المرقب', branch: 'KMS', lat: 32.6350, lng: 14.2580, r: 0.010, base: 18, sla: 2, w: 4 },
  { code: 'ZLT', name: 'زليتن', region: 'المرقب', branch: 'KMS', lat: 32.4560, lng: 14.5650, r: 0.010, base: 20, sla: 2, w: 3 },
  { code: 'MRA', name: 'مصراتة', region: 'مصراتة', branch: 'MRA', lat: 32.3580, lng: 15.0820, r: 0.015, base: 25, sla: 2, w: 6 },
];

const MERCHANTS = [
  { name: 'متجر أناقة للأزياء', contact: 'مروة الطرابلسي', city: 'طرابلس', branch: 'TIP', disc: 10, content: 'ملابس', cod: 0.75 },
  { name: 'دار العود للعطور', contact: 'عبدالسلام القماطي', city: 'طرابلس', branch: 'TIP', disc: 8, content: 'عطور', cod: 0.6 },
  { name: 'تقنية بلس للإلكترونيات', contact: 'مصطفى السويحلي', city: 'مصراتة', branch: 'MRA', disc: 12, content: 'إلكترونيات', cod: 0.5 },
  { name: 'صيدلية الشفاء أونلاين', contact: 'آمنة الككلي', city: 'طرابلس', branch: 'TIP', disc: 5, content: 'أدوية ومستلزمات', cod: 0.3 },
  { name: 'حلويات المدينة القديمة', contact: 'خالد الزاوي', city: 'الزاوية', branch: 'ZAW', disc: 0, content: 'حلويات وهدايا', cod: 0.4 },
  { name: 'مكتبة المعرفة', contact: 'علي الغرياني', city: 'غريان', branch: 'GHR', disc: 5, content: 'كتب', cod: 0.5 },
  { name: 'عالم الأطفال', contact: 'هاجر الفيتوري', city: 'طرابلس', branch: 'TIP', disc: 7, content: 'ألعاب أطفال', cod: 0.7 },
  { name: 'منزل وديكور', contact: 'طارق المغربي', city: 'الخمس', branch: 'KMS', disc: 6, content: 'أدوات منزلية', cod: 0.65 },
];

const DRIVERS = [
  { name: 'أحمد الورفلي', branch: 'TIP', vehicle: 'van' }, { name: 'محمد الجنزوري', branch: 'TIP', vehicle: 'van' },
  { name: 'علي التاجوري', branch: 'TIP', vehicle: 'motorcycle' }, { name: 'معاذ الشريف', branch: 'TIP', vehicle: 'car' },
  { name: 'حمزة بن عمران', branch: 'TIP', vehicle: 'van' }, { name: 'عبدالحكيم القرقني', branch: 'TIP', vehicle: 'motorcycle' },
  { name: 'فرج الزاوي', branch: 'ZAW', vehicle: 'van' }, { name: 'إبراهيم الشيباني', branch: 'ZAW', vehicle: 'car' },
  { name: 'المهدي الزنتاني', branch: 'ZAW', vehicle: 'motorcycle' }, { name: 'أسامة المصراتي', branch: 'MRA', vehicle: 'van' },
  { name: 'طارق السويحلي', branch: 'MRA', vehicle: 'car' }, { name: 'صالح الغرياني', branch: 'GHR', vehicle: 'van' },
  { name: 'عمر الفيتوري', branch: 'GHR', vehicle: 'car' }, { name: 'خالد الترهوني', branch: 'KMS', vehicle: 'van' },
  { name: 'مصطفى الككلي', branch: 'TIP', vehicle: 'truck' },
];

const STAFF = [
  { name: 'مدير النظام', email: 'admin@zainfleet.demo', role: 'admin', pass: 'Admin@123', branch: 'TIP' },
  { name: 'عبدالسلام القماطي', email: 'ops@zainfleet.demo', role: 'manager', pass: 'Manager@123', branch: 'TIP' },
  { name: 'ريم الطرابلسي', email: 'dispatch@zainfleet.demo', role: 'dispatcher', pass: 'Dispatch@123', branch: 'TIP' },
  { name: 'إبراهيم المغربي', email: 'warehouse@zainfleet.demo', role: 'warehouse', pass: 'Warehouse@123', branch: 'TIP' },
  { name: 'أسامة الزاوي', email: 'warehouse.zaw@zainfleet.demo', role: 'warehouse', pass: 'Warehouse@123', branch: 'ZAW' },
  { name: 'نسرين الشريف', email: 'finance@zainfleet.demo', role: 'accountant', pass: 'Finance@123', branch: 'TIP' },
  { name: 'هبة الككلي', email: 'support@zainfleet.demo', role: 'support', pass: 'Support@123', branch: 'TIP' },
] as const;
const DISPATCHER_NAME = STAFF[2].name;
const SUPPORT_NAME = STAFF[6].name;

/** A point near a zone centre, biased inland (south) so it never lands in the sea. */
const scatter = (z: { lat: number; lng: number; r: number }) => ({ lat: z.lat + between(-z.r, z.r * 0.3), lng: z.lng + between(-z.r, z.r) });

export async function seedDemo(opts: { reset?: boolean } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (opts.reset) {
      await client.query(`TRUNCATE settings, branches, zones, merchants, users, vehicles, drivers, runs, cash_handovers, settlements, pickup_requests,
        shipments, shipment_events, location_pings, tickets, ticket_messages, notifications, message_log, audit_log, counters RESTART IDENTITY CASCADE`);
    }
    await seed(client);
    await client.query(`INSERT INTO settings(key, value) VALUES ('demo_data_version', $1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [JSON.stringify(DEMO_DATA_VERSION)]);
    await client.query('COMMIT');
    console.log('[seed] demo data loaded ✔');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Demo deployments only: when the bundled demo dataset changed (DEMO_DATA_VERSION), wipe and reload it once.
 * Never runs when SEED_DEMO=false or DEMO_MODE=false, nor on a system without the demo administrator.
 */
export async function maybeReseedDemo() {
  if (process.env.SEED_DEMO === 'false' || process.env.DEMO_MODE === 'false') return;
  const demo = (await pool.query(`SELECT 1 FROM users WHERE email='admin@zainfleet.demo' LIMIT 1`)).rowCount;
  if (!demo) return;
  const v = (await pool.query(`SELECT value FROM settings WHERE key='demo_data_version'`)).rows[0]?.value;
  if (v === DEMO_DATA_VERSION) return;
  console.log(`[seed] demo dataset updated (${v ?? 'none'} → ${DEMO_DATA_VERSION}) — reloading demo data…`);
  await seedDemo({ reset: true });
}

/** Production bootstrap: an empty system with company settings and one administrator. */
export async function seedAdminOnly() {
  const email = (process.env.ADMIN_EMAIL || 'admin@zainfleet.demo').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || 'Admin@123';
  await pool.query(`INSERT INTO settings(key, value) VALUES ('company', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify(DEFAULT_SETTINGS)]);
  await pool.query(`INSERT INTO users(name,email,password_hash,role) VALUES ($1,$2,$3,'admin') ON CONFLICT DO NOTHING`, ['مدير النظام', email, hashPassword(password)]);
  console.log(`[seed] created administrator ${email} — change the password after first login`);
}

async function seed(c: pg.PoolClient) {
  const now = new Date();
  const ins = async (sql: string, params: unknown[]) => (await c.query(sql, params)).rows[0];
  await c.query(`INSERT INTO settings(key, value) VALUES ('company', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify(DEFAULT_SETTINGS)]);

  // ---------- network ----------
  const branchId: Record<string, number> = {};
  const branchGeo: Record<string, { lat: number; lng: number }> = {};
  for (const b of BRANCHES) {
    const r = await ins(`INSERT INTO branches(code,name,city,type,address,phone,manager_name,lat,lng) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [
      b.code, b.name, b.city, b.type, b.address, `${b.area}${int(3300000, 4899999)}`, b.manager, b.lat, b.lng,
    ]);
    branchId[b.code] = r.id;
    branchGeo[b.code] = { lat: b.lat, lng: b.lng };
  }
  const zoneRows: any[] = [];
  for (const z of ZONES) {
    const r = await ins(
      `INSERT INTO zones(code,name,region,branch_id,base_price,included_kg,per_kg,express_extra,same_day_extra,cod_fee_pct,cod_fee_min,sla_days,lat,lng)
       VALUES ($1,$2,$3,$4,$5,3,2,10,$6,1.5,3,$7,$8,$9) RETURNING *`,
      [z.code, z.name, z.region, branchId[z.branch], z.base, z.region === 'طرابلس' ? 15 : 25, z.sla, z.lat, z.lng],
    );
    zoneRows.push({ ...r, w: z.w, r: z.r, branchCode: z.branch });
  }
  const zoneWeighted = zoneRows.flatMap((z) => Array(z.w).fill(z));

  // ---------- staff ----------
  const staffIds: Record<string, number> = {};
  for (const s of STAFF) {
    const r = await ins(`INSERT INTO users(name,email,phone,password_hash,role,branch_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [
      s.name, s.email, phone(), hashPassword(s.pass), s.role, branchId[s.branch],
    ]);
    staffIds[s.email] = r.id;
  }
  const dispatcherId = staffIds['dispatch@zainfleet.demo'];
  const warehouseIds: Record<string, number> = { TIP: staffIds['warehouse@zainfleet.demo'], ZAW: staffIds['warehouse.zaw@zainfleet.demo'] };

  // ---------- fleet ----------
  const MODELS: Record<string, string[]> = { van: ['هيونداي H1', 'تويوتا هايس', 'كيا بونجو'], car: ['هيونداي أكسنت', 'كيا ريو'], motorcycle: ['هوندا CB150', 'ياماها YBR'], truck: ['إيسوزو NPR'] };
  const CAP: Record<string, number> = { van: 900, car: 250, motorcycle: 40, truck: 3500 };
  const drivers: { id: number; branch: string; name: string; vehicleId: number }[] = [];
  const pwd = hashPassword('Driver@123');
  for (let i = 0; i < DRIVERS.length; i++) {
    const d = DRIVERS[i];
    const plate = `${int(1, 99)}-${int(100000, 999999)}`;
    const v = await ins(
      `INSERT INTO vehicles(plate,type,model,year,color,capacity_kg,branch_id,status,odometer_km,insurance_expiry,license_expiry,last_service_at)
       VALUES ($1,$2,$3,$4,'أبيض',$5,$6,'active',$7,$8,$9,$10) RETURNING id`,
      [plate, d.vehicle, pick(MODELS[d.vehicle]), int(2019, 2025), CAP[d.vehicle], branchId[d.branch], int(12000, 160000),
        isoDate(addDays(now, int(-10, 300))), isoDate(addDays(now, int(20, 500))), isoDate(addDays(now, -int(10, 120)))],
    );
    const u = await ins(`INSERT INTO users(name,email,phone,password_hash,role,branch_id) VALUES ($1,$2,$3,$4,'driver',$5) RETURNING id`, [
      d.name, `driver${i + 1}@zainfleet.demo`, phone(), pwd, branchId[d.branch],
    ]);
    const g = branchGeo[d.branch];
    await c.query(
      `INSERT INTO drivers(user_id,branch_id,vehicle_id,employee_no,national_id,license_no,license_expiry,status,commission_per_delivery,last_lat,last_lng,last_seen_at,location_source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'simulator')`,
      [u.id, branchId[d.branch], v.id, `EMP-${1001 + i}`, nationalNo(), `DL-${int(100000, 999999)}`, isoDate(addDays(now, int(60, 900))),
        i % 7 === 6 ? 'offline' : 'available', d.vehicle === 'motorcycle' ? 6 : 8, g.lat + between(-0.008, 0.002), g.lng + between(-0.008, 0.008), addMinutes(now, -int(1, 50))],
    );
    drivers.push({ id: u.id, branch: d.branch, name: d.name, vehicleId: v.id });
  }
  // spare vehicles
  for (const [type, br, status] of [['van', 'TIP', 'maintenance'], ['truck', 'ZAW', 'active'], ['car', 'MRA', 'inactive']] as const) {
    await c.query(`INSERT INTO vehicles(plate,type,model,year,color,capacity_kg,branch_id,status,odometer_km,insurance_expiry) VALUES ($1,$2,$3,2022,'أبيض',$4,$5,$6,$7,$8)`, [
      `${int(1, 99)}-${int(100000, 999999)}`, type, pick(MODELS[type]), CAP[type], branchId[br], status, int(30000, 90000), isoDate(addDays(now, status === 'maintenance' ? 12 : 200)),
    ]);
  }
  const driversOf = (code: string) => drivers.filter((d) => d.branch === code);

  // ---------- merchants ----------
  const merchants: any[] = [];
  for (let i = 0; i < MERCHANTS.length; i++) {
    const m = MERCHANTS[i];
    const g = branchGeo[m.branch];
    const r = await ins(
      `INSERT INTO merchants(code,name,contact_name,phone,email,city,address,lat,lng,discount_pct,settlement_cycle,bank_name,iban,api_key,created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [`M-${String(i + 1).padStart(4, '0')}`, m.name, m.contact, phone(), `store${i + 1}@merchant.demo`, m.city, (() => { const d = pick(DISTRICTS[m.branch]); return `${m.city} — ${d}، ${street(m.branch, d)}`; })(),
        g.lat + between(-0.012, 0.004), g.lng + between(-0.012, 0.012), m.disc, pick(['weekly', 'weekly', 'biweekly', 'monthly']), pick(['مصرف الجمهورية', 'مصرف الوحدة', 'مصرف التجارة والتنمية', 'المصرف التجاري الوطني', 'مصرف الصحارى', 'مصرف شمال أفريقيا']),
        iban(), `zf_live_demo${String(i + 1).padStart(2, '0')}${'x'.repeat(20)}`,
        addDays(now, -int(90, 400))],
    );
    merchants.push({ ...r, branch: m.branch, content: m.content, codRate: m.cod });
    await c.query(`INSERT INTO users(name,email,phone,password_hash,role,merchant_id) VALUES ($1,$2,$3,$4,'merchant',$5)`, [
      m.contact, i === 0 ? 'merchant@zainfleet.demo' : `store${i + 1}@merchant.demo`, r.phone, hashPassword('Merchant@123'), r.id,
    ]);
  }
  await c.query(`INSERT INTO counters(name,value) VALUES ('merchant', $1)`, [MERCHANTS.length]);

  // ---------- shipments ----------
  const counters: Record<string, number> = {};
  const code = (prefix: string, name: string) => {
    counters[name] = (counters[name] || 0) + 1;
    return `${prefix}-${String(counters[name]).padStart(5, '0')}`;
  };
  const events: unknown[][] = [];
  const ev = (sid: number, status: string, title: string, at: Date, o: { desc?: string | null; branch?: string | null; user?: number | null; actor?: string | null; lat?: number; lng?: number; pub?: boolean } = {}) =>
    events.push([sid, status, title, o.desc ?? null, o.branch ? branchId[o.branch] : null, o.user ?? null, o.actor ?? null, o.lat ?? null, o.lng ?? null, o.pub ?? true, at]);
  const PUB: Record<string, string> = {
    created: 'تم تسجيل الشحنة', pickup_assigned: 'المندوب في الطريق لاستلام الشحنة', picked_up: 'تم استلام الشحنة من المرسل', at_hub: 'الشحنة في مركز الفرز',
    in_transit: 'الشحنة في الطريق إلى مدينتك', out_for_delivery: 'الشحنة مع المندوب في الطريق إليك', delivered: 'تم تسليم الشحنة', failed_attempt: 'تعذّر التسليم — ستتم إعادة المحاولة',
    returning: 'الشحنة في طريق العودة للمرسل', returned: 'أُعيدت الشحنة للمرسل', cancelled: 'أُلغيت الشحنة', on_hold: 'الشحنة معلّقة مؤقتاً',
  };

  interface Plan { daysAgo: number; final: ShipmentStatus; live?: 'ofd' | 'ready' | 'planned' | 'pickup' | 'created' | 'transit_today' }
  const plans: Plan[] = [];
  for (let d = 59; d >= 1; d--) {
    const day = addDays(now, -d);
    const n = day.getDay() === 5 ? int(4, 7) : int(9, 15) + Math.floor((60 - d) / 12);
    for (let i = 0; i < n; i++) {
      let final: ShipmentStatus;
      const r = rand();
      if (d >= 7) final = r < 0.87 ? 'delivered' : r < 0.94 ? 'returned' : r < 0.97 ? 'cancelled' : 'delivered';
      else if (d >= 3) final = r < 0.68 ? 'delivered' : r < 0.74 ? 'returning' : r < 0.79 ? 'on_hold' : r < 0.86 ? 'at_hub' : r < 0.91 ? 'failed_attempt' : r < 0.95 ? 'returned' : 'in_transit';
      else final = r < 0.42 ? 'delivered' : r < 0.58 ? 'at_hub' : r < 0.72 ? 'in_transit' : r < 0.82 ? 'failed_attempt' : r < 0.88 ? 'picked_up' : r < 0.92 ? 'on_hold' : 'at_hub';
      plans.push({ daysAgo: d, final });
    }
  }
  // today's live operation
  for (let i = 0; i < 22; i++) plans.push({ daysAgo: int(1, 2), final: 'out_for_delivery', live: 'ofd' });
  for (let i = 0; i < 26; i++) plans.push({ daysAgo: int(0, 2), final: 'at_hub', live: 'ready' });
  for (let i = 0; i < 7; i++) plans.push({ daysAgo: 1, final: 'at_hub', live: 'planned' });
  for (let i = 0; i < 6; i++) plans.push({ daysAgo: 0, final: 'pickup_assigned', live: 'pickup' });
  for (let i = 0; i < 14; i++) plans.push({ daysAgo: 0, final: 'created', live: 'created' });
  for (let i = 0; i < 9; i++) plans.push({ daysAgo: 0, final: 'delivered', live: 'ofd' }); // delivered earlier today

  const liveBuckets: Record<string, any[]> = { ofd: [], ready: [], planned: [], pickup: [] };
  const created: any[] = [];

  for (const p of plans) {
    const merchant = chance(0.88) ? pick(merchants) : null;
    let zone = pick(zoneWeighted);
    if (p.live === 'ofd' || p.live === 'planned') zone = pick(zoneRows.filter((z) => ['TIP-C', 'TIP-W', 'TIP-E', 'TIP-S', 'ZAW', 'MRA'].includes(z.code)));
    if (p.live === 'pickup') zone = pick(zoneWeighted);
    if (p.final === 'in_transit' && merchant) zone = pick(zoneRows.filter((z) => z.branchCode !== merchant.branch));
    const originCode: string = merchant ? merchant.branch : pick(['TIP', 'TIP', 'ZAW', 'MRA']);
    const destCode: string = zone.branchCode;
    const createdAt = setTime(addDays(now, -p.daysAgo), int(8, 19), int(0, 59));
    if (p.daysAgo === 0 && createdAt > now) createdAt.setTime(now.getTime() - int(10, 240) * 60000);
    const service = chance(0.1) ? 'express' : chance(0.04) && originCode === destCode ? 'same_day' : 'standard';
    const isCod = merchant ? chance(merchant.codRate) : chance(0.3);
    const cod = isCod ? Math.round(between(60, 900) / 5) * 5 : 0;
    const weight = Math.round(between(0.3, 8) * 10) / 10;
    const price = computePrice({
      basePrice: zone.base_price, perKg: zone.per_kg, includedKg: zone.included_kg, expressExtra: zone.express_extra, sameDayExtra: zone.same_day_extra,
      codFeePct: zone.cod_fee_pct, codFeeMin: zone.cod_fee_min, weightKg: weight, service, codAmount: cod, discountPct: merchant?.discount_pct || 0, vatPct: DEFAULT_SETTINGS.vat_pct,
    });
    const recipient = personName();
    const { lat: rLat, lng: rLng } = scatter({ lat: zone.lat, lng: zone.lng, r: zone.r });
    const sla = service === 'express' ? 1 : service === 'same_day' ? 0 : zone.sla_days + (originCode !== destCode ? 1 : 0);
    const expected = isoDate(addDays(createdAt, sla));
    const district = pick(DISTRICTS[zone.code]);
    const tracking = await generateTrackingNo(c, DEFAULT_SETTINGS.tracking_prefix);
    const sender = merchant
      ? { name: merchant.name, phone: merchant.phone, city: merchant.city, address: merchant.address, lat: merchant.lat, lng: merchant.lng }
      : { name: personName(), phone: phone(), city: BRANCHES.find((b) => b.code === originCode)!.city, address: (() => { const d = pick(DISTRICTS[originCode]); return `${d}، ${street(originCode, d)}`; })(), lat: branchGeo[originCode].lat + between(-0.012, 0.004), lng: branchGeo[originCode].lng + between(-0.012, 0.012) };

    // ---- walk through the lifecycle and build events ----
    let t = new Date(createdAt);
    const step = (minMin: number, maxMin: number) => (t = addMinutes(t, int(minMin, maxMin)));
    const destDrivers = driversOf(destCode).length ? driversOf(destCode) : driversOf('TIP');
    const originDrivers = driversOf(originCode).length ? driversOf(originCode) : driversOf('TIP');
    const pickupDriver = pick(originDrivers);
    const deliveryDriver = pick(destDrivers);
    const sEvents: [string, Date, any][] = [];
    const push = (status: string, o: any = {}) => sEvents.push([status, new Date(t), o]);
    let status = 'created' as ShipmentStatus;
    let currentBranch: string | null = null;
    let driverId: number | null = null;
    let attempts = 0;
    let lastFailure: string | null = null;
    let pickedAt: Date | null = null;
    let ofdAt: Date | null = null;
    let deliveredAt: Date | null = null;
    const walkIn = !merchant && chance(0.5);

    push('created', { branch: walkIn ? originCode : null, desc: merchant ? 'تم إنشاء الشحنة بواسطة المتجر' : null });

    const goPickup = () => {
      if (walkIn) {
        step(5, 20);
        status = 'at_hub';
        currentBranch = originCode;
        push('at_hub', { branch: originCode, desc: `استلام مباشر في ${BRANCHES.find((b) => b.code === originCode)!.name}` });
        return;
      }
      step(60, 240);
      push('pickup_assigned', { user: dispatcherId, actor: DISPATCHER_NAME, pub: true, desc: `تم تعيين المندوب ${pickupDriver.name} لاستلام الشحنة` });
      step(40, 200);
      status = 'picked_up';
      pickedAt = new Date(t);
      push('picked_up', { user: pickupDriver.id, actor: pickupDriver.name, lat: sender.lat, lng: sender.lng });
      step(60, 180);
      status = 'at_hub';
      currentBranch = originCode;
      push('at_hub', { branch: originCode, user: warehouseIds[originCode] ?? null, desc: `وصلت الشحنة إلى ${BRANCHES.find((b) => b.code === originCode)!.name}` });
    };
    const goTransfer = (stopInTransit = false) => {
      if (originCode === destCode) return;
      step(120, 300);
      status = 'in_transit';
      push('in_transit', { desc: 'شحن بين الفروع' });
      if (stopInTransit) return;
      step(480, 900);
      status = 'at_hub';
      currentBranch = destCode;
      push('at_hub', { branch: destCode, user: warehouseIds[destCode] ?? null, desc: `وصلت الشحنة إلى ${BRANCHES.find((b) => b.code === destCode)!.name}` });
    };
    const goOut = () => {
      const next = setTime(addDays(t, t.getHours() >= 15 ? 1 : 0), int(8, 10), int(0, 59));
      t = next > t ? next : addMinutes(t, 30);
      status = 'out_for_delivery';
      driverId = deliveryDriver.id;
      ofdAt = new Date(t);
      push('out_for_delivery', { user: dispatcherId, actor: DISPATCHER_NAME, desc: `الشحنة مع المندوب ${deliveryDriver.name}` });
    };
    const goFail = () => {
      step(60, 300);
      const reason = pick(FAILURE_REASONS.slice(0, 6));
      attempts++;
      lastFailure = reason.label;
      status = 'failed_attempt';
      push('failed_attempt', { user: deliveryDriver.id, actor: deliveryDriver.name, desc: reason.label, lat: rLat, lng: rLng });
    };
    const goDeliver = () => {
      step(40, 280);
      status = 'delivered';
      deliveredAt = new Date(t);
      push('delivered', { user: deliveryDriver.id, actor: deliveryDriver.name, desc: `استلمها: ${recipient}`, lat: rLat + between(-0.0004, 0.0004), lng: rLng + between(-0.0004, 0.0004) });
    };
    const backToHub = () => {
      step(240, 480);
      status = 'at_hub';
      driverId = null;
      push('at_hub', { branch: destCode, desc: 'عادت مع المندوب في نهاية الجولة' });
    };

    const final = p.final;
    if (final === 'cancelled') {
      step(30, 600);
      status = 'cancelled';
      push('cancelled', { desc: 'ألغاها العميل' });
    } else if (final === 'created' || final === 'pickup_assigned') {
      // handled live
    } else {
      goPickup();
      if (final === 'picked_up') {
        // stays picked up (driver on the way back)
        sEvents.pop();
        status = 'picked_up';
        currentBranch = null;
      } else if (final === 'in_transit') {
        goTransfer(true);
        if (status !== 'in_transit') goTransfer(true);
      } else {
        goTransfer();
        if (final === 'at_hub' && !p.live) {
          if (chance(0.3)) { goOut(); goFail(); backToHub(); }
        } else if (final === 'on_hold') {
          step(60, 300);
          status = 'on_hold';
          push('on_hold', { desc: pick(['طلب العميل إيقاف الشحنة مؤقتاً', 'بانتظار تأكيد العنوان', 'مراجعة محتوى الشحنة']) });
        } else if (final === 'failed_attempt') {
          goOut(); goFail();
        } else if (final === 'delivered' && !p.live) {
          const fails = chance(0.12) ? (chance(0.3) ? 2 : 1) : 0;
          for (let k = 0; k < fails; k++) { goOut(); goFail(); backToHub(); }
          goOut(); goDeliver();
        } else if (final === 'returned' || final === 'returning') {
          for (let k = 0; k < 3; k++) { goOut(); goFail(); backToHub(); }
          step(30, 120);
          status = 'returning';
          push('returning', { desc: 'استنفاد محاولات التسليم' });
          if (final === 'returned') {
            step(1440, 2880);
            status = 'returned';
            push('returned', { desc: 'سُلِّمت للمرسل' });
          }
        }
      }
    }

    const live = p.live;
    // place live shipments at their destination branch, ready for today's work
    if (live === 'ready' || live === 'planned' || live === 'ofd') {
      if (status !== 'at_hub' || currentBranch !== destCode) {
        step(30, 90);
        status = 'at_hub';
        currentBranch = destCode;
        push('at_hub', { branch: destCode, desc: `وصلت الشحنة إلى ${BRANCHES.find((b) => b.code === destCode)!.name}` });
      }
      if (t > now) t = addMinutes(now, -int(60, 300));
    }

    const codStatus = cod > 0 ? (status === 'delivered' ? 'collected' : ['returned', 'cancelled'].includes(status) ? 'none' : 'pending') : 'none';
    const row = await ins(
      `INSERT INTO shipments(tracking_no, reference, merchant_id, sender_name, sender_phone, sender_city, sender_address, sender_lat, sender_lng,
        recipient_name, recipient_phone, zone_id, recipient_city, recipient_district, recipient_address, recipient_lat, recipient_lng, delivery_instructions,
        origin_branch_id, current_branch_id, destination_branch_id, service_type, payment_type, cod_amount, shipping_fee, cod_fee, vat_amount, total_fee,
        declared_value, weight_kg, pieces, content_desc, fragile, status, priority, driver_id, vehicle_id, attempts, max_attempts, last_failure_reason, otp_code,
        expected_delivery, picked_up_at, out_for_delivery_at, delivered_at, received_by, pod_method, delivered_lat, delivered_lng, cod_status, cod_collected_at,
        created_by, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,3,$39,$40,
               $41,$42,$43,$44,$45,$46,$47,$48,$49,$50,$51,$52,$53) RETURNING id, tracking_no`,
      [
        tracking, merchant ? `ORD-${int(10000, 99999)}` : null, merchant?.id ?? null, sender.name, sender.phone, sender.city, sender.address, sender.lat, sender.lng,
        recipient, phone(), zone.id, zone.name, district, `${district}، ${street(zone.code, district)}، مبنى ${int(1, 90)}${chance(0.4) ? `، شقة ${int(1, 20)}` : ''}`, rLat, rLng,
        chance(0.2) ? pick(['الاتصال قبل الوصول بـ 15 دقيقة', 'التسليم للحارس', 'بعد الساعة 4 عصراً', 'البوابة الخلفية']) : null,
        branchId[originCode], currentBranch ? branchId[currentBranch] : null, branchId[destCode], service, cod > 0 ? 'cod' : merchant ? 'prepaid' : chance(0.3) ? 'receiver_pays' : 'prepaid',
        cod, price.shipping, price.codFee, price.vat, price.total, cod || int(50, 600), weight, chance(0.85) ? 1 : int(2, 4), merchant?.content ?? pick(CONTENTS), chance(0.1),
        status, chance(0.05) ? 'urgent' : chance(0.1) ? 'high' : 'normal', status === 'delivered' || status === 'failed_attempt' || status === 'out_for_delivery' ? driverId ?? deliveryDriver.id : status === 'picked_up' ? pickupDriver.id : null,
        null, attempts, lastFailure, newOtp(), expected, pickedAt, ofdAt, deliveredAt, deliveredAt ? recipient : null, deliveredAt ? pick(['otp', 'otp', 'signature', 'photo']) : null,
        deliveredAt ? rLat : null, deliveredAt ? rLng : null, codStatus, codStatus === 'collected' ? deliveredAt : null, merchant ? null : dispatcherId, createdAt, t,
      ],
    );
    for (const [st, at, o] of sEvents) ev(row.id, st, PUB[st], at, o);
    const info = { id: row.id, tracking: row.tracking_no, destCode, originCode, lat: rLat, lng: rLng, cod, recipient, merchantId: merchant?.id, final, daysAgo: p.daysAgo, deliveredAt, status, driverId, sender };
    created.push(info);
    if (live && live !== 'created') liveBuckets[live === 'transit_today' ? 'ready' : live].push(info);
  }

  // ---------- historical COD lifecycle, ratings ----------
  const delivered = created.filter((s) => s.status === 'delivered' && !(s.daysAgo === 0));
  for (const s of delivered) {
    if (chance(0.45)) await c.query('UPDATE shipments SET rating=$1, feedback=$2 WHERE id=$3', [pick([5, 5, 5, 4, 4, 3, 5, 2]), chance(0.3) ? pick(['خدمة ممتازة وسريعة', 'المندوب محترم جداً', 'تأخر قليلاً لكن ممتاز', 'التغليف ممتاز', 'شكراً لكم']) : null, s.id]);
  }
  // handovers: COD older than 2 days is handed over (grouped per driver per day)
  const handGroups = new Map<string, any[]>();
  for (const s of delivered.filter((s) => s.cod > 0 && s.daysAgo >= 3)) {
    const key = `${s.driverId}|${isoDate(s.deliveredAt)}`;
    handGroups.set(key, [...(handGroups.get(key) || []), s]);
  }
  for (const [key, list] of handGroups) {
    const [drv, day] = key.split('|');
    const amount = list.reduce((a, s) => a + s.cod, 0);
    const h = await ins(
      `INSERT INTO cash_handovers(code, driver_id, branch_id, amount, shipments_count, status, received_by, created_at, confirmed_at) VALUES ($1,$2,$3,$4,$5,'confirmed',$6,$7,$7) RETURNING id`,
      [code('CH', 'handover'), Number(drv), branchId[drivers.find((d) => d.id === Number(drv))!.branch], amount, list.length, staffIds['finance@zainfleet.demo'], setTime(new Date(day), 21, int(0, 50))],
    );
    await c.query(`UPDATE shipments SET cod_status='handed_over', cash_handover_id=$1 WHERE id = ANY($2)`, [h.id, list.map((s) => s.id)]);
  }
  // one pending handover request
  const pendingDrv = drivers[1];
  const pendingList = delivered.filter((s) => s.cod > 0 && s.daysAgo === 2 && s.driverId === pendingDrv.id);
  if (pendingList.length) {
    const h = await ins(`INSERT INTO cash_handovers(code, driver_id, branch_id, amount, shipments_count, status, created_at) VALUES ($1,$2,$3,$4,$5,'pending',$6) RETURNING id`, [
      code('CH', 'handover'), pendingDrv.id, branchId[pendingDrv.branch], pendingList.reduce((a, s) => a + s.cod, 0), pendingList.length, addMinutes(now, -95),
    ]);
    await c.query(`UPDATE shipments SET cash_handover_id=$1 WHERE id = ANY($2)`, [h.id, pendingList.map((s) => s.id)]);
  }
  // settlements: shipments closed more than 8 days ago are settled weekly per merchant
  for (const m of merchants) {
    const eligible = created.filter((s) => s.merchantId === m.id && ['delivered', 'returned'].includes(s.status) && s.daysAgo >= 8);
    const weeks = new Map<number, any[]>();
    for (const s of eligible) weeks.set(Math.floor(s.daysAgo / 7), [...(weeks.get(Math.floor(s.daysAgo / 7)) || []), s]);
    for (const [w, list] of [...weeks.entries()].sort((a, b) => b[0] - a[0])) {
      const rows = (await c.query(`SELECT id, status, cod_amount, total_fee, payment_type, delivered_at, updated_at FROM shipments WHERE id = ANY($1)`, [list.map((s) => s.id)])).rows;
      const cod = rows.filter((r) => r.status === 'delivered').reduce((a, r) => a + Number(r.cod_amount), 0);
      const fees = rows.filter((r) => r.payment_type !== 'receiver_pays').reduce((a, r) => a + Number(r.total_fee), 0);
      const paid = w >= 2;
      const createdAt = addDays(now, -(w * 7) + 6);
      const st = await ins(
        `INSERT INTO settlements(code, merchant_id, period_from, period_to, shipments_count, cod_total, fees_total, net_amount, status, payment_ref, paid_at, created_by, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [code('ST', 'settlement'), m.id, isoDate(addDays(now, -(w * 7 + 6))), isoDate(addDays(now, -(w * 7))), rows.length, cod, fees, Math.round((cod - fees) * 100) / 100,
          paid ? 'paid' : 'approved', paid ? `TRX${int(10000000, 99999999)}` : null, paid ? addDays(createdAt, 1) : null, staffIds['finance@zainfleet.demo'], createdAt],
      );
      await c.query(`UPDATE shipments SET settlement_id=$1, cod_status=CASE WHEN cod_status IN ('collected','handed_over') THEN 'settled' ELSE cod_status END WHERE id = ANY($2)`, [st.id, list.map((s) => s.id)]);
    }
  }

  // ---------- today's runs ----------
  const runIns = async (type: string, status: string, drv: { id: number; branch: string; vehicleId: number }, list: any[], startedAgoMin: number | null, toBranch?: string) => {
    const g = branchGeo[drv.branch];
    const { ordered, km } = orderStops(g, list.map((s) => ({ id: s.id, lat: type === 'pickup' ? s.sender.lat : s.lat, lng: type === 'pickup' ? s.sender.lng : s.lng })));
    const run = await ins(
      `INSERT INTO runs(code,type,status,driver_id,vehicle_id,branch_id,to_branch_id,planned_date,started_at,distance_km,created_by,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,CURRENT_DATE,$8,$9,$10,$11) RETURNING id, code`,
      [code(type === 'pickup' ? 'PU' : 'DR', `run_${type}`), type, status, drv.id, drv.vehicleId, branchId[drv.branch], toBranch ? branchId[toBranch] : null,
        startedAgoMin != null ? addMinutes(now, -startedAgoMin) : null, km, dispatcherId, addMinutes(now, -(startedAgoMin ?? 30) - 20)],
    );
    for (let i = 0; i < ordered.length; i++) await c.query('UPDATE shipments SET run_id=$1, run_seq=$2, driver_id=$3, vehicle_id=$4 WHERE id=$5', [run.id, i + 1, drv.id, drv.vehicleId, ordered[i].id]);
    return { run, ordered };
  };

  // in-progress delivery runs: Tripoli ×3, Zawiya ×1, Misrata ×1
  const ofd = liveBuckets.ofd;
  const deliveredToday = created.filter((s) => s.final === 'delivered' && s.daysAgo === 0);
  const plan: [string, number][] = [['TIP', 3], ['ZAW', 1], ['MRA', 1]];
  for (const [br, count] of plan) {
    const drvs = driversOf(br).filter((d) => d.id !== pendingDrv.id).slice(0, count);
    for (const drv of drvs) {
      const mine = ofd.filter((s) => s.destCode === br && !s.assigned).slice(0, 5);
      const doneToday = deliveredToday.filter((s) => s.destCode === br && !s.assigned).slice(0, 2);
      if (!mine.length) continue;
      [...mine, ...doneToday].forEach((s) => (s.assigned = true));
      const startedAgo = int(70, 160);
      const { run, ordered } = await runIns('delivery', 'in_progress', drv, [...doneToday, ...mine], startedAgo);
      const startAt = addMinutes(now, -startedAgo);
      for (const o of ordered) {
        const s = [...mine, ...doneToday].find((x) => x.id === o.id)!;
        const isDone = doneToday.includes(s);
        await c.query(`UPDATE shipments SET status=$1, out_for_delivery_at=$2, current_branch_id=$3 WHERE id=$4`, [isDone ? 'delivered' : 'out_for_delivery', startAt, branchId[br], s.id]);
        ev(s.id, 'out_for_delivery', PUB.out_for_delivery, startAt, { user: dispatcherId, actor: DISPATCHER_NAME, desc: `الشحنة مع المندوب ${drv.name}` });
        await c.query(`INSERT INTO message_log(shipment_id, channel, to_phone, template, body, status, created_at) SELECT id, 'sms', recipient_phone, 'out_for_delivery',
          'مرحباً ' || split_part(recipient_name,' ',1) || '، شحنتك ' || tracking_no || ' خرجت للتوصيل مع المندوب ${drv.name.split(' ')[0]}. رمز الاستلام: ' || otp_code, 'simulated', $2 FROM shipments WHERE id=$1`, [s.id, startAt]);
        if (isDone) {
          const at = addMinutes(startAt, int(20, startedAgo - 10));
          await c.query(`UPDATE shipments SET delivered_at=$1::timestamptz, driver_id=$2, cod_status=CASE WHEN cod_amount>0 THEN 'collected' ELSE 'none' END, cod_collected_at=CASE WHEN cod_amount>0 THEN $1::timestamptz END, received_by=recipient_name, pod_method='otp' WHERE id=$3`, [at, drv.id, s.id]);
          ev(s.id, 'delivered', PUB.delivered, at, { user: drv.id, actor: drv.name, desc: `استلمها: ${s.recipient}`, lat: s.lat, lng: s.lng });
        }
      }
      // driver location trail: branch → between previous stop and next stop
      const g = branchGeo[br];
      const firstOpen = ordered.find((o) => mine.some((m) => m.id === o.id))!;
      const target = { lat: g.lat + (firstOpen.lat! - g.lat) * between(0.45, 0.8), lng: g.lng + (firstOpen.lng! - g.lng) * between(0.45, 0.8) };
      const N = 40;
      for (let k = 0; k <= N; k++) {
        const f = k / N;
        await c.query(`INSERT INTO location_pings(driver_id, lat, lng, speed, heading, source, recorded_at) VALUES ($1,$2,$3,$4,0,'simulator',$5)`, [
          drv.id, g.lat + (target.lat - g.lat) * f + between(-0.0012, 0.0012), g.lng + (target.lng - g.lng) * f + between(-0.0012, 0.0012), int(18, 55), addMinutes(startAt, Math.round(f * (startedAgo - 2))),
        ]);
      }
      await c.query(`UPDATE drivers SET status='on_route', last_lat=$1, last_lng=$2, last_speed=$3, last_seen_at=now(), location_source='simulator' WHERE user_id=$4`, [target.lat, target.lng, int(20, 45), drv.id]);
      void run;
    }
  }
  // leftover out-for-delivery plans that got no run → keep them ready in the hub
  for (const s of ofd.filter((s) => !s.assigned)) liveBuckets.ready.push(s);
  for (const s of deliveredToday.filter((s) => !s.assigned)) {
    const drv = pick(driversOf(s.destCode).length ? driversOf(s.destCode) : driversOf('TIP'));
    const at = addMinutes(now, -int(30, 200));
    await c.query(`UPDATE shipments SET status='delivered', delivered_at=$1::timestamptz, out_for_delivery_at=$2, driver_id=$3, received_by=recipient_name, pod_method='signature', cod_status=CASE WHEN cod_amount>0 THEN 'collected' ELSE 'none' END, cod_collected_at=CASE WHEN cod_amount>0 THEN $1::timestamptz END WHERE id=$4`, [at, addMinutes(at, -90), drv.id, s.id]);
    ev(s.id, 'out_for_delivery', PUB.out_for_delivery, addMinutes(at, -90), { desc: `الشحنة مع المندوب ${drv.name}` });
    ev(s.id, 'delivered', PUB.delivered, at, { user: drv.id, actor: drv.name, desc: `استلمها: ${s.recipient}`, lat: s.lat, lng: s.lng });
  }
  // a planned run (not started) in Tripoli
  const plannedDrv = driversOf('TIP')[3];
  const plannedList = liveBuckets.planned.filter((s) => s.destCode === 'TIP');
  if (plannedList.length) await runIns('delivery', 'planned', plannedDrv, plannedList, null);
  for (const s of liveBuckets.planned.filter((s) => s.destCode !== 'TIP')) liveBuckets.ready.push(s);

  // pickup run in progress (Tripoli merchant parcels)
  const pickupList = liveBuckets.pickup;
  const pickupDrv = driversOf('TIP')[5];
  for (const s of pickupList) {
    ev(s.id, 'pickup_assigned', PUB.pickup_assigned, addMinutes(now, -50), { user: dispatcherId, actor: DISPATCHER_NAME, desc: `تم تعيين المندوب ${pickupDrv.name} لاستلام الشحنة` });
    await c.query(`UPDATE shipments SET status='pickup_assigned', current_branch_id=NULL WHERE id=$1`, [s.id]);
  }
  if (pickupList.length) {
    await runIns('pickup', 'in_progress', pickupDrv, pickupList, 45);
    const g = branchGeo.TIP;
    await c.query(`UPDATE drivers SET status='on_route', last_lat=$1, last_lng=$2, last_seen_at=now() WHERE user_id=$3`, [g.lat + 0.012, g.lng - 0.02, pickupDrv.id]);
  }
  // pickup requests
  for (const [i, m] of merchants.slice(0, 5).entries()) {
    const status = i < 2 ? 'pending' : i === 2 ? 'assigned' : 'completed';
    await c.query(
      `INSERT INTO pickup_requests(code, merchant_id, address, city, lat, lng, contact_phone, pickup_date, time_window, est_pieces, status, driver_id, notes, created_at, completed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [code('PR', 'pickup'), m.id, m.address, m.city, m.lat, m.lng, m.phone, isoDate(addDays(now, status === 'completed' ? -int(1, 6) : i)), pick(['9 ص – 12 م', '12 م – 4 م', '4 م – 8 م']),
        int(3, 25), status, status === 'pending' ? null : driversOf(m.branch)[0]?.id ?? null, status === 'pending' ? 'الطرود جاهزة في المستودع' : null, addMinutes(now, -int(60, 3000)), status === 'completed' ? addDays(now, -1) : null],
    );
  }

  // ---------- events bulk insert ----------
  for (let i = 0; i < events.length; i += 500) {
    const chunk = events.slice(i, i + 500);
    const vals: unknown[] = [];
    const rows = chunk.map((e, j) => {
      vals.push(...(e as unknown[]));
      const b = j * 11;
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10},$${b + 11})`;
    });
    await c.query(`INSERT INTO shipment_events(shipment_id,status,title,description,branch_id,user_id,actor_name,lat,lng,is_public,created_at) VALUES ${rows.join(',')}`, vals);
  }
  // actor names for events that only had a user id
  await c.query(`UPDATE shipment_events e SET actor_name=u.name FROM users u WHERE e.user_id=u.id AND e.actor_name IS NULL`);

  // ---------- tickets ----------
  const TK = [
    { cat: 'delay', subj: 'تأخر وصول الشحنة عن الموعد', body: 'السلام عليكم، الشحنة متأخرة يومين عن الموعد المتوقع، أرجو الإفادة.', status: 'open', pr: 'high' },
    { cat: 'address_change', subj: 'تعديل عنوان التسليم', body: 'العميل يطلب تغيير العنوان إلى حي الأندلس بدلاً من قرقارش.', status: 'in_progress', pr: 'normal' },
    { cat: 'cod', subj: 'استفسار عن مبالغ التحصيل للأسبوع الماضي', body: 'نرجو إرسال كشف التسوية للأسبوع الماضي مع تفاصيل الشحنات.', status: 'resolved', pr: 'normal' },
    { cat: 'damage', subj: 'وصول الطرد بتغليف متضرر', body: 'أفاد العميل بأن الكرتون كان مبللاً عند الاستلام.', status: 'open', pr: 'high' },
    { cat: 'driver', subj: 'شكر للمندوب', body: 'نشكر المندوب على التعامل الراقي والسرعة.', status: 'closed', pr: 'low' },
    { cat: 'lost', subj: 'شحنة لم تظهر في التتبع', body: 'لا يظهر أي تحديث للشحنة منذ 3 أيام.', status: 'in_progress', pr: 'high' },
  ];
  const supportId = staffIds['support@zainfleet.demo'];
  for (const t of TK) {
    const s = pick(created.filter((x) => x.merchantId));
    const m = merchants.find((m) => m.id === s.merchantId);
    const at = addMinutes(now, -int(60, 4000));
    const tk = await ins(
      `INSERT INTO tickets(code, shipment_id, merchant_id, contact_name, contact_phone, category, priority, status, subject, assigned_to, source, created_at, updated_at, resolved_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'portal',$11,$11,$12) RETURNING id`,
      [code('TK', 'ticket'), s.id, s.merchantId, m.contact_name, m.phone, t.cat, t.pr, t.status, t.subj, t.status === 'open' ? null : supportId, at, ['resolved', 'closed'].includes(t.status) ? addMinutes(at, 300) : null],
    );
    await c.query(`INSERT INTO ticket_messages(ticket_id, author_name, body, created_at) VALUES ($1,$2,$3,$4)`, [tk.id, m.contact_name, t.body, at]);
    if (t.status !== 'open') {
      await c.query(`INSERT INTO ticket_messages(ticket_id, user_id, author_name, body, created_at) VALUES ($1,$2,$5,$3,$4)`, [
        tk.id, supportId, 'شكراً لتواصلك، تمت مراجعة الحالة مع فريق العمليات وسنوافيك بالتحديث خلال ساعات.', addMinutes(at, 45), SUPPORT_NAME,
      ]);
      await c.query(`INSERT INTO ticket_messages(ticket_id, user_id, author_name, body, internal, created_at) VALUES ($1,$2,$4,'تم التواصل مع المندوب والمستودع للتحقق.',true,$3)`, [tk.id, supportId, addMinutes(at, 50), SUPPORT_NAME]);
    }
  }

  // ---------- notifications ----------
  const admins = [staffIds['admin@zainfleet.demo'], staffIds['ops@zainfleet.demo'], dispatcherId];
  const notes = [
    { t: 'طلب استلام جديد', b: 'متجر أناقة للأزياء — اليوم', l: '/app/pickups', lv: 'info' },
    { t: 'طلب توريد نقدية بانتظار التأكيد', b: `${pendingDrv.name}`, l: '/app/finance', lv: 'warning' },
    { t: 'تذكرة جديدة عالية الأولوية', b: 'تأخر وصول الشحنة عن الموعد', l: '/app/tickets', lv: 'danger' },
    { t: 'اكتملت جولة توصيل', b: 'تم تسليم جميع الشحنات بنجاح', l: '/app/dispatch', lv: 'success' },
  ];
  for (const uid of admins) for (const n of notes) await c.query(`INSERT INTO notifications(user_id,title,body,link,level,created_at) VALUES ($1,$2,$3,$4,$5,$6)`, [uid, n.t, n.b, n.l, n.lv, addMinutes(now, -int(5, 600))]);

  // ---------- counters ----------
  for (const [name, value] of Object.entries(counters)) {
    await c.query(`INSERT INTO counters(name,value) VALUES ($1,$2) ON CONFLICT (name) DO UPDATE SET value=GREATEST(counters.value, EXCLUDED.value)`, [name, value]);
  }
  void haversineKm;
}

// ---------- date helpers ----------
function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
function addMinutes(d: Date, n: number) {
  return new Date(d.getTime() + n * 60000);
}
function setTime(d: Date, h: number, m: number) {
  const x = new Date(d);
  x.setHours(h, m, int(0, 59), 0);
  return x;
}
function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

// CLI entry
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  (async () => {
    await migrate();
    const reset = process.argv.includes('--reset');
    const { rows } = await pool.query('SELECT count(*)::int n FROM users');
    if (rows[0].n && !reset) {
      console.log('Database already has data. Use "npm run seed:reset" to wipe and re-seed.');
    } else {
      await seedDemo({ reset });
    }
    await pool.end();
  })().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
