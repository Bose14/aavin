import test from 'node:test';
import assert from 'node:assert/strict';

const core = () => import('../dist/lib/portalSyncCore.js');
const sample = [
  { bmccode: '42455', bmcname: 'Akkiyampatty', date: '2026-12-02', morningtotalcans: 85, morningtotallitres: 2960, eveningtotalcans: null, eveningtotallitres: null },
  { bmccode: 3875, bmcname: 'Mangalam', date: '2026-12-02', morningtotalcans: 95, morningtotallitres: 2864, eveningtotalcans: null, eveningtotallitres: null },
  { bmcname: 'No code', date: '2026-12-02' },
  { bmccode: '1', bmcname: 'Bad date', date: 'x' },
];

test('portal rows are read, numeric codes become text, bad rows are skipped', async () => {
  const { normalisePortalRows } = await core();
  const { rows, skipped } = normalisePortalRows(sample);
  assert.equal(rows.length, 2);
  assert.equal(skipped, 2);
  assert.equal(rows[1].bmc_code, '3875');
  assert.equal(rows[0].evening_litres, null);
  assert.deepEqual(normalisePortalRows({ nope: 1 }), { rows: [], skipped: 0 });
});

test('a second sync of the same data writes nothing; only changed rows are updated', async () => {
  const { normalisePortalRows, planUpsert, rowHash, rowKey } = await core();
  const { rows } = normalisePortalRows(sample);
  const first = planUpsert(new Map(), rows);
  assert.equal(first.inserts.length, 2);
  const existing = new Map(rows.map((r, i) => [rowKey(r), { id: i + 1, row_hash: rowHash(r) }]));
  const again = planUpsert(existing, rows);
  assert.deepEqual([again.inserts.length, again.updates.length, again.unchanged], [0, 0, 2]);
  const changed = rows.map((r, i) => (i === 0 ? { ...r, morning_litres: 3000 } : r));
  const third = planUpsert(existing, changed);
  assert.deepEqual([third.inserts.length, third.updates.length, third.unchanged], [0, 1, 1]);
  assert.equal(third.updates[0].id, 1);
  const dup = planUpsert(new Map(), [rows[0], rows[0]]);
  assert.equal(dup.inserts.length, 1, 'a row repeated in one response counts once');
});

test('portal date format, day list and range limits', async () => {
  const { toPortalDate, eachDay, validateSyncRange } = await core();
  assert.equal(toPortalDate('2026-12-02'), '02-Dec-2026');
  assert.deepEqual(eachDay('2026-12-30', '2027-01-02'), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.equal(validateSyncRange('2026-12-01', '2026-12-05', '2026-12-05'), null);
  assert.ok(validateSyncRange('2026-12-06', '2026-12-06', '2026-12-05'), 'future');
  assert.ok(validateSyncRange('2026-12-05', '2026-12-01', '2026-12-05'), 'reversed');
  assert.ok(validateSyncRange('2026-10-01', '2026-12-01', '2026-12-05'), 'too long');
  assert.ok(validateSyncRange(undefined, '2026-12-01', '2026-12-05'));
});

test('login token is found whatever the field is called', async () => {
  const { extractToken, tokenExpiry } = await core();
  const jwt = `a.${Buffer.from(JSON.stringify({ exp: 1796254788 })).toString('base64url')}.c`;
  assert.equal(extractToken({ token: jwt }), jwt);
  assert.equal(extractToken({ data: { accessToken: jwt } }), jwt);
  assert.equal(extractToken({ message: 'ok' }), null);
  assert.equal(tokenExpiry(jwt), 1796254788);
});

test('abstract routes: admin or a BMC may read, only admin may sync', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/routes/portalSync.ts', import.meta.url), 'utf8');
  assert.ok(/router\.get\('\/abstract', requireRole\('admin', 'bmc'\)/.test(src));
  assert.ok(/router\.post\('\/milk', requireRole\('admin'\)/.test(src));
  assert.ok(src.includes("own ? req.profile.bmc_id"), 'a BMC login is limited to its own BMC');
});
