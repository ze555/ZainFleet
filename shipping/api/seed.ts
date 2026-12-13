import { hashPassword } from './accounts'
import type { DB } from './db'
import type { Role, Status, User, Vehicle } from '../types'

const staff: [Role, string, string][] = [
  ['manager', 'manager', 'سارة المبروك'],
  ['warehouse', 'warehouse', 'خالد الترهوني'],
  ['finance', 'finance', 'أسماء الشيباني'],
  ['customer', 'customer', 'متجر السرايا'],
  ['driver', 'driver', 'محمد الفيتوري'],
  ['driver', 'driver2', 'مصطفى الزوي'],
  ['driver', 'driver3', 'سالم الغرياني'],
  ['driver', 'driver4', 'علي السنوسي'],
  ['driver', 'driver5', 'يوسف الدرسي'],
]
const fleet = ['هيونداي H1', 'تويوتا هايس', 'فورد ترانزيت', 'فيات دوبلو', 'رينو كانغو']
const routes = [
  { city: 'طرابلس', street: 'الظهرة، شارع النصر', lat: 32.8912, lng: 13.1991 },
  { city: 'جنزور', street: 'جنزور المركز، الطريق الساحلي', lat: 32.8218, lng: 13.0206 },
  { city: 'تاجوراء', street: 'تاجوراء، طريق الشط', lat: 32.8771, lng: 13.3421 },
  { city: 'مصراتة', street: 'شارع طرابلس، قرب الساحة', lat: 32.3741, lng: 15.0881 },
  { city: 'الزاوية', street: 'شارع جمال عبد الناصر', lat: 32.759, lng: 12.73 },
]
const stores = ['متجر السرايا', 'مكتبة القلم', 'سوق المدينة', 'أزياء الواحة', 'بيت الأناقة', 'مركز المدار']
const recipients = ['آية سالم', 'ياسين عمر', 'أماني عبدالله', 'سلمى محسن', 'أحمد إدريس', 'هيثم محمد',
  'رهف خالد', 'عمر ناجي', 'معاذ سالم', 'آلاء ناصر', 'ليلى يوسف', 'حسن عادل', 'ياسر حمد', 'نور سعيد']
const items = ['ملابس', 'كتب وقرطاسية', 'أدوات منزلية', 'إكسسوارات', 'حقائب', 'قطع إلكترونية']
const path: Status[] = ['created', 'received', 'assigned', 'in_transit', 'arrived', 'delivered']
const recent: Status[] = [
  'arrived', 'in_transit', 'created', 'assigned', 'received', 'delivered', 'in_transit', 'arrived',
  'failed', 'in_transit', 'delivered', 'created', 'received', 'delivered', 'assigned', 'delivered',
  'in_transit', 'delivered', 'arrived', 'delivered', 'failed', 'received', 'delivered', 'in_transit',
  'delivered', 'assigned', 'received', 'delivered', 'in_transit', 'delivered', 'failed', 'assigned',
]
const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Tripoli' })

// Only called during initial setup of a demo database. The two featured shipments
// are linked to both the example driver and the example merchant.
export async function seed(tx: DB, password: string) {
  const passwordHash = await hashPassword(password)
  const pinHash = await hashPassword('246810')
  const users: User[] = []
  const vehicles: Vehicle[] = []
  for (const [role, username, name] of staff) {
    const { rows } = await tx.query<User>(
      'INSERT INTO users (username,name,role,phone,password_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id,username,name,role,phone,active',
      [username, name, role, '091000010' + users.length, passwordHash])
    users.push(rows[0])
  }
  for (const model of fleet) {
    const { rows } = await tx.query<Vehicle>(
      'INSERT INTO vehicles (model,plate) VALUES ($1,$2) RETURNING *', [model, '11-' + (30104 + vehicles.length * 823)])
    vehicles.push(rows[0])
  }
  const [manager, warehouse, finance, customer, ...drivers] = users
  const now = Date.now()
  const hour = 3_600_000
  // Reproducible variation in volumes, distances, fees and fulfillment times.
  let state = 2026
  const random = (max: number) => {
    state = state * 16807 % 2147483647
    return Math.floor(state / 2147483647 * max)
  }
  let index = 0
  for (let days = 0; days < 30; days++) {
    const count = days === 0 ? 16 : days === 1 ? 12 : 5 + random(9)
    for (let n = 0; n < count; n++, index++) {
      const outcome = random(100)
      const status: Status = recent[index] ?? (outcome < 4 ? 'cancelled' : outcome < 13 ? 'returned' : 'delivered')
      const steps: Status[] = status === 'cancelled' ? ['created', 'cancelled']
        : status === 'returned' ? [...path.slice(0, 4), 'failed', 'returned']
        : status === 'failed' ? [...path.slice(0, 4), 'failed']
        : path.slice(0, path.indexOf(status) + 1)
      const zone = index < 2 ? 0 : random(routes.length)
      const { city, street, lat, lng } = routes[zone]
      const driver = drivers[zone]
      const vehicle = vehicles[zone]
      const assigned = steps.includes('assigned')
      const store = index < 2 ? 0 : random(stores.length)
      const cod = index === 0 || (index > 1 && !random(3)) ? 0 : 35 + random(800) + random(4) / 4
      const started = now - (days * 24 + n * 20 / count + 0.8) * hour
      const elapsed = Math.min(now - started - (2 + random(10)) * 60_000, (4 + random(47)) * hour)
      const finished = status === 'created' ? started : started + elapsed
      const timestamp = (ms: number) => new Date(ms).toISOString()
      const delivered = status === 'delivered' ? timestamp(finished) : null
      const collected = delivered && cod ? timestamp(finished - 60_000) : null
      const settled = collected && now - finished > 24 * hour && random(10) ? timestamp(finished + 21 * hour) : null
      const code = index < 2 ? 'ZS-DEMO-' + (2026 + index) : 'ZS-' + (10834 - index)
      const { rows: [shipment] } = await tx.query<{ id: number }>(`
        INSERT INTO shipments (code, status, sender, sender_phone, recipient, recipient_phone,
          origin, destination, address, description, weight, pieces, cod, fee, due_date,
          customer_id, notes, driver_id, vehicle_id, pin_hash, created_at, updated_at,
          delivered_at, collected_at, settled_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)
        RETURNING id`, [
        code, status, stores[store], store ? '092000030' + store : customer.phone,
        recipients[random(recipients.length)], '0910000' + (500 + index), 'طرابلس', city,
        street + '، مبنى ' + (1 + random(60)), items[store], (1 + random(100)) / 10, 1 + random(3),
        cod, [10, 15, 15, 30, 20][zone], day.format(started + (zone === 3 ? 48 : 24) * hour),
        store ? null : customer.id, store === 5 ? 'يرجى الانتباه عند المناولة' : '',
        assigned ? driver.id : null, assigned ? vehicle.id : null,
        delivered || status === 'cancelled' || status === 'returned' ? '' : pinHash,
        timestamp(started), settled ?? timestamp(finished), delivered, collected, settled,
      ])
      const actors: Record<Status, string> = {
        created: manager.name, received: warehouse.name, assigned: manager.name, in_transit: driver.name,
        failed: driver.name, arrived: driver.name, delivered: 'المستلم', returned: warehouse.name, cancelled: manager.name,
      }
      const notes: Partial<Record<Status, string>> = {
        assigned: driver.name + ' · ' + vehicle.plate, failed: 'تعذّر الاتصال بالمستلم', returned: 'أعيدت إلى المرسل',
        cancelled: 'بناءً على طلب المرسل', delivered: 'أكّد المستلم الاستلام بالرمز',
      }
      const events = steps.map((step, i) => ({
        status: step, actor: actors[step], note: notes[step] ?? '',
        at: timestamp(started + elapsed * i / (steps.length - 1 || 1)),
      }))
      if (collected) events.push({ status: 'arrived', actor: driver.name, note: 'تم تحصيل المبلغ', at: collected })
      if (settled) events.push({ status, actor: finance.name, note: 'تمت تسوية التحصيل', at: settled })
      await tx.query(`
        INSERT INTO shipment_events (shipment_id, status, actor, note, created_at)
        SELECT $1, status, actor, note, at FROM jsonb_to_recordset($2::jsonb)
          AS e(status text, actor text, note text, at timestamptz) ORDER BY at`, [shipment.id, JSON.stringify(events)])
      if (status === 'in_transit' || status === 'arrived') {
        await tx.query('INSERT INTO locations (shipment_id,lat,lng,accuracy,updated_at) VALUES ($1,$2,$3,$4,$5)',
          [shipment.id, lat, lng, 16, timestamp(now - 60_000)])
      }
    }
  }
}
