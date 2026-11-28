// HSE rules engine: turns decoded AVL records into safety events and daily stats.
// Pure and deterministic (no I/O, no clock): the caller passes state in and persists state out.

import type { AvlRecord } from '../types/fleet.ts';
import { haversineMeters, isValidFix, pointInPolygon, type LatLon } from './geo.ts';
import {
  emptyDeviceState,
  type DailyStatsDelta,
  type DeviceSafetyState,
  type Geofence,
  type SafetyEventDraft,
  type SafetyEventType,
  type SafetySettings,
  type SafetySeverity,
} from './types.ts';

// Teltonika FMB AVL IDs used by the rules below.
export const IO = {
  DIN1: 1,
  FUEL_LITERS_CAN: 84, // 0.1 L
  FUEL_PERCENT_CAN: 89,
  CAN_SPEED: 81,
  IBUTTON: 78,
  ALARM: 236,
  IGNITION: 239,
  MOVEMENT: 240,
  TOWING: 246,
  CRASH: 247,
  JAMMING: 249,
  UNPLUG: 252,
  GREEN_DRIVING_TYPE: 253, // 1 accel, 2 braking, 3 cornering
  GREEN_DRIVING_VALUE: 254, // g * 100
} as const;

const MAX_GAP_FOR_ACCUMULATION_MS = 5 * 60 * 1000;
const MAX_PLAUSIBLE_SPEED_KMH = 250;
const MOVING_SPEED_KMH = 5;
const STOPPED_SPEED_KMH = 2;

export interface EvaluateInput {
  records: AvlRecord[];
  state: DeviceSafetyState | null;
  settings: SafetySettings;
  geofences: Geofence[];
  /** Fallback driver attribution when no iButton is present (e.g. "user:ahmed"). */
  defaultDriverKey: string | null;
  knownDriverKeys: Set<string>;
  hasActiveJourney: boolean;
}

export interface EvaluateResult {
  state: DeviceSafetyState;
  events: SafetyEventDraft[];
  stats: DailyStatsDelta[];
  /** Geofence ids entered during this batch (used for journey arrival detection). */
  enteredGeofences: number[];
}

function ioMap(record: AvlRecord): Map<number, string> {
  const map = new Map<number, string>();
  for (const el of record.ioElements || []) map.set(el.id, el.value);
  return map;
}

function num(value: string | undefined): number | null {
  if (value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function localDay(ts: number, offsetMin: number): string {
  return new Date(ts + offsetMin * 60000).toISOString().slice(0, 10);
}

export function localHour(ts: number, offsetMin: number): number {
  return new Date(ts + offsetMin * 60000).getUTCHours();
}

export function inNightWindow(hour: number, start: number | null, end: number | null): boolean {
  if (start === null || end === null || start === end) return false;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

/** iButton values arrive as an unsigned 64-bit decimal string; normalise to 16 hex digits. */
export function ibuttonKey(value: string | undefined): string | null {
  if (!value || value === '0') return null;
  try {
    const big = BigInt(value);
    if (big === 0n) return null;
    return big.toString(16).toUpperCase().padStart(16, '0');
  } catch {
    return null;
  }
}

export function geofenceContains(fence: Geofence, point: LatLon): boolean {
  if (fence.shape === 'circle') {
    if (fence.centerLat === null || fence.centerLon === null || !fence.radiusM) return false;
    return haversineMeters([fence.centerLat, fence.centerLon], point) <= fence.radiusM;
  }
  return !!fence.polygon && pointInPolygon(point, fence.polygon);
}

export function evaluateRecords(input: EvaluateInput): EvaluateResult {
  const s = input.settings;
  const state: DeviceSafetyState = { ...emptyDeviceState(), ...(input.state || {}) };
  state.io = { ...(state.io || {}) };
  state.insideGeofences = [...(state.insideGeofences || [])];
  state.unknownDriverKeys = [...(state.unknownDriverKeys || [])];
  const events: SafetyEventDraft[] = [];
  const statsMap = new Map<string, DailyStatsDelta>();
  const enteredGeofences: number[] = [];
  const fences = input.geofences.filter(f => f.enabled);

  const records = [...input.records]
    .filter(r => Number.isFinite(r.timestampMs))
    .sort((a, b) => a.timestampMs - b.timestampMs);

  for (const rec of records) {
    const ts = rec.timestampMs;
    // Buffered or duplicated records that are older than what we already processed are skipped
    // so that distances and counters are never double counted.
    if (state.lastTs !== null && ts <= state.lastTs) continue;

    const io = ioMap(rec);
    const canSpeed = num(io.get(IO.CAN_SPEED));
    const speed = Math.max(0, rec.speed ?? 0, canSpeed && canSpeed < MAX_PLAUSIBLE_SPEED_KMH ? canSpeed : 0);
    const ignitionRaw = io.get(IO.IGNITION);
    const ignitionOn = ignitionRaw !== undefined ? ignitionRaw === '1' : speed > MOVING_SPEED_KMH;
    const fix = isValidFix(rec.latitude, rec.longitude, rec.satellites);
    const point: LatLon | null = fix ? [rec.latitude, rec.longitude] : null;
    const moving = speed > MOVING_SPEED_KMH;
    const stopped = speed <= STOPPED_SPEED_KMH;
    const dt = state.lastTs === null ? 0 : ts - state.lastTs;
    const day = localDay(ts, s.timezoneOffsetMin);
    const iso = new Date(ts).toISOString();

    // --- Driver identification (iButton / RFID on IO 78) ---
    const key = ibuttonKey(io.get(IO.IBUTTON));
    if (key) state.driverKey = key;
    if (ignitionRaw === '0') state.driverKey = null;
    const driverKey = state.driverKey ?? input.defaultDriverKey;

    const emit = (type: SafetyEventType, severity: SafetySeverity, details: Record<string, unknown> = {}, geofenceId: number | null = null) => {
      events.push({
        type,
        severity,
        occurredAt: iso,
        latitude: point ? point[0] : null,
        longitude: point ? point[1] : null,
        speedKmh: speed,
        driverKey,
        geofenceId,
        details,
      });
    };

    // --- Daily totals ---
    if (state.day !== day) {
      state.day = day;
      state.dailyDrivingSec = 0;
      state.dailyAlerted = false;
    }
    const statKey = day + '|' + (driverKey || '');
    let stat = statsMap.get(statKey);
    if (!stat) {
      stat = { day, driverKey: driverKey || '', distanceKm: 0, drivingSeconds: 0, idleSeconds: 0 };
      statsMap.set(statKey, stat);
    }
    const accumulate = dt > 0 && dt <= MAX_GAP_FOR_ACCUMULATION_MS;
    if (accumulate && point && state.lastLat !== null && state.lastLon !== null) {
      const meters = haversineMeters([state.lastLat, state.lastLon], point);
      const impliedKmh = (meters / 1000) / (dt / 3600000);
      if (impliedKmh <= MAX_PLAUSIBLE_SPEED_KMH) stat.distanceKm += meters / 1000;
    }
    if (accumulate && moving) {
      stat.drivingSeconds += dt / 1000;
      state.dailyDrivingSec += dt / 1000;
    }
    if (accumulate && ignitionOn && stopped) stat.idleSeconds += dt / 1000;

    // --- Geofences ---
    const insideNow: Geofence[] = point ? fences.filter(f => geofenceContains(f, point)) : [];
    if (point) {
      const before = new Set(state.insideGeofences);
      const now = new Set(insideNow.map(f => f.id));
      for (const f of insideNow) {
        if (before.has(f.id)) continue;
        enteredGeofences.push(f.id);
        if (f.kind === 'restricted') emit('restricted_zone', 'critical', { geofence: f.name }, f.id);
        else if (f.kind === 'site') emit('geofence_enter', 'info', { geofence: f.name }, f.id);
      }
      for (const id of before) {
        if (now.has(id)) continue;
        const f = fences.find(x => x.id === id);
        if (f && f.kind !== 'speed_zone') emit('geofence_exit', 'info', { geofence: f.name }, f.id);
      }
      state.insideGeofences = [...now];
    }

    // --- Overspeed (global limit or the strictest zone limit) ---
    const zoneLimits = insideNow.filter(f => f.speedLimitKmh && f.speedLimitKmh > 0);
    const strictestZone = zoneLimits.sort((a, b) => (a.speedLimitKmh || 0) - (b.speedLimitKmh || 0))[0];
    const limit = strictestZone && strictestZone.speedLimitKmh! < s.speedLimitKmh ? strictestZone.speedLimitKmh! : s.speedLimitKmh;
    const isZone = !!strictestZone && limit === strictestZone.speedLimitKmh;
    if (speed > limit + s.speedToleranceKmh) {
      if (!state.overspeed) state.overspeed = { startTs: ts, maxSpeed: speed, limit, emitted: false, zone: isZone };
      state.overspeed.maxSpeed = Math.max(state.overspeed.maxSpeed, speed);
      if (!state.overspeed.emitted && ts - state.overspeed.startTs >= s.overspeedMinSeconds * 1000) {
        state.overspeed.emitted = true;
        emit(isZone ? 'zone_overspeed' : 'overspeed', speed >= limit + 30 ? 'critical' : 'warning', {
          limitKmh: limit,
          maxSpeedKmh: state.overspeed.maxSpeed,
          durationSec: Math.round((ts - state.overspeed.startTs) / 1000),
          ...(isZone ? { geofence: strictestZone!.name } : {}),
        }, isZone ? strictestZone!.id : null);
      }
    } else {
      state.overspeed = null;
    }

    // --- Harsh driving: device green-driving events, with a speed-delta fallback ---
    const greenType = num(io.get(IO.GREEN_DRIVING_TYPE));
    if (greenType !== null) state.hasGreenDriving = true;
    if (greenType !== null && greenType >= 1 && greenType <= 3 && rec.eventIoId === IO.GREEN_DRIVING_TYPE) {
      const gValue = num(io.get(IO.GREEN_DRIVING_VALUE));
      const type: SafetyEventType = greenType === 1 ? 'harsh_acceleration' : greenType === 2 ? 'harsh_braking' : 'harsh_cornering';
      emit(type, 'warning', { source: 'device', g: gValue !== null ? gValue / 100 : null });
    } else if (!state.hasGreenDriving && state.lastSpeed !== null && dt >= 1000 && dt <= 3000) {
      const rate = (speed - state.lastSpeed) / (dt / 1000);
      if (rate >= s.harshAccelKmhPerSec) emit('harsh_acceleration', 'warning', { source: 'speed', kmhPerSec: Math.round(rate * 10) / 10 });
      else if (-rate >= s.harshBrakeKmhPerSec) emit('harsh_braking', 'warning', { source: 'speed', kmhPerSec: Math.round(-rate * 10) / 10 });
    }

    // --- Rest periods, fatigue, night driving and journey rules ---
    const longGap = dt > s.minBreakMin * 60000;
    const resetSession = () => {
      state.drivingStartTs = null;
      state.fatigueAlerted = false;
      state.nightAlerted = false;
      state.noDriverAlerted = false;
      state.unplannedAlerted = false;
      state.unknownDriverKeys = [];
    };
    if (longGap) {
      resetSession();
      state.restStartTs = null;
    }
    if (moving) {
      if (state.restStartTs !== null && ts - state.restStartTs >= s.minBreakMin * 60000) resetSession();
      state.restStartTs = null;
      if (state.drivingStartTs === null) state.drivingStartTs = ts;
      const drivenMin = (ts - state.drivingStartTs) / 60000;
      if (!state.fatigueAlerted && drivenMin >= s.maxContinuousDrivingMin) {
        state.fatigueAlerted = true;
        emit('fatigue_continuous', 'critical', { drivenMinutes: Math.round(drivenMin), maxMinutes: s.maxContinuousDrivingMin });
      }
      if (!state.dailyAlerted && state.dailyDrivingSec >= s.maxDailyDrivingHours * 3600) {
        state.dailyAlerted = true;
        emit('fatigue_daily', 'warning', { drivenHours: Math.round(state.dailyDrivingSec / 360) / 10, maxHours: s.maxDailyDrivingHours });
      }
      if (!state.nightAlerted && inNightWindow(localHour(ts, s.timezoneOffsetMin), s.nightStartHour, s.nightEndHour)) {
        state.nightAlerted = true;
        emit('night_driving', 'warning', { window: `${s.nightStartHour}:00-${s.nightEndHour}:00` });
      }
      if (s.requireDriverId && !state.driverKey && !state.noDriverAlerted) {
        state.noDriverAlerted = true;
        emit('no_driver_id', 'warning');
      }
      if (state.driverKey && input.knownDriverKeys.size > 0 && !input.knownDriverKeys.has(state.driverKey) && !state.unknownDriverKeys.includes(state.driverKey)) {
        state.unknownDriverKeys.push(state.driverKey);
        emit('unknown_driver', 'warning', { driverKey: state.driverKey });
      }
      if (s.requireJourneyPlan && !input.hasActiveJourney && !state.unplannedAlerted) {
        state.unplannedAlerted = true;
        emit('journey_unplanned', 'warning');
      }
    } else if (stopped) {
      if (state.restStartTs === null) state.restStartTs = ts;
      if (ts - state.restStartTs >= s.minBreakMin * 60000) resetSession();
    }

    // --- Idling ---
    if (ignitionOn && stopped) {
      if (state.idleStartTs === null) state.idleStartTs = ts;
      const idleMin = (ts - state.idleStartTs) / 60000;
      if (!state.idleAlerted && idleMin >= s.idleAlertMin) {
        state.idleAlerted = true;
        emit('idle', 'info', { idleMinutes: Math.round(idleMin) });
      }
    } else {
      state.idleStartTs = null;
      state.idleAlerted = false;
    }

    // --- Rising-edge device alarms ---
    const rising = (id: number) => {
      const v = io.get(id);
      if (v === undefined) return false;
      const prev = state.io[String(id)];
      state.io[String(id)] = v;
      return v !== '0' && (prev === undefined || prev === '0' || rec.eventIoId === id);
    };
    if (rising(IO.ALARM)) emit('sos', 'critical', { source: 'IO236' });
    if (s.panicDin && s.panicDin >= 1 && s.panicDin <= 4 && rising(s.panicDin)) emit('sos', 'critical', { source: 'DIN' + s.panicDin });
    if (rising(IO.CRASH)) emit('crash', 'critical', { value: io.get(IO.CRASH) });
    if (rising(IO.UNPLUG)) emit('tamper_unplug', 'critical');
    if (rising(IO.JAMMING)) emit('gps_jamming', 'warning');
    if (rising(IO.TOWING)) emit('towing', 'warning');

    // --- Fuel: sudden drop (possible theft/leak) or refuel while parked ---
    const fuelPct = num(io.get(IO.FUEL_PERCENT_CAN));
    const fuelL = num(io.get(IO.FUEL_LITERS_CAN));
    const fuel = fuelPct !== null && fuelPct >= 0 && fuelPct <= 100
      ? { value: fuelPct, unit: '%' as const }
      : fuelL !== null && fuelL > 0
        ? { value: fuelL / 10, unit: 'L' as const }
        : null;
    if (fuel && speed < MOVING_SPEED_KMH) {
      if (!state.fuelRef || state.fuelRef.unit !== fuel.unit) {
        state.fuelRef = { ...fuel, ts };
        state.fuelAlerted = false;
      } else {
        const threshold = fuel.unit === '%' ? s.fuelDropPercent : s.fuelDropLiters;
        const delta = fuel.value - state.fuelRef.value;
        if (-delta >= threshold && !state.fuelAlerted) {
          state.fuelAlerted = true;
          emit('fuel_drop', 'critical', { from: state.fuelRef.value, to: fuel.value, unit: fuel.unit, minutes: Math.round((ts - state.fuelRef.ts) / 60000) });
        } else if (delta >= threshold) {
          emit('refuel', 'info', { from: state.fuelRef.value, to: fuel.value, unit: fuel.unit });
          state.fuelRef = { ...fuel, ts };
          state.fuelAlerted = false;
        }
      }
    } else if (moving) {
      state.fuelRef = null;
      state.fuelAlerted = false;
    }

    state.lastTs = ts;
    state.lastSpeed = speed;
    if (point) {
      state.lastLat = point[0];
      state.lastLon = point[1];
    }
    state.offlineAlerted = false;
  }

  const stats = [...statsMap.values()].filter(x => x.distanceKm > 0 || x.drivingSeconds > 0 || x.idleSeconds > 0);
  return { state, events, stats, enteredGeofences };
}

export interface ScoreRow {
  driverKey: string;
  distanceKm: number;
  drivingHours: number;
  penalty: number;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'E';
  counts: Record<string, number>;
}

/** Score = 100 − penalty points per 100 km (minimum 50 km so short trips are not over-penalised). */
export function computeScore(distanceKm: number, counts: Record<string, number>, weights: Partial<Record<string, number>>): { penalty: number; score: number; grade: ScoreRow['grade'] } {
  let penalty = 0;
  for (const [type, count] of Object.entries(counts)) penalty += (weights[type] || 0) * count;
  const per100 = (penalty * 100) / Math.max(distanceKm, 50);
  const score = Math.max(0, Math.min(100, Math.round(100 - per100)));
  const grade = score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'E';
  return { penalty, score, grade };
}
