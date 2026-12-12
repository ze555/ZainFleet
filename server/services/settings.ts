import { getSetting, setSetting } from '../lib/db.js';

export interface CompanySettings {
  name: string;
  name_en: string;
  tagline: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  website: string;
  cr_number: string;
  vat_number: string;
  currency: string;
  vat_pct: number;
  tracking_prefix: string;
  public_url: string;
  max_attempts: number;
  require_otp: boolean;
  allow_recipient_confirm: boolean;
  auto_return_after_max_attempts: boolean;
  sms_enabled: boolean;
  working_hours: string;
  templates: Record<string, string>;
}

export const DEFAULT_SETTINGS: CompanySettings = {
  name: 'زين فليت إكسبرس',
  name_en: 'ZainFleet Express',
  tagline: 'شحنتك في أمان… من الباب إلى الباب',
  phone: '920000000',
  whatsapp: '966500000000',
  email: 'care@zainfleet.example',
  address: 'الرياض — طريق الملك فهد',
  website: '',
  cr_number: '1010000000',
  vat_number: '300000000000003',
  currency: 'ر.س',
  vat_pct: 15,
  tracking_prefix: 'ZF',
  public_url: '',
  max_attempts: 3,
  require_otp: false,
  allow_recipient_confirm: true,
  auto_return_after_max_attempts: true,
  sms_enabled: true,
  working_hours: 'السبت – الخميس، 8 ص – 10 م',
  templates: {
    created: 'مرحباً {name}، تم تسجيل شحنتك رقم {tracking} من {sender}. تتبّع شحنتك: {link}',
    out_for_delivery:
      'مرحباً {name}، شحنتك {tracking} خرجت للتوصيل مع المندوب {driver}. رمز الاستلام: {otp}. تتبّع المندوب مباشرة: {link}',
    delivered: 'تم تسليم شحنتك {tracking} بنجاح. شكراً لاختيارك {company}! قيّم تجربتك: {link}',
    failed_attempt: 'تعذّر تسليم شحنتك {tracking} ({reason}). سنعيد المحاولة قريباً، ويمكنك تحديث العنوان أو الموعد: {link}',
    returned: 'تمت إعادة الشحنة {tracking} إلى المرسل.',
  },
};

let cache: { value: CompanySettings; at: number } | null = null;

export async function companySettings(): Promise<CompanySettings> {
  if (cache && Date.now() - cache.at < 10_000) return cache.value;
  const stored = await getSetting<Partial<CompanySettings>>('company', {});
  const value = { ...DEFAULT_SETTINGS, ...stored, templates: { ...DEFAULT_SETTINGS.templates, ...(stored.templates || {}) } };
  cache = { value, at: Date.now() };
  return value;
}

export async function saveCompanySettings(patch: Partial<CompanySettings>) {
  const current = await companySettings();
  const next = { ...current, ...patch, templates: { ...current.templates, ...(patch.templates || {}) } };
  await setSetting('company', next);
  cache = null;
  return next;
}
