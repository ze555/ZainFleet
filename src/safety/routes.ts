// HTTP API for the HSE / safety centre. Every query is tenant-scoped through the deps callbacks.

import type { Express, Request, Response } from 'express';
import type { Pool } from 'pg';
import { computeScore } from './engine.ts';
import { isValidPolygon } from './geo.ts';
import { validateOutboundUrl, sendAlert } from './notify.ts';
import { GLOBAL_SCOPE, rowToGeofence, type SafetyService } from './service.ts';
import { DEFAULT_SAFETY_SETTINGS, SAFETY_EVENT_LABELS_AR, SCORE_WEIGHTS, type SafetySettings } from './types.ts';

type Identity = { user: string; role: 'admin' | 'company_admin' | 'employee' | 'user'; companyId: string | null };

export interface SafetyRouteDeps {
  /** Returns null until the safety schema is initialised. */
  service(): SafetyService | null;
  pool: Pool;
  identity(req: Request): Identity | null;
  visibleImeis(req: Request): string[];
  companyOf(imei: string): string | null;
  companyExists(id: string): boolean;
  vehicleLabel(imei: string): string;
  userDriverLabel(username: string): string | null;
}

const MAX_RANGE_DAYS = 370;

function parseRange(req: Request): { from: Date; to: Date } | null {
  const to = req.query.to ? new Date(String(req.query.to)) : new Date();
  const from = req.query.from ? new Date(String(req.query.from)) : new Date(to.getTime() - 7 * 86400_000);
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from > to) return null;
  if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86400_000) return null;
  return { from, to };
}

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // spreadsheet formula injection guard
  return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function sendCsv(res: Response, filename: string, header: string[], rows: unknown[][]) {
  const body = '﻿' + [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(body);
}

function maskSettings(s: Partial<SafetySettings>): Record<string, unknown> {
  const n = s.notifications;
  return {
    ...s,
    notifications: n
      ? { ...n, telegramBotToken: n.telegramBotToken ? '••••' + n.telegramBotToken.slice(-4) : '', hasTelegramToken: !!n.telegramBotToken }
      : undefined,
  };
}

const NUMERIC_LIMITS: Partial<Record<keyof SafetySettings, [number, number]>> = {
  speedLimitKmh: [10, 250],
  speedToleranceKmh: [0, 50],
  overspeedMinSeconds: [0, 600],
  harshAccelKmhPerSec: [5, 40],
  harshBrakeKmhPerSec: [5, 40],
  maxContinuousDrivingMin: [30, 900],
  minBreakMin: [5, 240],
  maxDailyDrivingHours: [1, 24],
  idleAlertMin: [1, 240],
  fuelDropPercent: [2, 100],
  fuelDropLiters: [2, 2000],
  offlineAlertHours: [1, 720],
  licenseExpiryWarnDays: [1, 365],
  timezoneOffsetMin: [-720, 840],
};

/** Validates a settings payload. Returns the clean partial settings or an Arabic error. */
export function validateSettings(body: unknown, previous: Partial<SafetySettings>): { value?: Partial<SafetySettings>; error?: string } {
  if (!body || typeof body !== 'object') return { error: 'بيانات غير صالحة' };
  const b = body as Record<string, unknown>;
  const out: Partial<SafetySettings> = {};
  for (const [key, [min, max]] of Object.entries(NUMERIC_LIMITS) as [keyof SafetySettings, [number, number]][]) {
    if (b[key] === undefined) continue;
    const v = Number(b[key]);
    if (!Number.isFinite(v) || v < min || v > max) return { error: `القيمة ${key} يجب أن تكون بين ${min} و ${max}` };
    (out as Record<string, unknown>)[key] = v;
  }
  for (const key of ['nightStartHour', 'nightEndHour'] as const) {
    if (b[key] === undefined) continue;
    if (b[key] === null || b[key] === '') { out[key] = null; continue; }
    const v = Number(b[key]);
    if (!Number.isInteger(v) || v < 0 || v > 23) return { error: 'ساعات القيادة الليلية يجب أن تكون بين 0 و 23' };
    out[key] = v;
  }
  if (b.panicDin !== undefined) {
    if (b.panicDin === null || b.panicDin === '') out.panicDin = null;
    else {
      const v = Number(b.panicDin);
      if (!Number.isInteger(v) || v < 1 || v > 4) return { error: 'مدخل زر الاستغاثة يجب أن يكون من 1 إلى 4' };
      out.panicDin = v;
    }
  }
  for (const key of ['requireDriverId', 'requireJourneyPlan'] as const) if (typeof b[key] === 'boolean') out[key] = b[key] as boolean;
  if (b.notifications && typeof b.notifications === 'object') {
    const n = b.notifications as Record<string, unknown>;
    const prev = previous.notifications || DEFAULT_SAFETY_SETTINGS.notifications;
    const str = (k: string, maxLen: number) => (typeof n[k] === 'string' ? (n[k] as string).trim().slice(0, maxLen) : undefined);
    const minSeverity = ['info', 'warning', 'critical'].includes(String(n.minSeverity)) ? (n.minSeverity as 'info' | 'warning' | 'critical') : prev.minSeverity;
    const webhookUrl = str('webhookUrl', 500) ?? prev.webhookUrl;
    const smsGatewayUrl = str('smsGatewayUrl', 500) ?? prev.smsGatewayUrl;
    for (const url of [webhookUrl, smsGatewayUrl]) {
      const err = validateOutboundUrl(url);
      if (err) return { error: err };
    }
    let token = str('telegramBotToken', 200);
    if (token === undefined || token.startsWith('••••')) token = prev.telegramBotToken; // masked value echoed back
    if (token && !/^[0-9]+:[A-Za-z0-9_-]+$/.test(token)) return { error: 'رمز بوت تيليجرام غير صالح' };
    const chat = str('telegramChatId', 40) ?? prev.telegramChatId;
    if (chat && !/^-?[0-9]+$|^@[A-Za-z0-9_]{4,}$/.test(chat)) return { error: 'معرف محادثة تيليجرام غير صالح' };
    out.notifications = {
      minSeverity,
      webhookUrl,
      telegramBotToken: token,
      telegramChatId: chat,
      smsGatewayUrl,
      smsRecipients: str('smsRecipients', 500) ?? prev.smsRecipients,
    };
  } else if (previous.notifications) {
    out.notifications = previous.notifications;
  }
  return { value: out };
}

export function registerSafetyRoutes(app: Express, deps: SafetyRouteDeps): void {
  const { pool } = deps;
  const svc = () => deps.service()!;
  app.use('/api/safety', (_req, res, next) => {
    if (!deps.service()) { res.status(503).json({ error: 'وحدة السلامة غير جاهزة بعد' }); return; }
    next();
  });

  const who = (req: Request, res: Response): Identity | null => {
    const id = deps.identity(req);
    if (!id) res.status(401).json({ error: 'يجب تسجيل الدخول' });
    return id;
  };
  const isManager = (id: Identity) => id.role === 'admin' || id.role === 'company_admin';
  /** The company a manager edits: company admins are pinned to their own; admins choose (null = global). */
  const editScope = (id: Identity, requested: unknown): { companyId: string | null } | { error: string } => {
    if (id.role === 'company_admin') return id.companyId ? { companyId: id.companyId } : { error: 'forbidden' };
    if (id.role !== 'admin') return { error: 'forbidden' };
    if (requested === undefined || requested === null || requested === '' || requested === GLOBAL_SCOPE) return { companyId: null };
    if (typeof requested !== 'string' || !deps.companyExists(requested)) return { error: 'الشركة غير موجودة' };
    return { companyId: requested };
  };
  const scopedImeis = (req: Request, id: Identity): string[] => {
    let imeis = deps.visibleImeis(req);
    const company = typeof req.query.companyId === 'string' && req.query.companyId ? req.query.companyId : null;
    if (id.role === 'admin' && company) imeis = imeis.filter(i => deps.companyOf(i) === company);
    if (typeof req.query.imei === 'string' && req.query.imei) imeis = imeis.filter(i => i === req.query.imei);
    return imeis;
  };
  const canSeeCompanyRow = (id: Identity, companyId: string | null) => id.role === 'admin' || companyId === null || (!!id.companyId && companyId === id.companyId);

  const driverNames = async (keys: string[]): Promise<Map<string, string>> => {
    const map = new Map<string, string>();
    const hex = keys.filter(k => /^[0-9A-F]{16}$/.test(k));
    if (hex.length) {
      const { rows } = await pool.query('SELECT driver_key, name FROM fleet_drivers WHERE driver_key = ANY($1::text[])', [hex]);
      for (const r of rows) map.set(r.driver_key, r.name);
    }
    for (const k of keys) {
      if (map.has(k)) continue;
      if (k.startsWith('user:')) map.set(k, deps.userDriverLabel(k.slice(5)) || k.slice(5));
      else if (k.startsWith('imei:')) map.set(k, 'مركبة ' + deps.vehicleLabel(k.slice(5)));
      else if (/^[0-9A-F]{16}$/.test(k)) map.set(k, 'بطاقة غير مسجلة ' + k.slice(-6));
    }
    return map;
  };

  // ---------------- events ----------------
  const queryEvents = async (req: Request, id: Identity, limit: number) => {
    const range = parseRange(req);
    if (!range) return null;
    const imeis = scopedImeis(req, id);
    const params: unknown[] = [imeis, range.from.toISOString(), range.to.toISOString()];
    let where = 'imei = ANY($1::text[]) AND occurred_at >= $2 AND occurred_at <= $3';
    if (typeof req.query.severity === 'string' && ['info', 'warning', 'critical'].includes(req.query.severity)) {
      params.push(req.query.severity);
      where += ` AND severity = $${params.length}`;
    }
    if (typeof req.query.type === 'string' && req.query.type in SAFETY_EVENT_LABELS_AR) {
      params.push(req.query.type);
      where += ` AND type = $${params.length}`;
    }
    if (req.query.unacknowledged === '1') where += ' AND acknowledged_at IS NULL';
    params.push(limit);
    const { rows } = await pool.query(`SELECT * FROM fleet_safety_events WHERE ${where} ORDER BY occurred_at DESC LIMIT $${params.length}`, params);
    const names = await driverNames([...new Set(rows.map(r => r.driver_key).filter(Boolean))]);
    return rows.map(r => ({
      id: Number(r.id),
      imei: r.imei,
      vehicle: deps.vehicleLabel(r.imei),
      type: r.type,
      typeLabel: SAFETY_EVENT_LABELS_AR[r.type as keyof typeof SAFETY_EVENT_LABELS_AR] || r.type,
      severity: r.severity,
      occurredAt: new Date(r.occurred_at).toISOString(),
      latitude: r.latitude,
      longitude: r.longitude,
      speedKmh: r.speed_kmh === null ? null : Math.round(r.speed_kmh),
      driverKey: r.driver_key,
      driver: r.driver_key ? names.get(r.driver_key) || r.driver_key : null,
      details: r.details,
      acknowledgedBy: r.acknowledged_by,
      acknowledgedAt: r.acknowledged_at ? new Date(r.acknowledged_at).toISOString() : null,
      ackNote: r.ack_note,
    }));
  };

  app.get('/api/safety/events', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    try {
      const limit = Math.max(1, Math.min(2000, Number(req.query.limit) || 300));
      const events = await queryEvents(req, id, limit);
      if (!events) { res.status(400).json({ error: 'الفترة غير صالحة' }); return; }
      res.setHeader('Cache-Control', 'no-store');
      res.json({ events });
    } catch (e) { console.error('[Safety] events', e); res.sendStatus(500); }
  });

  app.post('/api/safety/events/:id/ack', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    if (!isManager(id)) { res.sendStatus(403); return; }
    if (!/^\d{1,18}$/.test(req.params.id)) { res.sendStatus(400); return; }
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : null;
    try {
      const { rows } = await pool.query('SELECT imei FROM fleet_safety_events WHERE id=$1', [req.params.id]);
      if (!rows[0] || !deps.visibleImeis(req).includes(rows[0].imei)) { res.sendStatus(404); return; }
      await pool.query('UPDATE fleet_safety_events SET acknowledged_by=$1, acknowledged_at=now(), ack_note=$2 WHERE id=$3 AND acknowledged_at IS NULL', [id.user, note, req.params.id]);
      res.json({ success: true });
    } catch (e) { console.error('[Safety] ack', e); res.sendStatus(500); }
  });

  // ---------------- summary & scorecard ----------------
  const scorecard = async (req: Request, id: Identity) => {
    const range = parseRange(req);
    if (!range) return null;
    const imeis = scopedImeis(req, id);
    const fromDay = range.from.toISOString().slice(0, 10), toDay = range.to.toISOString().slice(0, 10);
    const [stats, events] = await Promise.all([
      pool.query(
        `SELECT COALESCE(NULLIF(driver_key,''), 'imei:'||imei) AS k, array_agg(DISTINCT imei) AS imeis, SUM(distance_km) AS km, SUM(driving_seconds) AS drive, SUM(idle_seconds) AS idle
         FROM fleet_daily_stats WHERE imei = ANY($1::text[]) AND day >= $2::date AND day <= $3::date GROUP BY 1`,
        [imeis, fromDay, toDay],
      ),
      pool.query(
        `SELECT COALESCE(driver_key, 'imei:'||imei) AS k, type, COUNT(*)::int AS n FROM fleet_safety_events
         WHERE imei = ANY($1::text[]) AND occurred_at >= $2 AND occurred_at <= $3 GROUP BY 1,2`,
        [imeis, range.from.toISOString(), range.to.toISOString()],
      ),
    ]);
    const rows = new Map<string, { key: string; imeis: Set<string>; distanceKm: number; drivingHours: number; idleHours: number; counts: Record<string, number> }>();
    const get = (k: string) => {
      if (!rows.has(k)) rows.set(k, { key: k, imeis: new Set(), distanceKm: 0, drivingHours: 0, idleHours: 0, counts: {} });
      return rows.get(k)!;
    };
    for (const r of stats.rows) {
      const row = get(r.k);
      for (const i of r.imeis || []) row.imeis.add(i);
      row.distanceKm += Number(r.km) || 0;
      row.drivingHours += (Number(r.drive) || 0) / 3600;
      row.idleHours += (Number(r.idle) || 0) / 3600;
    }
    for (const r of events.rows) get(r.k).counts[r.type] = (get(r.k).counts[r.type] || 0) + Number(r.n);
    const names = await driverNames([...rows.keys()]);
    return [...rows.values()]
      .map(r => {
        const s = computeScore(r.distanceKm, r.counts, SCORE_WEIGHTS);
        return {
          driverKey: r.key,
          driver: names.get(r.key) || r.key,
          vehicles: [...r.imeis].map(deps.vehicleLabel),
          distanceKm: Math.round(r.distanceKm * 10) / 10,
          drivingHours: Math.round(r.drivingHours * 10) / 10,
          idleHours: Math.round(r.idleHours * 10) / 10,
          events: r.counts,
          violations: Object.entries(r.counts).reduce((sum, [t, n]) => sum + (SCORE_WEIGHTS[t as keyof typeof SCORE_WEIGHTS] ? n : 0), 0),
          ...s,
        };
      })
      .sort((a, b) => a.score - b.score);
  };

  app.get('/api/safety/scorecard', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    try {
      const rows = await scorecard(req, id);
      if (!rows) { res.status(400).json({ error: 'الفترة غير صالحة' }); return; }
      res.setHeader('Cache-Control', 'no-store');
      res.json({ drivers: rows });
    } catch (e) { console.error('[Safety] scorecard', e); res.sendStatus(500); }
  });

  app.get('/api/safety/summary', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    try {
      const range = parseRange(req);
      if (!range) { res.status(400).json({ error: 'الفترة غير صالحة' }); return; }
      const imeis = scopedImeis(req, id);
      const [byType, unack, drivers] = await Promise.all([
        pool.query('SELECT type, severity, COUNT(*)::int AS n FROM fleet_safety_events WHERE imei = ANY($1::text[]) AND occurred_at >= $2 AND occurred_at <= $3 GROUP BY 1,2', [imeis, range.from.toISOString(), range.to.toISOString()]),
        pool.query("SELECT COUNT(*)::int AS n FROM fleet_safety_events WHERE imei = ANY($1::text[]) AND severity='critical' AND acknowledged_at IS NULL AND occurred_at >= now() - interval '30 days'", [imeis]),
        scorecard(req, id),
      ]);
      const counts: Record<string, number> = {};
      const severity: Record<string, number> = { info: 0, warning: 0, critical: 0 };
      for (const r of byType.rows) {
        counts[r.type] = (counts[r.type] || 0) + r.n;
        severity[r.severity] = (severity[r.severity] || 0) + r.n;
      }
      const totals = (drivers || []).reduce((t, d) => ({ km: t.km + d.distanceKm, drive: t.drive + d.drivingHours, idle: t.idle + d.idleHours }), { km: 0, drive: 0, idle: 0 });
      const fleet = computeScore(totals.km, counts, SCORE_WEIGHTS);
      const violations = Object.entries(counts).reduce((sum, [t, n]) => sum + (SCORE_WEIGHTS[t as keyof typeof SCORE_WEIGHTS] ? n : 0), 0);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        from: range.from.toISOString(),
        to: range.to.toISOString(),
        vehicles: imeis.length,
        distanceKm: Math.round(totals.km),
        drivingHours: Math.round(totals.drive * 10) / 10,
        idleHours: Math.round(totals.idle * 10) / 10,
        idleShare: totals.drive + totals.idle > 0 ? Math.round((totals.idle / (totals.drive + totals.idle)) * 100) : null,
        violations,
        violationsPer100Km: totals.km >= 1 ? Math.round((violations * 1000) / totals.km) / 10 : null,
        fleetScore: fleet.score,
        fleetGrade: fleet.grade,
        severity,
        counts,
        labels: SAFETY_EVENT_LABELS_AR,
        unacknowledgedCritical: unack.rows[0].n,
        worstDrivers: (drivers || []).slice(0, 5),
      });
    } catch (e) { console.error('[Safety] summary', e); res.sendStatus(500); }
  });

  // ---------------- reports (CSV opens directly in Excel) ----------------
  app.get('/api/safety/reports/:kind', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      if (req.params.kind === 'events.csv') {
        const events = await queryEvents(req, id, 20000);
        if (!events) { res.sendStatus(400); return; }
        sendCsv(res, `zainfleet-safety-events-${stamp}.csv`,
          ['التاريخ والوقت', 'المركبة', 'IMEI', 'السائق', 'نوع الحدث', 'الخطورة', 'السرعة كم/س', 'خط العرض', 'خط الطول', 'التفاصيل', 'تمت المعالجة بواسطة', 'ملاحظة المعالجة'],
          events.map(e => [new Date(e.occurredAt).toLocaleString('en-GB', { timeZone: 'Africa/Tripoli' }), e.vehicle, e.imei, e.driver, e.typeLabel, e.severity, e.speedKmh, e.latitude, e.longitude, e.details, e.acknowledgedBy, e.ackNote]));
        return;
      }
      if (req.params.kind === 'scorecard.csv') {
        const rows = await scorecard(req, id);
        if (!rows) { res.sendStatus(400); return; }
        const types = Object.keys(SCORE_WEIGHTS) as (keyof typeof SAFETY_EVENT_LABELS_AR)[];
        sendCsv(res, `zainfleet-driver-scorecard-${stamp}.csv`,
          ['السائق', 'المركبات', 'التقييم', 'الدرجة', 'المسافة كم', 'ساعات القيادة', 'ساعات الخمول', 'عدد المخالفات', ...types.map(t => SAFETY_EVENT_LABELS_AR[t])],
          rows.map(r => [r.driver, r.vehicles.join(' / '), r.score, r.grade, r.distanceKm, r.drivingHours, r.idleHours, r.violations, ...types.map(t => r.events[t] || 0)]));
        return;
      }
      if (req.params.kind === 'daily.csv') {
        const range = parseRange(req);
        if (!range) { res.sendStatus(400); return; }
        const { rows } = await pool.query(
          'SELECT imei, day, SUM(distance_km) km, SUM(driving_seconds) drive, SUM(idle_seconds) idle FROM fleet_daily_stats WHERE imei = ANY($1::text[]) AND day >= $2::date AND day <= $3::date GROUP BY imei, day ORDER BY day, imei',
          [scopedImeis(req, id), range.from.toISOString().slice(0, 10), range.to.toISOString().slice(0, 10)],
        );
        sendCsv(res, `zainfleet-daily-usage-${stamp}.csv`, ['اليوم', 'المركبة', 'IMEI', 'المسافة كم', 'ساعات القيادة', 'ساعات الخمول'],
          rows.map(r => [new Date(r.day).toISOString().slice(0, 10), deps.vehicleLabel(r.imei), r.imei, Math.round(r.km * 10) / 10, Math.round((r.drive / 3600) * 10) / 10, Math.round((r.idle / 3600) * 10) / 10]));
        return;
      }
      res.sendStatus(404);
    } catch (e) { console.error('[Safety] report', e); res.sendStatus(500); }
  });

  // ---------------- settings ----------------
  app.get('/api/safety/settings', (req, res) => {
    const id = who(req, res);
    if (!id) return;
    if (!isManager(id)) { res.sendStatus(403); return; }
    const scope = editScope(id, req.query.companyId);
    if ('error' in scope) { res.status(400).json(scope); return; }
    const key = scope.companyId ?? GLOBAL_SCOPE;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      scope: key,
      stored: maskSettings(svc().rawSettings(key)),
      effective: maskSettings(svc().effectiveSettings(scope.companyId)),
      defaults: DEFAULT_SAFETY_SETTINGS,
    });
  });

  app.put('/api/safety/settings', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    if (!isManager(id)) { res.sendStatus(403); return; }
    const scope = editScope(id, req.body?.companyId);
    if ('error' in scope) { res.status(400).json(scope); return; }
    const key = scope.companyId ?? GLOBAL_SCOPE;
    const checked = validateSettings(req.body?.settings, svc().rawSettings(key));
    if (checked.error) { res.status(400).json({ error: checked.error }); return; }
    try {
      await svc().saveSettings(key, checked.value!);
      res.json({ success: true, effective: maskSettings(svc().effectiveSettings(scope.companyId)) });
    } catch (e) { console.error('[Safety] settings', e); res.sendStatus(500); }
  });

  app.post('/api/safety/notifications/test', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    if (!isManager(id)) { res.sendStatus(403); return; }
    const scope = editScope(id, req.body?.companyId);
    if ('error' in scope) { res.status(400).json(scope); return; }
    const settings = svc().effectiveSettings(scope.companyId);
    const results = await sendAlert(settings.notifications, {
      severity: 'critical', title: 'رسالة اختبار من ZainFleet', vehicle: 'اختبار', imei: '000000000000000',
      occurredAt: new Date().toISOString(), latitude: null, longitude: null, speedKmh: null, details: { test: true },
    });
    res.json({ results, configured: Object.keys(results).length > 0 });
  });

  // ---------------- geofences ----------------
  app.get('/api/safety/geofences', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    const { rows } = await pool.query('SELECT * FROM fleet_geofences ORDER BY name').catch(() => ({ rows: [] as Record<string, unknown>[] }));
    const fences = rows.map(rowToGeofence).filter(g => canSeeCompanyRow(id, g.companyId));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ geofences: fences, canEdit: isManager(id) });
  });

  const parseGeofence = (b: Record<string, unknown>) => {
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (name.length < 2 || name.length > 120) return { error: 'اسم المنطقة مطلوب (2-120 حرفاً)' };
    if (!['restricted', 'site', 'speed_zone'].includes(String(b.kind))) return { error: 'نوع المنطقة غير صالح' };
    const speed = b.speedLimitKmh === null || b.speedLimitKmh === '' || b.speedLimitKmh === undefined ? null : Number(b.speedLimitKmh);
    if (speed !== null && (!Number.isInteger(speed) || speed < 5 || speed > 200)) return { error: 'حد السرعة يجب أن يكون بين 5 و 200' };
    if (b.kind === 'speed_zone' && speed === null) return { error: 'منطقة السرعة تحتاج حد سرعة' };
    if (b.shape === 'circle') {
      const lat = Number(b.centerLat), lon = Number(b.centerLon), r = Number(b.radiusM);
      if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || !(r >= 20 && r <= 200000)) return { error: 'المركز أو نصف القطر غير صالح (20م - 200كم)' };
      return { value: { name, kind: b.kind as string, shape: 'circle', centerLat: lat, centerLon: lon, radiusM: r, polygon: null, speedLimitKmh: speed, enabled: b.enabled !== false } };
    }
    if (b.shape === 'polygon') {
      if (!isValidPolygon(b.polygon)) return { error: 'المضلع يحتاج 3 نقاط على الأقل' };
      return { value: { name, kind: b.kind as string, shape: 'polygon', centerLat: null, centerLon: null, radiusM: null, polygon: b.polygon, speedLimitKmh: speed, enabled: b.enabled !== false } };
    }
    return { error: 'شكل المنطقة غير صالح' };
  };

  app.post('/api/safety/geofences', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    if (!isManager(id)) { res.sendStatus(403); return; }
    const scope = editScope(id, req.body?.companyId);
    if ('error' in scope) { res.status(400).json(scope); return; }
    const g = parseGeofence(req.body || {});
    if ('error' in g) { res.status(400).json(g); return; }
    const v = g.value;
    try {
      const { rows } = await pool.query(
        'INSERT INTO fleet_geofences(company_id,name,kind,shape,center_lat,center_lon,radius_m,polygon,speed_limit_kmh,enabled) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10) RETURNING *',
        [scope.companyId, v.name, v.kind, v.shape, v.centerLat, v.centerLon, v.radiusM, v.polygon ? JSON.stringify(v.polygon) : null, v.speedLimitKmh, v.enabled],
      );
      await svc().reloadGeofences();
      res.status(201).json(rowToGeofence(rows[0]));
    } catch (e) { console.error('[Safety] geofence', e); res.sendStatus(500); }
  });

  const ownedRow = async (table: 'fleet_geofences' | 'fleet_drivers', rowId: string, id: Identity) => {
    if (!/^\d{1,18}$/.test(rowId)) return null;
    const { rows } = await pool.query(`SELECT * FROM ${table} WHERE id=$1`, [rowId]);
    const row = rows[0];
    if (!row) return null;
    if (id.role === 'company_admin' && (!id.companyId || row.company_id !== id.companyId)) return null;
    return row;
  };

  app.put('/api/safety/geofences/:id', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    if (!isManager(id)) { res.sendStatus(403); return; }
    const row = await ownedRow('fleet_geofences', req.params.id, id);
    if (!row) { res.sendStatus(404); return; }
    const g = parseGeofence(req.body || {});
    if ('error' in g) { res.status(400).json(g); return; }
    const v = g.value;
    try {
      await pool.query(
        'UPDATE fleet_geofences SET name=$1,kind=$2,shape=$3,center_lat=$4,center_lon=$5,radius_m=$6,polygon=$7::jsonb,speed_limit_kmh=$8,enabled=$9 WHERE id=$10',
        [v.name, v.kind, v.shape, v.centerLat, v.centerLon, v.radiusM, v.polygon ? JSON.stringify(v.polygon) : null, v.speedLimitKmh, v.enabled, row.id],
      );
      await svc().reloadGeofences();
      res.json({ success: true });
    } catch (e) { console.error('[Safety] geofence', e); res.sendStatus(500); }
  });

  app.delete('/api/safety/geofences/:id', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    if (!isManager(id)) { res.sendStatus(403); return; }
    const row = await ownedRow('fleet_geofences', req.params.id, id);
    if (!row) { res.sendStatus(404); return; }
    await pool.query('DELETE FROM fleet_geofences WHERE id=$1', [row.id]);
    await svc().reloadGeofences();
    res.json({ success: true });
  });

  // ---------------- drivers ----------------
  app.get('/api/safety/drivers', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    if (!isManager(id)) { res.sendStatus(403); return; }
    const { rows } = await pool.query('SELECT * FROM fleet_drivers ORDER BY name');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      drivers: rows.filter(r => canSeeCompanyRow(id, r.company_id) && (id.role === 'admin' || r.company_id === id.companyId)).map(r => ({
        id: Number(r.id), companyId: r.company_id, name: r.name, driverKey: r.driver_key, phone: r.phone, licenseNo: r.license_no,
        licenseExpiry: r.license_expiry ? new Date(r.license_expiry).toISOString().slice(0, 10) : null, enabled: r.enabled,
      })),
    });
  });

  const parseDriver = (b: Record<string, unknown>) => {
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (name.length < 2 || name.length > 120) return { error: 'اسم السائق مطلوب' };
    let key = typeof b.driverKey === 'string' ? b.driverKey.trim().toUpperCase().replace(/[^0-9A-F]/g, '') : '';
    if (key && key.length > 16) return { error: 'رقم البطاقة يجب أن يكون 16 خانة سداسية كحد أقصى' };
    if (key) key = key.padStart(16, '0');
    const expiry = typeof b.licenseExpiry === 'string' && b.licenseExpiry ? b.licenseExpiry : null;
    if (expiry && !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return { error: 'تاريخ انتهاء الرخصة غير صالح' };
    const str = (k: string, max: number) => (typeof b[k] === 'string' ? (b[k] as string).trim().slice(0, max) : null);
    return { value: { name, driverKey: key || null, phone: str('phone', 40), licenseNo: str('licenseNo', 60), licenseExpiry: expiry, enabled: b.enabled !== false } };
  };

  app.post('/api/safety/drivers', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    if (!isManager(id)) { res.sendStatus(403); return; }
    const scope = editScope(id, req.body?.companyId);
    if ('error' in scope) { res.status(400).json(scope); return; }
    const d = parseDriver(req.body || {});
    if ('error' in d) { res.status(400).json(d); return; }
    const v = d.value;
    try {
      await pool.query('INSERT INTO fleet_drivers(company_id,name,driver_key,phone,license_no,license_expiry,enabled) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [scope.companyId, v.name, v.driverKey, v.phone, v.licenseNo, v.licenseExpiry, v.enabled]);
      await svc().reloadDrivers();
      res.status(201).json({ success: true });
    } catch (e) {
      if ((e as { code?: string }).code === '23505') { res.status(409).json({ error: 'رقم البطاقة مسجل لسائق آخر' }); return; }
      console.error('[Safety] driver', e); res.sendStatus(500);
    }
  });

  app.put('/api/safety/drivers/:id', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    if (!isManager(id)) { res.sendStatus(403); return; }
    const row = await ownedRow('fleet_drivers', req.params.id, id);
    if (!row) { res.sendStatus(404); return; }
    const d = parseDriver(req.body || {});
    if ('error' in d) { res.status(400).json(d); return; }
    const v = d.value;
    try {
      await pool.query('UPDATE fleet_drivers SET name=$1,driver_key=$2,phone=$3,license_no=$4,license_expiry=$5,enabled=$6,license_alerted_on=NULL WHERE id=$7',
        [v.name, v.driverKey, v.phone, v.licenseNo, v.licenseExpiry, v.enabled, row.id]);
      await svc().reloadDrivers();
      res.json({ success: true });
    } catch (e) {
      if ((e as { code?: string }).code === '23505') { res.status(409).json({ error: 'رقم البطاقة مسجل لسائق آخر' }); return; }
      console.error('[Safety] driver', e); res.sendStatus(500);
    }
  });

  app.delete('/api/safety/drivers/:id', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    if (!isManager(id)) { res.sendStatus(403); return; }
    const row = await ownedRow('fleet_drivers', req.params.id, id);
    if (!row) { res.sendStatus(404); return; }
    await pool.query('DELETE FROM fleet_drivers WHERE id=$1', [row.id]);
    await svc().reloadDrivers();
    res.json({ success: true });
  });

  // ---------------- journey management ----------------
  app.get('/api/safety/journeys', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    try {
      const imeis = scopedImeis(req, id);
      const { rows } = await pool.query(
        `SELECT j.*, d.name AS driver_name, g.name AS destination_name FROM fleet_journeys j
         LEFT JOIN fleet_drivers d ON d.id=j.driver_id LEFT JOIN fleet_geofences g ON g.id=j.destination_geofence_id
         WHERE j.imei = ANY($1::text[]) AND (j.status IN ('planned','active','overdue') OR j.planned_start >= now() - interval '30 days')
         ORDER BY CASE j.status WHEN 'overdue' THEN 0 WHEN 'active' THEN 1 WHEN 'planned' THEN 2 ELSE 3 END, j.planned_start DESC LIMIT 300`,
        [imeis],
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        canEdit: isManager(id),
        journeys: rows.map(r => ({
          id: Number(r.id), imei: r.imei, vehicle: deps.vehicleLabel(r.imei), title: r.title, originName: r.origin_name,
          driverId: r.driver_id === null ? null : Number(r.driver_id), driverName: r.driver_name,
          destinationGeofenceId: r.destination_geofence_id === null ? null : Number(r.destination_geofence_id), destinationName: r.destination_name,
          plannedStart: new Date(r.planned_start).toISOString(), plannedEnd: new Date(r.planned_end).toISOString(), graceMinutes: r.grace_minutes,
          status: r.status, startedAt: r.started_at ? new Date(r.started_at).toISOString() : null, completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
          notes: r.notes, createdBy: r.created_by,
        })),
      });
    } catch (e) { console.error('[Safety] journeys', e); res.sendStatus(500); }
  });

  app.post('/api/safety/journeys', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    if (!isManager(id)) { res.sendStatus(403); return; }
    const b = req.body || {};
    const imei = String(b.imei || '');
    if (!deps.visibleImeis(req).includes(imei)) { res.status(400).json({ error: 'اختر مركبة تابعة لك' }); return; }
    const title = typeof b.title === 'string' ? b.title.trim() : '';
    const start = new Date(String(b.plannedStart)), end = new Date(String(b.plannedEnd));
    const grace = b.graceMinutes === undefined ? 30 : Number(b.graceMinutes);
    if (title.length < 2 || title.length > 200) { res.status(400).json({ error: 'عنوان الرحلة مطلوب' }); return; }
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) { res.status(400).json({ error: 'وقت الوصول يجب أن يكون بعد وقت الانطلاق' }); return; }
    if (!Number.isInteger(grace) || grace < 0 || grace > 1440) { res.status(400).json({ error: 'مهلة السماح غير صالحة' }); return; }
    const companyId = deps.companyOf(imei);
    try {
      if (b.destinationGeofenceId) {
        const g = await ownedRow('fleet_geofences', String(b.destinationGeofenceId), id);
        if (!g || (g.company_id !== null && g.company_id !== companyId)) { res.status(400).json({ error: 'منطقة الوصول غير متاحة' }); return; }
      }
      if (b.driverId) {
        const d = await ownedRow('fleet_drivers', String(b.driverId), id);
        if (!d || (d.company_id !== null && d.company_id !== companyId)) { res.status(400).json({ error: 'السائق غير متاح' }); return; }
      }
      const { rows } = await pool.query(
        'INSERT INTO fleet_journeys(company_id,imei,driver_id,title,origin_name,destination_geofence_id,planned_start,planned_end,grace_minutes,notes,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id',
        [companyId, imei, b.driverId || null, title, typeof b.originName === 'string' ? b.originName.slice(0, 200) : null, b.destinationGeofenceId || null,
          start.toISOString(), end.toISOString(), grace, typeof b.notes === 'string' ? b.notes.slice(0, 1000) : null, id.user],
      );
      await svc().reloadJourneys();
      res.status(201).json({ id: Number(rows[0].id) });
    } catch (e) { console.error('[Safety] journey', e); res.sendStatus(500); }
  });

  app.patch('/api/safety/journeys/:id', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    if (!isManager(id)) { res.sendStatus(403); return; }
    if (!/^\d{1,18}$/.test(req.params.id)) { res.sendStatus(400); return; }
    const status = String(req.body?.status || '');
    if (!['active', 'completed', 'cancelled'].includes(status)) { res.sendStatus(400); return; }
    const { rows } = await pool.query('SELECT imei FROM fleet_journeys WHERE id=$1', [req.params.id]);
    if (!rows[0] || !deps.visibleImeis(req).includes(rows[0].imei)) { res.sendStatus(404); return; }
    await pool.query(
      `UPDATE fleet_journeys SET status=$1, started_at=CASE WHEN $1='active' THEN COALESCE(started_at, now()) ELSE started_at END,
       completed_at=CASE WHEN $1='completed' THEN now() ELSE completed_at END WHERE id=$2 AND status NOT IN ('completed','cancelled')`,
      [status, req.params.id],
    );
    await svc().reloadJourneys();
    res.json({ success: true });
  });

  // ---------------- audit log ----------------
  app.get('/api/safety/audit', async (req, res) => {
    const id = who(req, res);
    if (!id) return;
    if (!isManager(id)) { res.sendStatus(403); return; }
    const limit = Math.max(1, Math.min(1000, Number(req.query.limit) || 200));
    const { rows } = id.role === 'admin'
      ? await pool.query('SELECT * FROM fleet_audit_log ORDER BY at DESC LIMIT $1', [limit])
      : await pool.query('SELECT * FROM fleet_audit_log WHERE company_id=$1 ORDER BY at DESC LIMIT $2', [id.companyId, limit]);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ entries: rows.map(r => ({ id: Number(r.id), at: new Date(r.at).toISOString(), actor: r.actor, role: r.role, action: r.action, target: r.target, status: r.status, ip: r.ip })) });
  });
}
