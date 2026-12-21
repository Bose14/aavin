process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { supabase } = require('../dist/supabase.js');
const { authMiddleware, clearAuthCache } = require('../dist/middleware/auth.js');

/** A signed-in user: Supabase Auth answers with `authUser`, the users row is `profileRow`, the BMC lookup is `bmc`. */
function installFake({ authUser = { id: 'auth-1', email: 'person@example.com' }, profileRow, bmc = { data: { is_active: true }, error: null } }) {
  const original = { from: supabase.from, getUser: supabase.auth.getUser };
  supabase.auth.getUser = async () => ({ data: { user: authUser }, error: null });
  supabase.from = (table) => {
    const b = {};
    for (const m of ['select', 'eq']) b[m] = () => b;
    b.maybeSingle = async () => (table === 'users' ? { data: profileRow, error: null } : bmc);
    return b;
  };
  return () => { supabase.from = original.from; supabase.auth.getUser = original.getUser; };
}

const fakeRes = () => {
  const r = { code: 200, body: null };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
};

let n = 0;
/** Runs authMiddleware for one request; each call uses a fresh token so the session cache does not interfere. */
async function run(method, baseUrl, path, token = `tok-${++n}`) {
  const req = { method, baseUrl, path, headers: { authorization: `Bearer ${token}` } };
  const res = fakeRes();
  let passed = false;
  await authMiddleware(req, res, () => { passed = true; });
  return { passed, res, req };
}

const row = (extra = {}) => ({
  id: 1, id_token: 'u1', auth_user_id: 'auth-1', dairy_unit_id: 6, team_id: 2, bmc_id: null, full_name: 'Person', email: 'person@example.com',
  phone: null, shift: null, sub_role: null, is_active: true, must_change_password: false, teams: { code: 'QC', active: true }, ...extra,
});

test('a user who must still change a temporary password gets 403 on every other route', async () => {
  clearAuthCache();
  const restore = installFake({ profileRow: row({ must_change_password: true }) });
  try {
    const tanker = await run('GET', '/tanker', '/');
    assert.equal(tanker.passed, false);
    assert.equal(tanker.res.code, 403);
    assert.match(tanker.res.body.error, /change your temporary password/);
    const users = await run('GET', '/users', '/');
    assert.equal(users.res.code, 403);
    const rename = await run('PATCH', '/users', '/me/profile');
    assert.equal(rename.res.code, 403);
  } finally { restore(); }
});

test('the change-password call itself is allowed while the flag is set, also from the session cache', async () => {
  clearAuthCache();
  const restore = installFake({ profileRow: row({ must_change_password: true }) });
  try {
    const first = await run('POST', '/users', '/complete-password-change', 'same-token');
    assert.equal(first.passed, true);
    assert.equal(first.req.profile.must_change_password, true);
    const cachedBlocked = await run('GET', '/tanker', '/', 'same-token');
    assert.equal(cachedBlocked.passed, false, 'a cached session is checked too');
    assert.equal(cachedBlocked.res.code, 403);
    const cachedAllowed = await run('POST', '/users', '/complete-password-change', 'same-token');
    assert.equal(cachedAllowed.passed, true);
  } finally { restore(); clearAuthCache(); }
});

test('a user without the flag passes as before', async () => {
  clearAuthCache();
  const restore = installFake({ profileRow: row() });
  try {
    const r = await run('GET', '/tanker', '/');
    assert.equal(r.passed, true);
    assert.equal(r.req.profile.role, 'qc');
  } finally { restore(); }
});

test('a BMC login is refused with 503 when its BMC cannot be looked up (fails closed)', async () => {
  clearAuthCache();
  const quiet = console.error; console.error = () => {};
  const restore = installFake({
    profileRow: row({ bmc_id: 12, teams: { code: 'BMC', active: true } }),
    bmc: { data: null, error: { message: 'connection reset' } },
  });
  try {
    const r = await run('GET', '/tanker', '/');
    assert.equal(r.passed, false);
    assert.equal(r.res.code, 503);
    assert.ok(!JSON.stringify(r.res.body).includes('connection reset'));
  } finally { restore(); console.error = quiet; }
});

test('a deactivated BMC is still refused with 403', async () => {
  clearAuthCache();
  const restore = installFake({
    profileRow: row({ bmc_id: 12, teams: { code: 'BMC', active: true } }),
    bmc: { data: { is_active: false }, error: null },
  });
  try {
    const r = await run('GET', '/tanker', '/');
    assert.equal(r.res.code, 403);
  } finally { restore(); }
});

test('an auth user with no users row is logged by id only, never by email', async () => {
  clearAuthCache();
  const { logger } = require('../dist/lib/logger.js');
  const seen = [];
  const original = { warn: logger.warn, cwarn: console.warn };
  logger.warn = (...args) => { seen.push(JSON.stringify(args)); };
  console.warn = (...args) => { seen.push(JSON.stringify(args)); };
  const restore = installFake({ authUser: { id: 'auth-77', email: 'private@example.com' }, profileRow: null });
  try {
    const r = await run('GET', '/tanker', '/');
    assert.equal(r.res.code, 403);
  } finally { restore(); logger.warn = original.warn; console.warn = original.cwarn; }
  assert.ok(seen.some((s) => s.includes('auth-77')));
  assert.ok(!seen.some((s) => s.includes('private@example.com')));
});
