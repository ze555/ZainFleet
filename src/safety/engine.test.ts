// Unit tests for the HSE rules engine. Run: npx tsx src/safety/engine.test.ts
import assert from 'node:assert/strict';
import type { AvlRecord } from '../types/fleet.ts';
import { computeScore, evaluateRecords, ibuttonKey, inNightWindow, IO, type EvaluateInput } from './engine.ts';
import { haversineMeters, pointInPolygon } from './geo.ts';
import { DEFAULT_SAFETY_SETTINGS, mergeSettings, SCORE_WEIGHTS, type Geofence } from './types.ts';

const T0 = Date.UTC(2026, 10, 28, 8, 0, 0); // 10:00 Libya time
let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log('✓ ' + name);
}

function rec(i: number, opts: { dtSec?: number; speed?: number; lat?: number; lon?: number; io?: Record<number, string | number>; event?: number } = {}): AvlRecord {
  const ts = T0 + i * (opts.dtSec ?? 10) * 1000;
  return {
    timestamp: new Date(ts).toISOString(),
    timestampMs: ts,
    priority: 0,
    latitude: opts.lat ?? 30.0,
    longitude: opts.lon ?? 20.0,
    altitude: 0,
    angle: 0,
    satellites: 10,
    speed: opts.speed ?? 0,
    eventIoId: opts.event ?? 0,
    ioElements: Object.entries({ [IO.IGNITION]: 1, ...(opts.io || {}) }).map(([id, value]) => ({ id: Number(id), value: String(value), byteLength: 1 })),
  };
}

function run(records: AvlRecord[], over: Partial<EvaluateInput> = {}) {
  return evaluateRecords({
    records,
    state: null,
    settings: DEFAULT_SAFETY_SETTINGS,
    geofences: [],
    defaultDriverKey: null,
    knownDriverKeys: new Set(),
    hasActiveJourney: false,
    ...over,
  });
}

test('geo helpers', () => {
  const d = haversineMeters([32.8872, 13.1913], [32.8872, 13.2013]);
  assert.ok(d > 900 && d < 960, 'about 935 m per 0.01° lon at Tripoli, got ' + d);
  const square: [number, number][] = [[0, 0], [0, 1], [1, 1], [1, 0]];
  assert.equal(pointInPolygon([0.5, 0.5], square), true);
  assert.equal(pointInPolygon([1.5, 0.5], square), false);
});

test('overspeed fires once after minimum duration', () => {
  const records = Array.from({ length: 6 }, (_, i) => rec(i, { dtSec: 5, speed: 120 }));
  const r = run(records);
  const ev = r.events.filter(e => e.type === 'overspeed');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].details.limitKmh, 100);
});

test('short spike below minimum duration is ignored', () => {
  const r = run([rec(0, { speed: 120, dtSec: 3 }), rec(1, { speed: 120, dtSec: 3 }), rec(2, { speed: 60, dtSec: 3 })]);
  assert.equal(r.events.filter(e => e.type === 'overspeed').length, 0);
});

test('speed zone applies stricter limit and restricted zone alerts on entry', () => {
  const zone: Geofence = { id: 7, companyId: null, name: 'حقل الشرارة', kind: 'restricted', shape: 'circle', centerLat: 30, centerLon: 20, radiusM: 2000, polygon: null, speedLimitKmh: 40, enabled: true };
  const records = [rec(0, { speed: 60, lat: 30.5 }), ...Array.from({ length: 4 }, (_, i) => rec(i + 1, { speed: 60, dtSec: 10 }))];
  const r = run(records, { geofences: [zone] });
  assert.equal(r.events.filter(e => e.type === 'restricted_zone').length, 1);
  assert.equal(r.events.filter(e => e.type === 'zone_overspeed').length, 1);
  assert.deepEqual(r.enteredGeofences, [7]);
});

test('device green-driving event maps to harsh braking', () => {
  const r = run([rec(0, { speed: 50, event: IO.GREEN_DRIVING_TYPE, io: { [IO.GREEN_DRIVING_TYPE]: 2, [IO.GREEN_DRIVING_VALUE]: 45 } })]);
  const ev = r.events.find(e => e.type === 'harsh_braking');
  assert.ok(ev);
  assert.equal(ev!.details.g, 0.45);
});

test('fatigue alert after continuous driving without break', () => {
  const records = Array.from({ length: 50 }, (_, i) => rec(i, { dtSec: 300, speed: 80, lat: 30 + i * 0.05 }));
  const r = run(records);
  assert.equal(r.events.filter(e => e.type === 'fatigue_continuous').length, 1);
});

test('a 30-minute break resets the continuous driving timer', () => {
  const drive1 = Array.from({ length: 40 }, (_, i) => rec(i, { dtSec: 300, speed: 80 }));
  const rest = Array.from({ length: 8 }, (_, i) => rec(40 + i, { dtSec: 300, speed: 0, io: { [IO.IGNITION]: 0 } }));
  const drive2 = Array.from({ length: 10 }, (_, i) => rec(48 + i, { dtSec: 300, speed: 80 }));
  const r = run([...drive1, ...rest, ...drive2]);
  assert.equal(r.events.filter(e => e.type === 'fatigue_continuous').length, 0);
});

test('SOS alarm is a rising-edge critical event', () => {
  const r = run([rec(0, { io: { [IO.ALARM]: 0 } }), rec(1, { io: { [IO.ALARM]: 1 } }), rec(2, { io: { [IO.ALARM]: 1 } })]);
  const sos = r.events.filter(e => e.type === 'sos');
  assert.equal(sos.length, 1);
  assert.equal(sos[0].severity, 'critical');
});

test('fuel drop while parked is flagged, refuel is informational', () => {
  const r = run([rec(0, { io: { [IO.FUEL_PERCENT_CAN]: 80 } }), rec(1, { io: { [IO.FUEL_PERCENT_CAN]: 65 } })]);
  assert.equal(r.events.filter(e => e.type === 'fuel_drop').length, 1);
  const r2 = run([rec(0, { io: { [IO.FUEL_PERCENT_CAN]: 20 } }), rec(1, { io: { [IO.FUEL_PERCENT_CAN]: 90 } })]);
  assert.equal(r2.events.filter(e => e.type === 'refuel').length, 1);
});

test('idle alert after configured minutes', () => {
  const records = Array.from({ length: 20 }, (_, i) => rec(i, { dtSec: 60, speed: 0 }));
  const r = run(records);
  assert.equal(r.events.filter(e => e.type === 'idle').length, 1);
});

test('iButton driver id is decoded and unknown drivers flagged', () => {
  assert.equal(ibuttonKey('0'), null);
  assert.equal(ibuttonKey('255'), '00000000000000FF');
  const r = run([rec(0, { speed: 30, io: { [IO.IBUTTON]: '255' } })], { knownDriverKeys: new Set(['AAAA']) });
  assert.equal(r.events[0].driverKey, '00000000000000FF');
  assert.equal(r.events.filter(e => e.type === 'unknown_driver').length, 1);
});

test('night window wraps midnight', () => {
  assert.equal(inNightWindow(23, 22, 5), true);
  assert.equal(inNightWindow(3, 22, 5), true);
  assert.equal(inNightWindow(12, 22, 5), false);
  assert.equal(inNightWindow(12, null, null), false);
});

test('distance and driving time accumulate; duplicates are skipped', () => {
  const records = Array.from({ length: 11 }, (_, i) => rec(i, { dtSec: 60, speed: 60, lon: 20 + i * 0.01 }));
  const r = run([...records, records[3]]);
  const stat = r.stats[0];
  assert.ok(stat.distanceKm > 9 && stat.distanceKm < 10, 'distance ' + stat.distanceKm);
  assert.equal(stat.drivingSeconds, 600);
  const again = run(records, { state: r.state });
  assert.equal(again.stats.length, 0);
});

test('settings merge ignores bad types', () => {
  const s = mergeSettings({ speedLimitKmh: 80 }, { speedLimitKmh: 'x' as unknown as number, nightStartHour: 22, notifications: { telegramChatId: '1' } as never });
  assert.equal(s.speedLimitKmh, 80);
  assert.equal(s.nightStartHour, 22);
  assert.equal(s.notifications.telegramChatId, '1');
  assert.equal(s.notifications.minSeverity, 'critical');
});

test('scorecard penalties per 100 km', () => {
  assert.equal(computeScore(200, {}, SCORE_WEIGHTS).score, 100);
  const s = computeScore(100, { overspeed: 2, harsh_braking: 1 }, SCORE_WEIGHTS);
  assert.equal(s.penalty, 14);
  assert.equal(s.score, 86);
  assert.equal(s.grade, 'B');
});

console.log(`--- Safety engine: ${passed} tests passed ---`);
