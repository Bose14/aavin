import test from 'node:test';
import assert from 'node:assert/strict';

const core = () => import('../dist/lib/portalSyncCore.js');
const sample = [
  { bmccode: '42455', date: '2026-12-04', shift: 'M', code: '42455', cluster: 'Akkiyampatty', cans: 17, litres: 630, fat: 4.5, snf: 8.6, ltfat: 28.35, ltsnf: 54.18, bmcname: 'Akkiyampatty' },
  { bmccode: '42455', date: '2026-12-04', shift: 'M', code: '45128', cluster: 'Arasadikkombai', cans: 2, litres: 63, fat: 4, snf: 8, ltfat: 2.52, ltsnf: 5.04, bmcname: 'Akkiyampatty' },
  { bmccode: 42455, date: '2026-12-04', shift: 'E', code: '42366', cluster: 'Gandhipuram', cans: 3, litres: 104, fat: 4.2, snf: 8.3, ltfat: 4.37, ltsnf: 8.63, bmcname: 'Akkiyampatty' },
  { bmccode: '1', date: '2026-12-04', shift: 'X', code: '9', cluster: 'Bad shift' },
  { bmccode: '1', date: 'x', shift: 'M', code: '9' },
  { date: '2026-12-04', shift: 'M', code: '9' },
];

test('portal detail lines are read; numeric codes become text; bad lines are skipped', async () => {
  const { normaliseDetailRows } = await core();
  const { rows, skipped } = normaliseDetailRows(sample);
  assert.equal(rows.length, 3);
  assert.equal(skipped, 3);
  assert.equal(rows[2].bmc_code, '42455');
  assert.equal(rows[0].kg_fat, 28.35);
  assert.deepEqual(normaliseDetailRows({ nope: 1 }), { rows: [], skipped: 0 });
});

test('a second sync of the same data writes nothing; changed lines update; vanished lines are removed only on days that returned data', async () => {
  const { normaliseDetailRows, planDetailUpsert, detailHash, detailKey } = await core();
  const { rows } = normaliseDetailRows(sample);
  assert.equal(planDetailUpsert(new Map(), rows).inserts.length, 3);
  const existing = new Map(rows.map((r, i) => [detailKey(r), { id: i + 1, row_hash: detailHash(r), collection_date: r.collection_date }]));
  const again = planDetailUpsert(existing, rows);
  assert.deepEqual([again.inserts.length, again.updates.length, again.unchanged, again.removed.length], [0, 0, 3, 0]);
  const changed = rows.map((r, i) => (i === 0 ? { ...r, litres: 640 } : r));
  const third = planDetailUpsert(existing, changed);
  assert.deepEqual([third.updates.length, third.unchanged], [1, 2]);
  const fewer = planDetailUpsert(existing, rows.slice(0, 2));
  assert.deepEqual(fewer.removed, [{ id: 3, key: detailKey(rows[2]) }]);
  const empty = planDetailUpsert(existing, []);
  assert.equal(empty.removed.length, 0, 'an empty response removes nothing');
  const otherDay = planDetailUpsert(new Map([...existing, ['9|2026-12-03|M|1', { id: 9, row_hash: 'x', collection_date: '2026-12-03' }]]), rows);
  assert.equal(otherDay.removed.length, 0, 'days the portal did not return are left alone');
  assert.equal(planDetailUpsert(new Map(), [rows[0], rows[0]]).inserts.length, 1, 'a repeated line counts once');
});

test('a response that leaves out a BMC for a day removes none of that milk', async () => {
  const { planDetailUpsert, detailHash, detailKey } = await core();
  const line = (bmc_code, shift, society_code) => ({ bmc_code, bmc_name: bmc_code, collection_date: '2026-12-10', shift, society_code, society_name: society_code, cans: 1, litres: 40, fat: 4, snf: 8, kg_fat: 1.6, kg_snf: 3.2 });
  const all = [line('1', 'M', 'a'), line('1', 'E', 'a'), line('2', 'M', 'a'), line('2', 'M', 'b')];
  const stored = new Map(all.map((r, i) => [detailKey(r), { id: i + 1, row_hash: detailHash(r), collection_date: r.collection_date }]));
  assert.deepEqual(planDetailUpsert(stored, [all[2], all[3]]).removed, [], 'BMC 1 missing');
  assert.deepEqual(planDetailUpsert(stored, [all[0], all[1], all[2]]).removed.map((x) => x.id), [4], 'one society dropped from a returned BMC');
});

test('the nightly catch-up reads the last 31 days, after the first day of a unit', async () => {
  const { catchUpRange, validateSyncRange } = await core();
  assert.deepEqual(catchUpRange('2026-12-24', '2026-10-01'), { from: '2026-11-24', to: '2026-12-24' });
  assert.equal(validateSyncRange('2026-11-24', '2026-12-24', '2026-12-24'), null);
  assert.deepEqual(catchUpRange('2026-12-24', '2026-12-10'), { from: '2026-12-11', to: '2026-12-24' });
  assert.equal(catchUpRange('2026-12-24', '2026-12-24'), null);
  assert.equal(catchUpRange('2026-12-24', null), null);
});

test('shift totals use the litre-weighted fat and SNF, not a plain average of the percentages', async () => {
  const { normaliseDetailRows, summariseShifts } = await core();
  const { rows } = normaliseDetailRows(sample);
  const s = summariseShifts(rows);
  const m = s.find((x) => x.shift === 'M');
  assert.deepEqual([m.societies, m.cans, m.litres], [2, 19, 693]);
  assert.equal(m.kg_fat, 30.87);
  assert.equal(m.avg_fat, 4.45); // 30.87 / 693, whereas the plain average of 4.5 and 4.0 would be 4.25
  assert.equal(m.avg_snf, 8.55); // 59.22 kg SNF / 693 L
  assert.equal(s.find((x) => x.shift === 'E').litres, 104);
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

test('analytics day totals add both shifts and BMCs, with litre-weighted fat and SNF', async () => {
  const { summariseDays } = await core();
  const { days, totals } = summariseDays([
    { date: '2026-12-01', shift: 'M', cans: 10, litres: 300, kg_fat: 12, kg_snf: 24 },
    { date: '2026-12-01', shift: 'E', cans: 5, litres: 100, kg_fat: 5, kg_snf: 8 },
    { date: '2026-12-01', shift: 'M', cans: 2, litres: 100, kg_fat: 4, kg_snf: 8 },
    { date: '2026-12-02', shift: 'M', cans: 1, litres: 50, kg_fat: 2, kg_snf: 4 },
  ]);
  assert.equal(days.length, 2);
  assert.deepEqual([days[0].cans, days[0].litres, days[0].am_litres, days[0].pm_litres], [17, 500, 400, 100]);
  assert.equal(days[0].avg_fat, 4.2); // 21 kg fat / 500 L
  assert.equal(days[0].avg_snf, 8); // 40 / 500
  assert.equal(totals.litres, 550);
  assert.equal(totals.avg_fat, 4.18); // 23 / 550
});
