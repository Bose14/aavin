process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { dateRange, isIsoDate, DateRangeError, MAX_RANGE_DAYS, DEFAULT_RANGE_DAYS } = require('../dist/lib/common.js');
const { supabase } = require('../dist/supabase.js');

test('isIsoDate accepts real YYYY-MM-DD dates only', () => {
  assert.equal(isIsoDate('2026-12-21'), true);
  for (const bad of ['2026-02-30', '2026-13-01', '21-12-2026', '2026-12-21T00:00', '2026-12-21),or(id.gt.0', '', null, undefined, ['2026-12-21']]) {
    assert.equal(isIsoDate(bad), false, String(bad));
  }
});

test('dateRange passes a valid range through unchanged', () => {
  assert.deepEqual(dateRange('2026-12-01', '2026-12-21', { today: '2026-12-21' }), { from: '2026-12-01', to: '2026-12-21' });
});

test('dateRange uses the default window ending today when no dates are given', () => {
  assert.equal(DEFAULT_RANGE_DAYS, 366);
  assert.deepEqual(dateRange(undefined, undefined, { today: '2026-12-21' }), { from: '2025-12-21', to: '2026-12-21' });
  assert.deepEqual(dateRange('', '', { today: '2026-12-21' }), { from: '2025-12-21', to: '2026-12-21' });
  assert.deepEqual(dateRange(undefined, '2026-06-30', { today: '2026-12-21' }), { from: '2025-06-30', to: '2026-06-30' });
  assert.deepEqual(dateRange('2026-12-01', undefined, { today: '2026-12-21' }), { from: '2026-12-01', to: '2026-12-21' });
  assert.deepEqual(dateRange('2026-12-25', undefined, { today: '2026-12-21' }), { from: '2026-12-25', to: '2026-12-25' });
});

test('dateRange refuses malformed dates, a reversed range and a span over the maximum', () => {
  assert.equal(MAX_RANGE_DAYS, 366);
  const err = (f, t) => { try { dateRange(f, t, { today: '2026-12-21' }); } catch (e) { return e; } return null; };
  for (const [f, t] of [['2026-12-21),or(id.gt.0', '2026-12-21'], ['2026-02-30', '2026-03-01'], ['x', undefined], ['2026-12-21', '2026-12-01'], ['2024-01-01', '2026-12-21'], ['2020-01-01', undefined]]) {
    const e = err(f, t);
    assert.ok(e instanceof DateRangeError, `${f}..${t}`);
    assert.equal(e.status, 400);
  }
  assert.equal(err('2025-12-21', '2026-12-21'), null, '366 days is allowed');
});

/** Runs one route of a router with req.profile set (the router-level authMiddleware is skipped). */
async function callRoute(router, method, path, req) {
  const layer = router.stack.find((l) => l.route && l.route.path === path && l.route.methods[method]);
  const res = { code: 200, body: null };
  res.status = (c) => { res.code = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  for (const h of layer.route.stack) {
    let next = false;
    await h.handle(req, res, () => { next = true; });
    if (!next) break;
  }
  return res;
}

function quietFake() {
  const original = supabase.from;
  const tables = [];
  supabase.from = (table) => {
    tables.push(table);
    const b = {};
    for (const m of ['select', 'eq', 'neq', 'or', 'is', 'in', 'order', 'range', 'gte', 'lte', 'not', 'limit']) b[m] = () => b;
    b.maybeSingle = async () => ({ data: null, error: null });
    b.then = (ok, bad) => Promise.resolve({ data: [], error: null }).then(ok, bad);
    return b;
  };
  return { tables, restore: () => { supabase.from = original; } };
}

const adminReq = (query) => ({ method: 'GET', originalUrl: '/x', query, params: {}, profile: { id: '1', role: 'admin', dairy_unit_id: '6', bmc_id: null } });

test('GET /tanker answers 400 for a malformed date and never queries trips', async () => {
  const router = require('../dist/routes/tanker.js').default;
  const fake = quietFake();
  let res;
  try { res = await callRoute(router, 'get', '/', adminReq({ from: '2026-12-01),or(id.gt.0', to: '2026-12-21' })); } finally { fake.restore(); }
  assert.equal(res.code, 400);
  assert.ok(!fake.tables.includes('tanker_trips'));
});

test('GET /tanker/stats answers 400 for a reversed range', async () => {
  const router = require('../dist/routes/tanker.js').default;
  const fake = quietFake();
  let res;
  try { res = await callRoute(router, 'get', '/stats', adminReq({ from: '2026-12-21', to: '2026-12-01' })); } finally { fake.restore(); }
  assert.equal(res.code, 400);
});

test('GET /milk rejects a malformed date with a 400 error (DateRangeError for the central handler)', async () => {
  const router = require('../dist/routes/milk.js').default;
  const fake = quietFake();
  try {
    await assert.rejects(callRoute(router, 'get', '/', adminReq({ from: 'yesterday' })), (e) => e instanceof DateRangeError && e.status === 400);
  } finally { fake.restore(); }
});

test('fetchTrips refuses unchecked dates before they reach the PostgREST filter', async () => {
  const { fetchTrips } = require('../dist/lib/tripStore.js');
  const fake = quietFake();
  try {
    await assert.rejects(fetchTrips({ dairyUnitId: '6', from: '2026-12-01,id.gt.0', to: '2026-12-21' }), DateRangeError);
  } finally { fake.restore(); }
});
