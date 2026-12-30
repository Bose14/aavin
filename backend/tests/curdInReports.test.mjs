import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

const p = (id, code, name, unit, kind = 'milk_variant') => ({ id, dairy_unit_id: '6', code, name, unit, kind, sort_order: id, is_active: true });
const led = (product_id, movement_type, l, doc_id = 13) => ({ dairy_unit_id: '6', product_id, entry_date: '2026-12-30', movement_type, doc_type: 'batch', doc_id, qty_kg: l * 1.04, qty_l: l, kg_fat: l * 0.015, kg_snf: l * 0.12, qty_nos: 0 });
const db = {
  production_products: [p(162, 'DELITE', 'Delite Milk', 'L'), p(228, 'SACHET_CURD', 'Sachet Curd Milk', 'L'), p(336, 'CURD', 'CURD', 'Kg')],
  mfg_stock_ledger: [led(162, 'ISSUE_TO_PRODUCTION', -405), led(336, 'PRODUCTION_OUTPUT', 971)],
  production_batches: [{ id: 13, dairy_unit_id: '6', product_id: 336 }],
  dairy_units: [{ id: 6, name: 'Namakkal' }],
};
const from = (table) => {
  const filters = [];
  const run = () => (db[table] ?? []).filter((r) => filters.every((f) => f(r)));
  const o = new Proxy({}, { get: (_t, k) => {
    if (k === 'then') return (res) => res({ data: run(), error: null });
    if (k === 'maybeSingle' || k === 'single') return async () => ({ data: run()[0] ?? null, error: null });
    if (k === 'eq') return (c, v) => { filters.push((r) => r[c] === undefined || String(r[c]) === String(v)); return o; };
    if (k === 'in') return (c, v) => { filters.push((r) => v.map(String).includes(String(r[c]))); return o; };
    if (k === 'range') return (a, b) => ({ then: (res) => res({ data: run().slice(a, b + 1), error: null }) });
    return () => o;
  } });
  return o;
};
const req = createRequire(import.meta.url);
const sp = fileURLToPath(new URL('../dist/supabase.js', import.meta.url));
req.cache[sp] = { id: sp, filename: sp, loaded: true, exports: { supabase: { from } } };

test('curd prepared as the CURD product is in the CURD MILK column of the statement, in litres', async () => {
  const s = await req('../dist/lib/stmtStore.js').getStmt('6', '2026-12-30');
  const col = s.columns.indexOf('CURD MILK');
  const row = (label) => s.rows.find((r) => r.label === label).values[col];
  assert.equal(row('Receipts:'), 971);
  assert.equal(s.rows.find((r) => r.label === 'To Curd').values[s.columns.indexOf('DLT.Milk')], 405);
});

test('the STG curd section reads the CURD batch', async () => {
  const s = await req('../dist/lib/stgStore.js').getStg('6', '2026-12-30');
  assert.match(JSON.stringify(s.sections), /405/);
});
