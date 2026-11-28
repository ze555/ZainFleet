// Database-backed HSE service: schema, caches, batch processing, timers, notifications, audit.

import type { Pool, PoolClient } from 'pg';
import type { AvlRecord } from '../types/fleet.ts';
import { evaluateRecords } from './engine.ts';
import { sendAlert, severityAtLeast } from './notify.ts';
import {
  emptyDeviceState,
  mergeSettings,
  SAFETY_EVENT_LABELS_AR,
  type DeviceSafetyState,
  type Geofence,
  type SafetyEventDraft,
  type SafetySettings,
} from './types.ts';

export const GLOBAL_SCOPE = '*';

export interface SafetyDeps {
  companyOf(imei: string): string | null;
  /** Driver attribution used when the vehicle has no iButton reader, e.g. "user:ahmed". */
  defaultDriverKey(imei: string): string | null;
  vehicleLabel(imei: string): string;
  listDevices(): { imei: string; lastPacketAt?: string | null }[];
}

export interface AuditEntry {
  actor: string | null;
  role: string | null;
  companyId: string | null;
  action: string;
  target?: string | null;
  status?: number | null;
  ip?: string | null;
  details?: Record<string, unknown>;
}

interface ActiveJourney {
  id: number;
  imei: string;
  companyId: string | null;
  status: string;
  plannedStart: number;
  plannedEnd: number;
  graceMinutes: number;
  destinationGeofenceId: number | null;
  title: string;
}

export const SAFETY_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS fleet_safety_settings (
  company_id text PRIMARY KEY,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS fleet_geofences (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id text,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('restricted','site','speed_zone')),
  shape text NOT NULL CHECK (shape IN ('circle','polygon')),
  center_lat double precision,
  center_lon double precision,
  radius_m double precision CHECK (radius_m IS NULL OR radius_m > 0),
  polygon jsonb,
  speed_limit_kmh integer CHECK (speed_limit_kmh IS NULL OR speed_limit_kmh > 0),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS fleet_drivers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id text,
  name text NOT NULL,
  driver_key text UNIQUE,
  phone text,
  license_no text,
  license_expiry date,
  license_alerted_on date,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS fleet_journeys (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id text,
  imei varchar(15) NOT NULL,
  driver_id bigint REFERENCES fleet_drivers(id) ON DELETE SET NULL,
  title text NOT NULL,
  origin_name text,
  destination_geofence_id bigint REFERENCES fleet_geofences(id) ON DELETE SET NULL,
  planned_start timestamptz NOT NULL,
  planned_end timestamptz NOT NULL,
  grace_minutes integer NOT NULL DEFAULT 30 CHECK (grace_minutes >= 0),
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','active','overdue','completed','cancelled')),
  started_at timestamptz,
  completed_at timestamptz,
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (planned_end > planned_start)
);
CREATE INDEX IF NOT EXISTS idx_fleet_journeys_status ON fleet_journeys(status, imei);
CREATE TABLE IF NOT EXISTS fleet_safety_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  imei varchar(15) NOT NULL,
  company_id text,
  type text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('info','warning','critical')),
  occurred_at timestamptz NOT NULL,
  latitude double precision,
  longitude double precision,
  speed_kmh double precision,
  driver_key text,
  geofence_id bigint,
  journey_id bigint,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  acknowledged_by text,
  acknowledged_at timestamptz,
  ack_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fleet_safety_events_company ON fleet_safety_events(company_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_fleet_safety_events_imei ON fleet_safety_events(imei, occurred_at DESC);
CREATE TABLE IF NOT EXISTS fleet_daily_stats (
  imei varchar(15) NOT NULL,
  day date NOT NULL,
  driver_key text NOT NULL DEFAULT '',
  distance_km double precision NOT NULL DEFAULT 0,
  driving_seconds double precision NOT NULL DEFAULT 0,
  idle_seconds double precision NOT NULL DEFAULT 0,
  PRIMARY KEY (imei, day, driver_key)
);
CREATE TABLE IF NOT EXISTS fleet_safety_state (
  imei varchar(15) PRIMARY KEY,
  state jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS fleet_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor text,
  role text,
  company_id text,
  action text NOT NULL,
  target text,
  status integer,
  ip text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_fleet_audit_company ON fleet_audit_log(company_id, at DESC);
`;

export function rowToGeofence(r: Record<string, unknown>): Geofence {
  return {
    id: Number(r.id),
    companyId: (r.company_id as string) ?? null,
    name: String(r.name),
    kind: r.kind as Geofence['kind'],
    shape: r.shape as Geofence['shape'],
    centerLat: r.center_lat === null ? null : Number(r.center_lat),
    centerLon: r.center_lon === null ? null : Number(r.center_lon),
    radiusM: r.radius_m === null ? null : Number(r.radius_m),
    polygon: (r.polygon as Geofence['polygon']) ?? null,
    speedLimitKmh: r.speed_limit_kmh === null ? null : Number(r.speed_limit_kmh),
    enabled: !!r.enabled,
  };
}

export class SafetyService {
  private settingsByScope = new Map<string, Partial<SafetySettings>>();
  private geofences: Geofence[] = [];
  private driverKeysByCompany = new Map<string, Set<string>>();
  private states = new Map<string, DeviceSafetyState>();
  private queues = new Map<string, Promise<void>>();
  private journeys: ActiveJourney[] = [];
  private notifyCooldown = new Map<string, number>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private pool: Pool, private deps: SafetyDeps) {}

  async init(): Promise<void> {
    await this.pool.query(SAFETY_SCHEMA_SQL);
    await Promise.all([this.reloadSettings(), this.reloadGeofences(), this.reloadDrivers(), this.reloadJourneys()]);
    console.log(`[Safety] Ready: ${this.geofences.length} geofences, ${this.journeys.length} open journeys`);
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick().catch(e => console.error('[Safety] tick failed', e)), 60_000);
    this.timer.unref();
  }

  // ---------- caches ----------
  async reloadSettings() {
    const { rows } = await this.pool.query('SELECT company_id, settings FROM fleet_safety_settings');
    this.settingsByScope = new Map(rows.map(r => [r.company_id as string, r.settings as Partial<SafetySettings>]));
  }
  async reloadGeofences() {
    const { rows } = await this.pool.query('SELECT * FROM fleet_geofences ORDER BY id');
    this.geofences = rows.map(rowToGeofence);
  }
  async reloadDrivers() {
    const { rows } = await this.pool.query('SELECT company_id, driver_key FROM fleet_drivers WHERE enabled AND driver_key IS NOT NULL');
    const map = new Map<string, Set<string>>();
    for (const r of rows) {
      const scope = (r.company_id as string) || GLOBAL_SCOPE;
      if (!map.has(scope)) map.set(scope, new Set());
      map.get(scope)!.add(String(r.driver_key).toUpperCase());
    }
    this.driverKeysByCompany = map;
  }
  async reloadJourneys() {
    const { rows } = await this.pool.query("SELECT id, imei, company_id, status, planned_start, planned_end, grace_minutes, destination_geofence_id, title FROM fleet_journeys WHERE status IN ('planned','active','overdue')");
    this.journeys = rows.map(r => ({
      id: Number(r.id),
      imei: r.imei,
      companyId: r.company_id ?? null,
      status: r.status,
      plannedStart: new Date(r.planned_start).getTime(),
      plannedEnd: new Date(r.planned_end).getTime(),
      graceMinutes: Number(r.grace_minutes),
      destinationGeofenceId: r.destination_geofence_id === null ? null : Number(r.destination_geofence_id),
      title: r.title,
    }));
  }

  rawSettings(scope: string): Partial<SafetySettings> {
    return this.settingsByScope.get(scope) || {};
  }

  effectiveSettings(companyId: string | null): SafetySettings {
    const global = this.settingsByScope.get(GLOBAL_SCOPE);
    const company = companyId ? this.settingsByScope.get(companyId) : undefined;
    // Notification channels are never inherited from the global scope into a company,
    // so one tenant's alerts cannot be routed to another tenant's chat.
    const merged = mergeSettings(global, company);
    if (companyId && global?.notifications && !company?.notifications) merged.notifications = mergeSettings().notifications;
    return merged;
  }

  async saveSettings(scope: string, settings: Partial<SafetySettings>): Promise<void> {
    await this.pool.query(
      'INSERT INTO fleet_safety_settings(company_id, settings, updated_at) VALUES ($1,$2::jsonb,now()) ON CONFLICT (company_id) DO UPDATE SET settings=EXCLUDED.settings, updated_at=now()',
      [scope, JSON.stringify(settings)],
    );
    this.settingsByScope.set(scope, settings);
  }

  geofencesFor(companyId: string | null): Geofence[] {
    return this.geofences.filter(g => g.companyId === null || g.companyId === companyId);
  }

  private knownDrivers(companyId: string | null): Set<string> {
    const out = new Set<string>(this.driverKeysByCompany.get(GLOBAL_SCOPE) || []);
    if (companyId) for (const k of this.driverKeysByCompany.get(companyId) || []) out.add(k);
    return out;
  }

  private activeJourneyFor(imei: string, now: number): ActiveJourney | undefined {
    return this.journeys.find(j => j.imei === imei && (j.status === 'active' || j.status === 'overdue' || (j.status === 'planned' && now >= j.plannedStart - 2 * 3600_000)));
  }

  private async loadState(imei: string): Promise<DeviceSafetyState> {
    const cached = this.states.get(imei);
    if (cached) return cached;
    const { rows } = await this.pool.query('SELECT state FROM fleet_safety_state WHERE imei=$1', [imei]);
    const state = rows[0] ? { ...emptyDeviceState(), ...(rows[0].state as DeviceSafetyState) } : emptyDeviceState();
    this.states.set(imei, state);
    return state;
  }

  // ---------- ingestion ----------
  /** Queue a decoded batch for rule evaluation. Never throws: safety must not block tracker ACKs. */
  processBatch(imei: string, records: AvlRecord[]): Promise<void> {
    const prev = this.queues.get(imei) || Promise.resolve();
    const next = prev
      .then(() => this.processNow(imei, records))
      .catch(e => console.error('[Safety] processing failed for', imei, e));
    this.queues.set(imei, next);
    void next.finally(() => { if (this.queues.get(imei) === next) this.queues.delete(imei); });
    return next;
  }

  private async processNow(imei: string, records: AvlRecord[]): Promise<void> {
    if (!records.length) return;
    const companyId = this.deps.companyOf(imei);
    const settings = this.effectiveSettings(companyId);
    const state = await this.loadState(imei);
    const now = Date.now();
    const journey = this.activeJourneyFor(imei, now);
    const result = evaluateRecords({
      records,
      state,
      settings,
      geofences: this.geofencesFor(companyId),
      defaultDriverKey: this.deps.defaultDriverKey(imei),
      knownDriverKeys: this.knownDrivers(companyId),
      hasActiveJourney: !!journey,
    });

    const client = await this.pool.connect();
    const inserted: { id: number; draft: SafetyEventDraft }[] = [];
    try {
      await client.query('BEGIN');
      for (const ev of result.events) {
        inserted.push({ id: await this.insertEvent(client, imei, companyId, ev, journey?.id ?? null), draft: ev });
      }
      for (const st of result.stats) {
        await client.query(
          `INSERT INTO fleet_daily_stats(imei, day, driver_key, distance_km, driving_seconds, idle_seconds) VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT (imei, day, driver_key) DO UPDATE SET distance_km=fleet_daily_stats.distance_km+EXCLUDED.distance_km,
           driving_seconds=fleet_daily_stats.driving_seconds+EXCLUDED.driving_seconds, idle_seconds=fleet_daily_stats.idle_seconds+EXCLUDED.idle_seconds`,
          [imei, st.day, st.driverKey, st.distanceKm, st.drivingSeconds, st.idleSeconds],
        );
      }
      if (journey && journey.status === 'planned' && records.some(r => r.speed > 5)) {
        await client.query("UPDATE fleet_journeys SET status='active', started_at=COALESCE(started_at, now()) WHERE id=$1 AND status='planned'", [journey.id]);
        journey.status = 'active';
      }
      if (journey && journey.destinationGeofenceId !== null && result.enteredGeofences.includes(journey.destinationGeofenceId)) {
        await client.query("UPDATE fleet_journeys SET status='completed', completed_at=now() WHERE id=$1", [journey.id]);
        const draft: SafetyEventDraft = {
          ...this.blankDraft('journey_completed', 'info'),
          latitude: result.state.lastLat,
          longitude: result.state.lastLon,
          driverKey: result.state.driverKey ?? this.deps.defaultDriverKey(imei),
          details: { journey: journey.title, late: now > journey.plannedEnd },
        };
        inserted.push({ id: await this.insertEvent(client, imei, companyId, draft, journey.id), draft });
        this.journeys = this.journeys.filter(j => j.id !== journey.id);
      }
      await client.query(
        'INSERT INTO fleet_safety_state(imei, state, updated_at) VALUES ($1,$2::jsonb,now()) ON CONFLICT (imei) DO UPDATE SET state=EXCLUDED.state, updated_at=now()',
        [imei, JSON.stringify(result.state)],
      );
      await client.query('COMMIT');
      this.states.set(imei, result.state);
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
    for (const { draft } of inserted) void this.notify(imei, companyId, draft, settings);
  }

  private blankDraft(type: SafetyEventDraft['type'], severity: SafetyEventDraft['severity']): SafetyEventDraft {
    return { type, severity, occurredAt: new Date().toISOString(), latitude: null, longitude: null, speedKmh: null, driverKey: null, geofenceId: null, details: {} };
  }

  private async insertEvent(db: Pool | PoolClient, imei: string, companyId: string | null, ev: SafetyEventDraft, journeyId: number | null): Promise<number> {
    const { rows } = await db.query(
      `INSERT INTO fleet_safety_events(imei, company_id, type, severity, occurred_at, latitude, longitude, speed_kmh, driver_key, geofence_id, journey_id, details)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb) RETURNING id`,
      [imei, companyId, ev.type, ev.severity, ev.occurredAt, ev.latitude, ev.longitude, ev.speedKmh, ev.driverKey, ev.geofenceId, journeyId, JSON.stringify(ev.details)],
    );
    return Number(rows[0].id);
  }

  /** Record an event raised outside the AVL stream (timers, manual). */
  async raise(imei: string, draft: SafetyEventDraft, journeyId: number | null = null): Promise<number> {
    const companyId = this.deps.companyOf(imei);
    const id = await this.insertEvent(this.pool, imei, companyId, draft, journeyId);
    void this.notify(imei, companyId, draft, this.effectiveSettings(companyId));
    return id;
  }

  private async notify(imei: string, companyId: string | null, ev: SafetyEventDraft, settings: SafetySettings): Promise<void> {
    const n = settings.notifications;
    if (!severityAtLeast(ev.severity, n.minSeverity)) return;
    if (!n.webhookUrl && !n.telegramBotToken && !n.smsGatewayUrl) return;
    const delayedMin = (Date.now() - new Date(ev.occurredAt).getTime()) / 60000;
    if (delayedMin > 60 && ev.severity !== 'critical') return; // old buffered data: keep in log only
    const key = imei + '|' + ev.type;
    const last = this.notifyCooldown.get(key) || 0;
    if (Date.now() - last < 5 * 60_000) return;
    this.notifyCooldown.set(key, Date.now());
    if (this.notifyCooldown.size > 5000) this.notifyCooldown.clear();
    const title = SAFETY_EVENT_LABELS_AR[ev.type] + (delayedMin > 15 ? ' (بيانات متأخرة)' : '');
    const results = await sendAlert(n, {
      severity: ev.severity,
      title,
      vehicle: this.deps.vehicleLabel(imei),
      imei,
      occurredAt: ev.occurredAt,
      latitude: ev.latitude,
      longitude: ev.longitude,
      speedKmh: ev.speedKmh,
      details: ev.details,
    });
    const failed = Object.entries(results).filter(([, v]) => v !== 'ok');
    if (failed.length) console.warn('[Safety] notification failures', companyId, failed);
  }

  // ---------- periodic checks ----------
  async tick(now = Date.now()): Promise<void> {
    // Device offline
    for (const d of this.deps.listDevices()) {
      if (!d.lastPacketAt) continue;
      const settings = this.effectiveSettings(this.deps.companyOf(d.imei));
      const ageH = (now - new Date(d.lastPacketAt).getTime()) / 3600_000;
      if (!(ageH >= settings.offlineAlertHours)) continue;
      const state = await this.loadState(d.imei);
      if (state.offlineAlerted) continue;
      state.offlineAlerted = true;
      await this.pool.query(
        'INSERT INTO fleet_safety_state(imei, state, updated_at) VALUES ($1,$2::jsonb,now()) ON CONFLICT (imei) DO UPDATE SET state=EXCLUDED.state, updated_at=now()',
        [d.imei, JSON.stringify(state)],
      );
      await this.raise(d.imei, { ...this.blankDraft('device_offline', 'warning'), latitude: state.lastLat, longitude: state.lastLon, driverKey: state.driverKey ?? this.deps.defaultDriverKey(d.imei), details: { hoursSinceLastData: Math.round(ageH * 10) / 10 } });
    }

    // Journeys overdue
    for (const j of this.journeys) {
      if (j.status === 'overdue') continue;
      if (now <= j.plannedEnd + j.graceMinutes * 60_000) continue;
      await this.pool.query("UPDATE fleet_journeys SET status='overdue' WHERE id=$1 AND status IN ('planned','active')", [j.id]);
      j.status = 'overdue';
      const state = await this.loadState(j.imei);
      await this.raise(j.imei, { ...this.blankDraft('journey_overdue', 'critical'), latitude: state.lastLat, longitude: state.lastLon, driverKey: state.driverKey ?? this.deps.defaultDriverKey(j.imei), details: { journey: j.title, plannedEnd: new Date(j.plannedEnd).toISOString() } }, j.id);
    }

    // Driver licence expiry, at most once per day per driver
    const { rows } = await this.pool.query(
      `SELECT d.id, d.name, d.company_id, d.license_expiry FROM fleet_drivers d
       WHERE d.enabled AND d.license_expiry IS NOT NULL AND (d.license_alerted_on IS NULL OR d.license_alerted_on < CURRENT_DATE)
       AND d.license_expiry <= CURRENT_DATE + ($1::int * INTERVAL '1 day')`,
      [this.effectiveSettings(null).licenseExpiryWarnDays],
    );
    for (const r of rows) {
      const imei = this.deps.listDevices().find(d => this.deps.companyOf(d.imei) === (r.company_id ?? null))?.imei;
      await this.pool.query('UPDATE fleet_drivers SET license_alerted_on=CURRENT_DATE WHERE id=$1', [r.id]);
      if (!imei) continue;
      const expired = new Date(r.license_expiry).getTime() < now;
      await this.raise(imei, { ...this.blankDraft('license_expiry', expired ? 'critical' : 'warning'), details: { driver: r.name, licenseExpiry: new Date(r.license_expiry).toISOString().slice(0, 10), expired } });
    }
  }

  // ---------- audit ----------
  async audit(entry: AuditEntry): Promise<void> {
    try {
      await this.pool.query(
        'INSERT INTO fleet_audit_log(actor, role, company_id, action, target, status, ip, details) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)',
        [entry.actor, entry.role, entry.companyId, entry.action.slice(0, 200), entry.target?.slice(0, 200) ?? null, entry.status ?? null, entry.ip ?? null, JSON.stringify(entry.details || {})],
      );
    } catch (e) {
      console.error('[Audit] write failed', e);
    }
  }

  // ---------- maintenance ----------
  async deleteDeviceData(client: PoolClient, imei: string): Promise<void> {
    await client.query('DELETE FROM fleet_safety_events WHERE imei=$1', [imei]);
    await client.query('DELETE FROM fleet_daily_stats WHERE imei=$1', [imei]);
    await client.query('DELETE FROM fleet_safety_state WHERE imei=$1', [imei]);
    await client.query('DELETE FROM fleet_journeys WHERE imei=$1', [imei]);
  }
  forgetDevice(imei: string): void {
    this.states.delete(imei);
    this.journeys = this.journeys.filter(j => j.imei !== imei);
  }
}
