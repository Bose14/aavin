process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const client = () => import('../dist/supabase.js');
const tankerRouter = async () => require('../dist/routes/tanker.js').default;

/** supabase.from() / rpc() replaced by a recorder; `respond(call)` decides each answer. */
async function installFake(respond, rpc) {
  const { supabase } = await client();
  const log = [];
  const original = { from: supabase.from, rpc: supabase.rpc };
  supabase.from = (table) => {
    const call = { table, op: 'select', filters: {}, payload: null };
    log.push(call);
    const b = {};
    for (const m of ['select', 'order', 'neq', 'gte', 'lte', 'is', 'or', 'limit', 'in', 'range', 'not']) b[m] = () => b;
    b.eq = (col, val) => { call.filters[col] = val; return b; };
    b.update = (p) => { call.op = 'update'; call.payload = p; return b; };
    b.insert = (p) => { call.op = 'insert'; call.payload = p; return b; };
    b.delete = () => { call.op = 'delete'; return b; };
    const result = () => Promise.resolve(respond(call) ?? { data: [], error: null });
    b.maybeSingle = result;
    b.single = result;
    b.then = (ok, bad) => result().then(ok, bad);
    return b;
  };
  supabase.rpc = async (fn) => { log.push({ rpc: fn }); return rpc(fn); };
  return { log, restore: () => { supabase.from = original.from; supabase.rpc = original.rpc; } };
}

const fakeRes = () => {
  const r = { code: 200, body: null, headers: {} };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  return r;
};

/** Runs the handlers of one route (the router-level authMiddleware is skipped: req.profile is set directly). */
async function callRoute(router, method, path, req) {
  const layer = router.stack.find((l) => l.route && l.route.path === path && l.route.methods[method]);
  assert.ok(layer, `route ${method} ${path} exists`);
  const res = fakeRes();
  for (const h of layer.route.stack) {
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled) break;
  }
  return res;
}

const qcReq = (body) => ({
  method: 'POST', originalUrl: '/tanker/42/gate-pass', params: { id: '42' }, body,
  profile: { id: '9', role: 'qc', dairy_unit_id: '6', full_name: 'QC One', bmc_id: null },
  user: { id: 'auth-9', email: 'qc@example.com' },
});

const tripRow = { id: 42, dairy_unit_id: 6, trip_date: '2026-12-20', status: 'cip_done', tankers: { vehicle_number: 'TN01AA0001' } };
const cipStage = { id: 7, trip_id: 42, stage_key: 'cip_completed', status: 'done', data: { cip_status: 'pass' }, done_at: '2026-12-20T10:00:00Z' };
const tareStage = { id: 6, trip_id: 42, stage_key: 'tare_weight', status: 'done', data: { tare_weight_kg: 6000 }, done_at: '2026-12-20T10:30:00Z' };

test('GET /tanker/next-gate-pass-no is registered before GET /tanker/:id, so it is reachable', async () => {
  const router = await tankerRouter();
  const gets = router.stack.filter((l) => l.route && l.route.methods.get).map((l) => l.route.path);
  assert.ok(gets.indexOf('/next-gate-pass-no') >= 0);
  assert.ok(gets.indexOf('/next-gate-pass-no') < gets.indexOf('/:id'), 'the literal path must come before the :id pattern');
});

test('a new gate pass takes its number from the database sequence, never from the browser', async () => {
  const router = await tankerRouter();
  const fake = await installFake((c) => {
    if (c.table === 'tanker_trips' && c.op === 'select') return { data: [tripRow], error: null };
    if (c.table === 'trip_stages' && c.op === 'select') return { data: [cipStage, tareStage], error: null };
    if (c.table === 'trip_stages' && c.op === 'insert') return { data: { id: 8, ...c.payload }, error: null };
    return { data: [], error: null };
  }, (fn) => (fn === 'next_gate_pass_no' ? { data: '000123', error: null } : { data: null, error: { message: 'unexpected' } }));
  let res;
  try {
    res = await callRoute(router, 'post', '/:id/gate-pass', qcReq({ gate_pass_no: '999999', gate_pass_number: '888888', item: 'EMPTY TANKER' }));
  } finally { fake.restore(); }
  assert.equal(res.code, 200);
  assert.equal(res.body.gate_pass.gate_pass_no, '000123');
  assert.ok(fake.log.some((c) => c.rpc === 'next_gate_pass_no'));
  const tripUpdate = fake.log.find((c) => c.table === 'tanker_trips' && c.op === 'update');
  assert.equal(tripUpdate.payload.gate_pass_no, '000123');
});

test('a gate pass that was already issued keeps its number and takes no new one', async () => {
  const router = await tankerRouter();
  const fake = await installFake((c) => {
    if (c.table === 'tanker_trips' && c.op === 'select') return { data: [{ ...tripRow, gate_pass_no: '000050', gate_pass: { gate_pass_no: '000050' } }], error: null };
    if (c.table === 'trip_stages' && c.op === 'select') return { data: [cipStage, tareStage], error: null };
    if (c.table === 'trip_stages' && c.op === 'insert') return { data: { id: 8 }, error: null };
    return { data: [], error: null };
  }, () => ({ data: '000999', error: null }));
  let res;
  try {
    res = await callRoute(router, 'post', '/:id/gate-pass', qcReq({ gate_pass_no: '999999' }));
  } finally { fake.restore(); }
  assert.equal(res.code, 200);
  assert.equal(res.body.gate_pass.gate_pass_no, '000050');
  assert.ok(!fake.log.some((c) => c.rpc === 'next_gate_pass_no'));
});

test('the gate pass answers 500 (not success) when neither the stage nor the trip could be saved', async () => {
  const router = await tankerRouter();
  const quiet = [console.warn, console.error];
  console.warn = () => {}; console.error = () => {};
  const fake = await installFake((c) => {
    if (c.table === 'tanker_trips' && c.op === 'select') return { data: [tripRow], error: null };
    if (c.table === 'trip_stages' && c.op === 'select') return { data: [cipStage, tareStage], error: null };
    if (c.op === 'insert' || c.op === 'update') return { data: null, error: { message: 'db down', code: 'XX000' } };
    return { data: [], error: null };
  }, () => ({ data: '000124', error: null }));
  let res;
  try {
    res = await callRoute(router, 'post', '/:id/gate-pass', qcReq({}));
  } finally { fake.restore(); [console.warn, console.error] = quiet; }
  assert.equal(res.code, 500);
  assert.ok(!res.body.success);
  assert.ok(!JSON.stringify(res.body).includes('db down'), 'database text is not sent to the browser');
});

test('no gate pass until the tanker is weighed empty after CIP', async () => {
  const router = await tankerRouter();
  const fake = await installFake((c) => {
    if (c.table === 'tanker_trips' && c.op === 'select') return { data: [tripRow], error: null };
    if (c.table === 'trip_stages' && c.op === 'select') return { data: [cipStage], error: null };
    return { data: [], error: null };
  }, () => ({ data: '000125', error: null }));
  let res;
  try {
    res = await callRoute(router, 'post', '/:id/gate-pass', qcReq({}));
  } finally { fake.restore(); }
  assert.equal(res.code, 400);
  assert.match(res.body.error, /Tare Weight/);
  assert.ok(!fake.log.some((c) => c.rpc === 'next_gate_pass_no'));
});
