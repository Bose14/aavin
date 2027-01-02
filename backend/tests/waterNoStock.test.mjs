import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

const p = (id, code, name) => ({ id, dairy_unit_id: '6', code, name, unit: 'L', kind: 'milk_variant', sort_order: id, is_active: true });
const led = (product_id, movement_type, l, entry_date) => ({ dairy_unit_id: '6', product_id, entry_date, movement_type, doc_type: 'batch', doc_id: 10, qty_kg: l, qty_l: l, kg_fat: 0, kg_snf: 0, qty_nos: 0 });
const db = {
  production_products: [p(1, 'DELITE', 'Delite Milk'), p(2, 'WATER', 'Water')],
  mfg_stock_ledger: [led(1, 'PRODUCTION_OUTPUT', 8000, '2026-12-01'), led(2, 'ISSUE_TO_PRODUCTION', -680, '2026-12-01')],
  production_batches: [{ id: 10, dairy_unit_id: '6', product_id: 1 }],
  production_batch_lines: [{ batch_id: 10, product_id: 2, actual_l: 680 }],
  v_mfg_stock: [{ dairy_unit_id: '6', product_id: 1 }, { dairy_unit_id: '6', product_id: 2 }],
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
const stub = (file, exports) => { const f = fileURLToPath(new URL(file, import.meta.url)); req.cache[f] = { id: f, filename: f, loaded: true, exports }; };
stub('../dist/supabase.js', { supabase: { from } });
stub('../dist/lib/mfgAckStock.js', { syncWholeMilkStock: async () => {} });

const water = async (date) => {
  const s = await req('../dist/lib/stmtStore.js').getStmt('6', date);
  const col = s.columns.indexOf('Water');
  return Object.fromEntries(s.rows.map((r) => [`${r.kind}:${r.label}`, r.values[col]]));
};

test('STMT water: what a batch used is received and used once, with no balance', async () => {
  const day = await water('2026-12-01');
  assert.equal(day['receipt:Receipts:'], 680);
  assert.equal(day['disposal:To DLT Milk'], 680);
  assert.equal(day['closing:Closing Balance'], 0);
});

test('water carries nothing to the next day and is not in the stock list or the day close', async () => {
  assert.equal((await water('2026-12-02'))['opening:OPENING BALANCE'], 0);
  const store = req('../dist/lib/mfgCloseStore.js');
  assert.deepEqual((await store.getDaily('6', '2026-12-02')).products.map((x) => x.code), ['DELITE']);
  assert.equal((await store.getClose('6', '2026-12-02')).lines.length, 1);
});
