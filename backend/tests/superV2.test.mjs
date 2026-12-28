import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';
const require = createRequire(import.meta.url);
const { isPaused, liveAnnouncement, unionCode, unitControlPatch } = require('../dist/lib/unitFeatures');
const { healthAlerts, readiness } = require('../dist/lib/superHealth');
const { monthStart, monthlyLitres } = require('../dist/lib/superDetail');

const now = new Date('2026-12-29T00:00:00Z');

test('a pause ends by itself only when it had an end time', () => {
  assert.equal(isPaused({ is_active: false }, now), true);
  assert.equal(isPaused({ is_active: false, paused_until: '2026-12-30T00:00:00Z' }, now), true);
  assert.equal(isPaused({ is_active: false, paused_until: '2026-12-28T00:00:00Z' }, now), false);
  assert.equal(isPaused({ is_active: true }, now), false);
  assert.equal(liveAnnouncement({ announcement: 'Hi', announcement_until: '2026-12-28T00:00:00Z' }, now), null);
  assert.equal(liveAnnouncement({ announcement: 'Hi' }, now), 'Hi');
});

test('timed and portal columns are written only once they exist; a past end time is ignored', () => {
  const body = { is_active: false, paused_until: '2026-12-28T00:00:00Z' };
  assert.equal(unitControlPatch(body, {}, now).patch.paused_until, null);
  assert.equal('paused_until' in unitControlPatch(body, {}, now, false).patch, false);
  assert.deepEqual(unitControlPatch({ portal_union_code: ' slm ' }, {}, now), { patch: { portal_union_code: 'SLM' }, action: 'portal' });
  assert.equal(unitControlPatch({ portal_union_code: 'SLM' }, {}, now, false), null);
  assert.equal(unionCode('a b'), undefined);
  assert.equal(unionCode(''), null);
});

const healthy = { paused: false, paused_reason: null, admins: 1, bmcs: 3, signed_in_ever: true, sync_status: 'ok', agents: 1, agents_offline: 0, last_milk: '2026-12-28', last_activity: '2026-12-28T10:00:00Z', today: '2026-12-29', unchecked_loads: 0, portal_on: true, portal_code: true };

test('alerts name what is wrong; a new dairy is judged by readiness, not by missing milk', () => {
  assert.deepEqual(healthAlerts(healthy), []);
  const bad = healthAlerts({ ...healthy, admins: 0, sync_status: 'failed', agents_offline: 1, last_milk: '2026-12-25', unchecked_loads: 2 });
  assert.equal(bad.length, 5);
  assert.match(bad.map((a) => a.text).join('|'), /No portal milk for 4 days/);
  const fresh = { ...healthy, admins: 0, bmcs: 0, signed_in_ever: false, sync_status: null, agents: 0, last_milk: null, last_activity: null, portal_code: false };
  assert.deepEqual(healthAlerts(fresh).map((a) => a.text), ['No active admin login']);
  assert.deepEqual([readiness(fresh).done, readiness(fresh).total], [0, 5]);
  assert.equal(readiness(healthy).done, 5);
});

test('monthly milk is split by dairy and month', () => {
  assert.equal(monthStart('2026-02-15', 3), '2025-11-01');
  const rows = [{ dairy_unit_id: 6, collection_date: '2026-12-01', litres: '10' }, { dairy_unit_id: 6, collection_date: '2026-11-30', litres: 5 }, { dairy_unit_id: 8, collection_date: '2026-12-02', litres: 7 }];
  assert.deepEqual(monthlyLitres(rows, ['6', '8'], ['2026-11', '2026-12']).map((m) => m.litres), [{ 6: 5, 8: 0 }, { 6: 10, 8: 7 }]);
});
