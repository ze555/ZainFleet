// ============================================================================
// Shared domain definitions — used by both the API server and the web client.
// Single source of truth for statuses, transitions, roles and permissions.
// ============================================================================

export const SHIPMENT_STATUSES = [
  'created',
  'pickup_assigned',
  'picked_up',
  'at_hub',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'failed_attempt',
  'on_hold',
  'returning',
  'returned',
  'cancelled',
] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

export interface StatusMeta {
  label: string;
  /** customer-facing wording */
  publicLabel: string;
  tone: 'slate' | 'sky' | 'indigo' | 'violet' | 'amber' | 'teal' | 'emerald' | 'rose' | 'orange' | 'zinc';
  icon: string; // lucide icon name (resolved in the client)
  step: number; // position on the customer progress bar (0..4), -1 = off-track
  final?: boolean;
}

export const STATUS_META: Record<ShipmentStatus, StatusMeta> = {
  created: { label: 'تم الإنشاء', publicLabel: 'تم تسجيل الشحنة', tone: 'slate', icon: 'FilePlus2', step: 0 },
  pickup_assigned: { label: 'بانتظار الاستلام', publicLabel: 'المندوب في الطريق لاستلام الشحنة', tone: 'sky', icon: 'CalendarClock', step: 0 },
  picked_up: { label: 'تم الاستلام من المرسل', publicLabel: 'تم استلام الشحنة من المرسل', tone: 'indigo', icon: 'PackageCheck', step: 1 },
  at_hub: { label: 'في المستودع', publicLabel: 'الشحنة في مركز الفرز', tone: 'violet', icon: 'Warehouse', step: 2 },
  in_transit: { label: 'في الطريق بين الفروع', publicLabel: 'الشحنة في الطريق إلى مدينتك', tone: 'amber', icon: 'Truck', step: 2 },
  out_for_delivery: { label: 'خرجت للتوصيل', publicLabel: 'الشحنة مع المندوب في الطريق إليك', tone: 'teal', icon: 'Navigation', step: 3 },
  delivered: { label: 'تم التسليم', publicLabel: 'تم تسليم الشحنة', tone: 'emerald', icon: 'CircleCheckBig', step: 4, final: true },
  failed_attempt: { label: 'محاولة فاشلة', publicLabel: 'تعذّر التسليم — ستتم إعادة المحاولة', tone: 'rose', icon: 'CircleAlert', step: 3 },
  on_hold: { label: 'معلّقة', publicLabel: 'الشحنة معلّقة مؤقتاً', tone: 'orange', icon: 'PauseCircle', step: -1 },
  returning: { label: 'قيد الإرجاع', publicLabel: 'الشحنة في طريق العودة للمرسل', tone: 'orange', icon: 'Undo2', step: -1 },
  returned: { label: 'أُعيدت للمرسل', publicLabel: 'أُعيدت الشحنة للمرسل', tone: 'zinc', icon: 'PackageX', step: -1, final: true },
  cancelled: { label: 'ملغاة', publicLabel: 'أُلغيت الشحنة', tone: 'zinc', icon: 'Ban', step: -1, final: true },
};

/** Allowed operational transitions. Admin/manager can override with a forced change. */
export const STATUS_TRANSITIONS: Record<ShipmentStatus, ShipmentStatus[]> = {
  created: ['pickup_assigned', 'picked_up', 'at_hub', 'on_hold', 'cancelled'],
  pickup_assigned: ['picked_up', 'created', 'on_hold', 'cancelled'],
  picked_up: ['at_hub', 'on_hold'],
  at_hub: ['in_transit', 'out_for_delivery', 'on_hold', 'returning', 'cancelled'],
  in_transit: ['at_hub', 'on_hold'],
  out_for_delivery: ['delivered', 'failed_attempt', 'at_hub'],
  failed_attempt: ['out_for_delivery', 'at_hub', 'returning', 'on_hold'],
  on_hold: ['at_hub', 'created', 'returning', 'cancelled'],
  returning: ['returned', 'at_hub'],
  delivered: [],
  returned: [],
  cancelled: [],
};

export function canTransition(from: ShipmentStatus, to: ShipmentStatus) {
  return STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

export const OPEN_STATUSES: ShipmentStatus[] = SHIPMENT_STATUSES.filter((s) => !STATUS_META[s].final);

export const FAILURE_REASONS = [
  { code: 'no_answer', label: 'المستلم لا يرد على الهاتف' },
  { code: 'not_home', label: 'المستلم غير متواجد' },
  { code: 'wrong_address', label: 'العنوان غير صحيح / غير مكتمل' },
  { code: 'refused', label: 'المستلم رفض الاستلام' },
  { code: 'reschedule', label: 'طلب المستلم تأجيل الموعد' },
  { code: 'no_cash', label: 'المستلم لا يملك مبلغ التحصيل' },
  { code: 'damaged', label: 'الشحنة متضررة' },
  { code: 'other', label: 'سبب آخر' },
] as const;

export const SERVICE_TYPES = {
  standard: { label: 'عادي', desc: 'خلال 2–4 أيام عمل' },
  express: { label: 'سريع', desc: 'خلال 24 ساعة' },
  same_day: { label: 'نفس اليوم', desc: 'داخل المدينة قبل نهاية اليوم' },
} as const;
export type ServiceType = keyof typeof SERVICE_TYPES;

export const PAYMENT_TYPES = {
  prepaid: { label: 'مدفوع مسبقاً' },
  cod: { label: 'الدفع عند الاستلام' },
  receiver_pays: { label: 'الشحن على المستلم' },
} as const;
export type PaymentType = keyof typeof PAYMENT_TYPES;

export const COD_STATUS = {
  none: 'لا يوجد',
  pending: 'بانتظار التحصيل',
  collected: 'مع المندوب',
  handed_over: 'مُورَّد للخزينة',
  settled: 'مُسوّى للعميل',
} as const;
export type CodStatus = keyof typeof COD_STATUS;

export const RUN_TYPES = {
  delivery: 'جولة توصيل',
  pickup: 'جولة استلام',
  transfer: 'نقل بين الفروع',
  return: 'جولة إرجاع',
} as const;
export type RunType = keyof typeof RUN_TYPES;

export const RUN_STATUS = {
  planned: 'مخططة',
  in_progress: 'قيد التنفيذ',
  completed: 'مكتملة',
  cancelled: 'ملغاة',
} as const;

export const VEHICLE_TYPES = {
  motorcycle: 'دراجة نارية',
  car: 'سيارة صغيرة',
  van: 'فان',
  truck: 'شاحنة',
} as const;

export const DRIVER_STATUS = {
  available: 'متاح',
  on_route: 'في جولة',
  on_break: 'استراحة',
  offline: 'غير متصل',
} as const;

export const TICKET_CATEGORIES = {
  delay: 'تأخير في التوصيل',
  damage: 'تلف في الشحنة',
  lost: 'شحنة مفقودة',
  address_change: 'تعديل العنوان / الموعد',
  cod: 'مشكلة في مبلغ التحصيل',
  driver: 'ملاحظة على المندوب',
  other: 'أخرى',
} as const;

export const TICKET_STATUS = {
  open: 'مفتوحة',
  in_progress: 'قيد المعالجة',
  resolved: 'تم الحل',
  closed: 'مغلقة',
} as const;

export const PICKUP_STATUS = {
  pending: 'بانتظار الجدولة',
  assigned: 'تم تعيين مندوب',
  completed: 'تم الاستلام',
  cancelled: 'ملغى',
} as const;

// ----------------------------------------------------------------------------
// Roles & permissions
// ----------------------------------------------------------------------------
export const ROLES = {
  admin: { label: 'مدير النظام', home: '/app' },
  manager: { label: 'مدير العمليات', home: '/app' },
  dispatcher: { label: 'منسق التوزيع', home: '/app' },
  warehouse: { label: 'أمين المستودع', home: '/app/scan' },
  accountant: { label: 'محاسب', home: '/app/finance' },
  support: { label: 'خدمة العملاء', home: '/app/tickets' },
  driver: { label: 'مندوب توصيل', home: '/driver' },
  merchant: { label: 'عميل / متجر', home: '/portal' },
} as const;
export type Role = keyof typeof ROLES;
export const STAFF_ROLES: Role[] = ['admin', 'manager', 'dispatcher', 'warehouse', 'accountant', 'support'];

export const PERMISSIONS = {
  'dashboard.view': ['admin', 'manager', 'dispatcher', 'warehouse', 'accountant', 'support'],
  'shipments.view': ['admin', 'manager', 'dispatcher', 'warehouse', 'accountant', 'support'],
  'shipments.create': ['admin', 'manager', 'dispatcher', 'warehouse', 'support'],
  'shipments.edit': ['admin', 'manager', 'dispatcher', 'support'],
  'shipments.status': ['admin', 'manager', 'dispatcher', 'warehouse'],
  'shipments.force': ['admin', 'manager'],
  'shipments.delete': ['admin'],
  'dispatch.manage': ['admin', 'manager', 'dispatcher'],
  'scan.use': ['admin', 'manager', 'dispatcher', 'warehouse'],
  'livemap.view': ['admin', 'manager', 'dispatcher', 'support'],
  'fleet.view': ['admin', 'manager', 'dispatcher'],
  'fleet.manage': ['admin', 'manager'],
  'network.manage': ['admin', 'manager'],
  'merchants.view': ['admin', 'manager', 'accountant', 'support'],
  'merchants.manage': ['admin', 'manager'],
  'pickups.manage': ['admin', 'manager', 'dispatcher'],
  'finance.view': ['admin', 'manager', 'accountant'],
  'finance.manage': ['admin', 'accountant'],
  'tickets.view': ['admin', 'manager', 'support', 'dispatcher'],
  'tickets.manage': ['admin', 'manager', 'support'],
  'reports.view': ['admin', 'manager', 'accountant'],
  'users.manage': ['admin'],
  'settings.manage': ['admin'],
  'audit.view': ['admin'],
  'messages.view': ['admin', 'manager', 'support'],
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role | undefined | null, permission: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export interface PriceInput {
  basePrice: number;
  perKg: number;
  includedKg: number;
  expressExtra: number;
  sameDayExtra: number;
  codFeePct: number;
  codFeeMin: number;
  weightKg: number;
  service: ServiceType;
  codAmount: number;
  discountPct?: number;
  vatPct?: number;
}

export function computePrice(p: PriceInput) {
  const extraKg = Math.max(0, Math.ceil(p.weightKg - p.includedKg));
  let shipping = p.basePrice + extraKg * p.perKg;
  if (p.service === 'express') shipping += p.expressExtra;
  if (p.service === 'same_day') shipping += p.sameDayExtra;
  const discount = (shipping * (p.discountPct || 0)) / 100;
  shipping = shipping - discount;
  const codFee = p.codAmount > 0 ? Math.max(p.codFeeMin, (p.codAmount * p.codFeePct) / 100) : 0;
  const subtotal = shipping + codFee;
  const vat = (subtotal * (p.vatPct || 0)) / 100;
  const r = (n: number) => Math.round(n * 100) / 100;
  return { shipping: r(shipping), discount: r(discount), codFee: r(codFee), vat: r(vat), total: r(subtotal + vat), extraKg };
}

/** Normalises a city / zone name for matching ("طرابلس - غرب" ≡ "طرابلس — غرب" ≡ "طرابلس-غرب"). */
export const zoneKey = (s: string) =>
  String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/[‐-―−-]+/g, '-')
    .replace(/[ـً-ْ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ');
