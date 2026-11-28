// Shared types for the HSE / fleet-safety module (used by server and UI).

import type { LatLon } from './geo.ts';

export type SafetySeverity = 'info' | 'warning' | 'critical';

export type SafetyEventType =
  | 'overspeed'
  | 'zone_overspeed'
  | 'harsh_acceleration'
  | 'harsh_braking'
  | 'harsh_cornering'
  | 'fatigue_continuous'
  | 'fatigue_daily'
  | 'night_driving'
  | 'idle'
  | 'sos'
  | 'crash'
  | 'tamper_unplug'
  | 'gps_jamming'
  | 'towing'
  | 'fuel_drop'
  | 'refuel'
  | 'geofence_enter'
  | 'geofence_exit'
  | 'restricted_zone'
  | 'unknown_driver'
  | 'no_driver_id'
  | 'journey_unplanned'
  | 'journey_overdue'
  | 'journey_completed'
  | 'device_offline'
  | 'license_expiry';

export const SAFETY_EVENT_LABELS_AR: Record<SafetyEventType, string> = {
  overspeed: 'تجاوز السرعة',
  zone_overspeed: 'تجاوز سرعة المنطقة',
  harsh_acceleration: 'تسارع حاد',
  harsh_braking: 'فرملة حادة',
  harsh_cornering: 'انعطاف حاد',
  fatigue_continuous: 'قيادة متواصلة دون راحة',
  fatigue_daily: 'تجاوز ساعات القيادة اليومية',
  night_driving: 'قيادة في ساعات محظورة',
  idle: 'تشغيل المحرك دون حركة',
  sos: 'زر الاستغاثة SOS',
  crash: 'اصطدام محتمل',
  tamper_unplug: 'فصل جهاز التتبع',
  gps_jamming: 'تشويش على الإشارة',
  towing: 'سحب المركبة',
  fuel_drop: 'انخفاض مفاجئ في الوقود',
  refuel: 'تعبئة وقود',
  geofence_enter: 'دخول منطقة',
  geofence_exit: 'خروج من منطقة',
  restricted_zone: 'دخول منطقة محظورة',
  unknown_driver: 'سائق غير مسجل',
  no_driver_id: 'قيادة دون تعريف السائق',
  journey_unplanned: 'رحلة غير معتمدة',
  journey_overdue: 'تأخر وصول رحلة',
  journey_completed: 'وصول رحلة',
  device_offline: 'انقطاع اتصال الجهاز',
  license_expiry: 'قرب انتهاء رخصة السائق',
};

/** Penalty points per event, used by the driver scorecard. */
export const SCORE_WEIGHTS: Partial<Record<SafetyEventType, number>> = {
  overspeed: 5,
  zone_overspeed: 8,
  harsh_acceleration: 3,
  harsh_braking: 4,
  harsh_cornering: 3,
  fatigue_continuous: 10,
  fatigue_daily: 10,
  night_driving: 4,
  idle: 1,
  restricted_zone: 15,
  no_driver_id: 2,
  journey_unplanned: 3,
  crash: 20,
};

export interface NotificationSettings {
  minSeverity: SafetySeverity;
  webhookUrl: string;
  telegramBotToken: string;
  telegramChatId: string;
  smsGatewayUrl: string;
  smsRecipients: string;
}

export interface SafetySettings {
  speedLimitKmh: number;
  speedToleranceKmh: number;
  overspeedMinSeconds: number;
  harshAccelKmhPerSec: number;
  harshBrakeKmhPerSec: number;
  maxContinuousDrivingMin: number;
  minBreakMin: number;
  maxDailyDrivingHours: number;
  /** Local hour (0-23) when restricted night driving begins, or null to disable. */
  nightStartHour: number | null;
  nightEndHour: number | null;
  idleAlertMin: number;
  fuelDropPercent: number;
  fuelDropLiters: number;
  requireDriverId: boolean;
  requireJourneyPlan: boolean;
  /** Digital input number (1-4) wired to a panic button, or null if only IO 236 alarm is used. */
  panicDin: number | null;
  offlineAlertHours: number;
  licenseExpiryWarnDays: number;
  /** Minutes east of UTC used for daily totals and night-driving windows (Libya: 120). */
  timezoneOffsetMin: number;
  notifications: NotificationSettings;
}

export const DEFAULT_SAFETY_SETTINGS: SafetySettings = {
  speedLimitKmh: 100,
  speedToleranceKmh: 5,
  overspeedMinSeconds: 10,
  harshAccelKmhPerSec: 12,
  harshBrakeKmhPerSec: 14,
  maxContinuousDrivingMin: 240,
  minBreakMin: 30,
  maxDailyDrivingHours: 10,
  nightStartHour: null,
  nightEndHour: null,
  idleAlertMin: 15,
  fuelDropPercent: 10,
  fuelDropLiters: 20,
  requireDriverId: false,
  requireJourneyPlan: false,
  panicDin: null,
  offlineAlertHours: 6,
  licenseExpiryWarnDays: 30,
  timezoneOffsetMin: 120,
  notifications: {
    minSeverity: 'critical',
    webhookUrl: '',
    telegramBotToken: '',
    telegramChatId: '',
    smsGatewayUrl: '',
    smsRecipients: '',
  },
};

export type GeofenceKind = 'restricted' | 'site' | 'speed_zone';

export interface Geofence {
  id: number;
  companyId: string | null;
  name: string;
  kind: GeofenceKind;
  shape: 'circle' | 'polygon';
  centerLat: number | null;
  centerLon: number | null;
  radiusM: number | null;
  polygon: LatLon[] | null;
  speedLimitKmh: number | null;
  enabled: boolean;
}

export interface SafetyEventDraft {
  type: SafetyEventType;
  severity: SafetySeverity;
  occurredAt: string;
  latitude: number | null;
  longitude: number | null;
  speedKmh: number | null;
  driverKey: string | null;
  geofenceId: number | null;
  details: Record<string, unknown>;
}

export interface DailyStatsDelta {
  day: string; // YYYY-MM-DD in the configured local timezone
  driverKey: string;
  distanceKm: number;
  drivingSeconds: number;
  idleSeconds: number;
}

/** Per-device rolling state, persisted between batches and restarts. */
export interface DeviceSafetyState {
  lastTs: number | null;
  lastLat: number | null;
  lastLon: number | null;
  lastSpeed: number | null;
  driverKey: string | null;
  overspeed: { startTs: number; maxSpeed: number; limit: number; emitted: boolean; zone: boolean } | null;
  drivingStartTs: number | null;
  restStartTs: number | null;
  fatigueAlerted: boolean;
  nightAlerted: boolean;
  noDriverAlerted: boolean;
  unplannedAlerted: boolean;
  unknownDriverKeys: string[];
  day: string | null;
  dailyDrivingSec: number;
  dailyAlerted: boolean;
  idleStartTs: number | null;
  idleAlerted: boolean;
  fuelRef: { value: number; unit: '%' | 'L'; ts: number } | null;
  fuelAlerted: boolean;
  insideGeofences: number[];
  io: Record<string, string>;
  hasGreenDriving: boolean;
  offlineAlerted: boolean;
}

export function emptyDeviceState(): DeviceSafetyState {
  return {
    lastTs: null,
    lastLat: null,
    lastLon: null,
    lastSpeed: null,
    driverKey: null,
    overspeed: null,
    drivingStartTs: null,
    restStartTs: null,
    fatigueAlerted: false,
    nightAlerted: false,
    noDriverAlerted: false,
    unplannedAlerted: false,
    unknownDriverKeys: [],
    day: null,
    dailyDrivingSec: 0,
    dailyAlerted: false,
    idleStartTs: null,
    idleAlerted: false,
    fuelRef: null,
    fuelAlerted: false,
    insideGeofences: [],
    io: {},
    hasGreenDriving: false,
    offlineAlerted: false,
  };
}

/** Merge defaults with stored partial settings, ignoring unknown or mistyped keys. */
export function mergeSettings(...layers: Array<Partial<SafetySettings> | null | undefined>): SafetySettings {
  const out: SafetySettings = { ...DEFAULT_SAFETY_SETTINGS, notifications: { ...DEFAULT_SAFETY_SETTINGS.notifications } };
  for (const layer of layers) {
    if (!layer || typeof layer !== 'object') continue;
    for (const key of Object.keys(DEFAULT_SAFETY_SETTINGS) as (keyof SafetySettings)[]) {
      if (key === 'notifications') continue;
      const value = (layer as Record<string, unknown>)[key];
      const def = DEFAULT_SAFETY_SETTINGS[key];
      if (value === undefined) continue;
      if (key === 'nightStartHour' || key === 'nightEndHour' || key === 'panicDin') {
        if (value === null || (typeof value === 'number' && Number.isFinite(value))) (out as unknown as Record<string, unknown>)[key] = value;
      } else if (typeof value === typeof def) {
        (out as unknown as Record<string, unknown>)[key] = value;
      }
    }
    const n = (layer as Partial<SafetySettings>).notifications;
    if (n && typeof n === 'object') {
      for (const key of Object.keys(DEFAULT_SAFETY_SETTINGS.notifications) as (keyof NotificationSettings)[]) {
        const value = (n as unknown as Record<string, unknown>)[key];
        if (typeof value === 'string') (out.notifications as unknown as Record<string, string>)[key] = value;
      }
    }
  }
  return out;
}
