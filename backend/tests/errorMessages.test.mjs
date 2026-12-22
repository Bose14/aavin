process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';
// Dummy values so the route treats the portal as configured for unit 6; no request leaves the process.
process.env.PORTAL_EMAIL ??= 'portal-test@example.com';
process.env.PORTAL_PASSWORD ??= 'not-a-real-password';
process.env.PORTAL_UNIT_IDS ??= '6';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { supabase } = require('../dist/supabase.js');

function installFake(respond) {
  const original = supabase.from;
  supabase.from = (table) => {
    const call = { table, op: 'select' };
    const b = {};
    for (const m of ['select', 'eq', 'gte', 'lte', 'limit', 'order', 'range', 'in']) b[m] = () => b;
    b.insert = () => { call.op = 'insert'; return b; };
    b.update = () => { call.op = 'update'; return b; };
    const result = () => Promise.resolve(respond(call));
    b.single = result;
    b.maybeSingle = result;
    b.then = (ok, bad) => result().then(ok, bad);
    return b;
  };
  return () => { supabase.from = original; };
}

async function postSync(respond) {
  const router = require('../dist/routes/portalSync.js').default;
  const layer = router.stack.find((l) => l.route && l.route.path === '/milk' && l.route.methods.post);
  const req = { method: 'POST', originalUrl: '/portal-sync/milk', body: { from: '2026-12-01', to: '2026-12-01' }, profile: { id: '1', role: 'admin', dairy_unit_id: '6' } };
  const res = { code: 200, body: null };
  res.status = (c) => { res.code = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  const quiet = [console.error, console.warn];
  console.error = () => {}; console.warn = () => {};
  const restore = installFake(respond);
  try {
    for (const h of layer.route.stack) {
      let next = false;
      await h.handle(req, res, () => { next = true; });
      if (!next) break;
    }
  } finally { restore(); [console.error, console.warn] = quiet; }
  return res;
}

test('portal sync: a database error reaches the browser only as a generic 500', async () => {
  const res = await postSync(() => ({ data: null, error: { message: 'relation "portal_sync_runs" does not exist' } }));
  assert.equal(res.code, 500);
  assert.ok(!JSON.stringify(res.body).includes('portal_sync_runs'));
});

test('portal sync: the friendly "already running" message is kept', async () => {
  const res = await postSync(() => ({ data: [{ id: 3 }], error: null }));
  assert.equal(res.code, 409);
  assert.match(res.body.error, /already running/);
});

async function createWithInsertError(insertError) {
  const { createUserAccount } = require('../dist/lib/userAccounts.js');
  const original = { from: supabase.from, createUser: supabase.auth.admin.createUser, deleteUser: supabase.auth.admin.deleteUser };
  supabase.auth.admin.createUser = async () => ({ data: { user: { id: 'auth-new' } }, error: null });
  supabase.auth.admin.deleteUser = async () => ({ data: null, error: null });
  supabase.from = (table) => {
    const b = {};
    for (const m of ['select', 'eq', 'insert']) b[m] = () => b;
    b.maybeSingle = async () => ({ data: table === 'teams' ? { id: 2, id_token: 't', code: 'QC', name: 'QC', active: true } : null, error: null });
    b.single = async () => ({ data: null, error: insertError });
    return b;
  };
  const quiet = console.error; console.error = () => {};
  try {
    return await createUserAccount({ dairyUnitId: '6', input: { full_name: 'New Person', email: 'new@example.com', team: 'QC' }, actor: { id: 'a', name: 'Admin' } });
  } finally {
    supabase.from = original.from; supabase.auth.admin.createUser = original.createUser; supabase.auth.admin.deleteUser = original.deleteUser; console.error = quiet;
  }
}

test('createUserAccount: a non-unique insert error is answered with a generic message', async () => {
  const out = await createWithInsertError({ code: '23502', message: 'null value in column "secret_col" violates not-null constraint' });
  assert.equal(out.ok, false);
  assert.equal(out.status, 500);
  assert.ok(!out.error.includes('secret_col'));
});

test('createUserAccount: a duplicate email keeps its friendly 409', async () => {
  const out = await createWithInsertError({ code: '23505', message: 'duplicate key value violates unique constraint "uq_users_email"' });
  assert.equal(out.status, 409);
  assert.equal(out.error, 'A user with this email already exists');
});
