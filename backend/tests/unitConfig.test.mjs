import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

const db = { mfg_unit_reports: [], mfg_audit_log: [] };
const builder = (table) => {
  const filters = []; let op = 'select'; let payload = null;
  const o = {
    select: () => o,
    eq: (k, v) => { filters.push((r) => String(r[k]) === String(v)); return o; },
    insert: (p) => { op = 'insert'; payload = p; return o; },
    upsert: (p) => { op = 'upsert'; payload = p; return o; },
    then: (res) => {
      const rows = db[table];
      if (op === 'insert') { rows.push(payload); return res({ data: null, error: null }); }
      if (op === 'upsert') { const i = rows.findIndex((r) => r.dairy_unit_id === payload.dairy_unit_id && r.report_key === payload.report_key); if (i >= 0) rows[i] = payload; else rows.push(payload); return res({ data: null, error: null }); }
      return res({ data: rows.filter((r) => filters.every((f) => f(r))), error: null });
    },
  };
  return o;
};
const req = createRequire(import.meta.url);
const sp = fileURLToPath(new URL('../dist/supabase.js', import.meta.url));
req.cache[sp] = { id: sp, filename: sp, loaded: true, exports: { supabase: { from: builder } } };
const cfg = req('../dist/lib/unitConfig.js');

test('every report is on until the dairy switches it off; each dairy has its own setting', async () => {
  assert.ok((await cfg.listReportConfig('6')).every((r) => r.enabled));
  await cfg.setReportEnabled('6', '1', 'Head', 'stg', false);
  const six = await cfg.listReportConfig('6');
  assert.equal(six.find((r) => r.key === 'stg').enabled, false);
  assert.ok(six.filter((r) => r.key !== 'stg').every((r) => r.enabled));
  assert.ok((await cfg.listReportConfig('3')).every((r) => r.enabled), 'another dairy still sees it');
  await assert.rejects(cfg.assertReportOn('6', 'stg'), /switched off/);
  await cfg.assertReportOn('3', 'stg');
  await cfg.assertReportOn('6', 'ts');
  await cfg.setReportEnabled('6', '1', 'Head', 'stg', true);
  await cfg.assertReportOn('6', 'stg');
  assert.deepEqual(db.mfg_audit_log.map((a) => a.action), ['report_off', 'report_on']);
});

test('unknown reports and non-boolean values are refused; only admin and the production head may change the setup', async () => {
  await assert.rejects(cfg.setReportEnabled('6', '1', 'Head', 'nope', true), /Unknown report/);
  await assert.rejects(cfg.setReportEnabled('6', '1', 'Head', 'ts', 'yes'), /on or off/);
  assert.equal(cfg.canConfigure({ role: 'admin', sub_role: null }), true);
  assert.equal(cfg.canConfigure({ role: 'production', sub_role: 'supervisor' }), true);
  assert.equal(cfg.canConfigure({ role: 'production', sub_role: 'operator' }), false);
  assert.equal(cfg.canConfigure({ role: 'gate', sub_role: 'supervisor' }), false);
});
