import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';
const require = createRequire(import.meta.url);
const { applyViewDairy } = require('../dist/lib/viewDairy');
const { buildOverview } = require('../dist/lib/superOverview');

const me = { id: '1', role: 'admin', team_code: 'ADMIN', dairy_unit_id: '6', bmc_id: null, sub_role: null, is_super_admin: true };

test('only a super admin can look into another dairy, and only to read', () => {
  assert.equal(applyViewDairy({ ...me, is_super_admin: false }, '8', 'POST', '/users').profile.dairy_unit_id, '6', 'header ignored for others');
  const view = applyViewDairy(me, '8', 'GET', '/users');
  assert.equal(view.profile.dairy_unit_id, '8');
  assert.equal(view.profile.role, 'admin');
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) assert.equal(applyViewDairy(me, '8', method, '/bmcs').status, 403, method);
  // logins are the one thing it may change (create, edit, reset); it never deletes them
  for (const method of ['POST', 'PATCH']) assert.equal(applyViewDairy(me, '8', method, '/users').profile.dairy_unit_id, '8', method);
  assert.equal(applyViewDairy(me, '8', 'DELETE', '/users').status, 403);
  assert.equal(applyViewDairy(me, '8', 'POST', '/teams').status, 403);
  assert.equal(applyViewDairy(me, '6', 'POST', '/bmcs').status, 403, 'the dairy the account sits in is read only too');
  assert.equal(applyViewDairy(me, undefined, 'PATCH', '/tanker').status, 403);
  assert.equal(applyViewDairy(me, undefined, 'POST', '/users').ok, true, 'its own password and name are under /users');
  assert.equal(applyViewDairy(me, '8', 'POST', '/super').profile.dairy_unit_id, '6', 'super routes act as the super admin');
  assert.equal(applyViewDairy(me, '8 or 1', 'GET', '/users').status, 400);
});

test('the overview keeps each dairy to its own figures', () => {
  const [a, b] = buildOverview({
    units: [{ id: 6, name: 'Namakkal' }, { id: 8, name: 'Salem' }],
    bmcs: [{ dairy_unit_id: 6, capacity_litres: '1000' }, { dairy_unit_id: 6, capacity_litres: 500, is_active: false }],
    users: [{ dairy_unit_id: 6, auth_user_id: 'x', teams: { code: 'ADMIN' } }, { dairy_unit_id: 6, auth_user_id: 'y', is_active: false }],
    signIns: new Map([['x', '2026-12-27T10:00:00Z'], ['y', '2026-12-28T10:00:00Z']]),
    shifts: [{ dairy_unit_id: 6, litres: '900' }, { dairy_unit_id: 6, litres: 600 }],
    trips: [{ dairy_unit_id: 6, created_at: '2026-12-02T00:00:00Z' }],
    vehicles: [], stock: [],
    from: '2026-12-01', to: '2026-12-02', now: Date.parse('2026-12-28T12:00:00Z'),
  });
  assert.deepEqual([a.bmcs, a.users, a.admins, a.signed_in_7d, a.milk_litres, a.utilisation, a.tanker_trips], [1, 1, 1, 1, 1500, 75, 1]);
  assert.equal(a.last_sign_in, '2026-12-27T10:00:00Z');
  assert.deepEqual([b.bmcs, b.users, b.milk_litres, b.utilisation, b.last_entry], [0, 0, 0, 0, null]);
});
