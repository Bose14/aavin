import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

const req = createRequire(import.meta.url);
const fake = (file, exports) => { const p = fileURLToPath(new URL(`../dist/${file}`, import.meta.url)); req.cache[p] = { id: p, filename: p, loaded: true, exports }; };
const move = (product_id, entry_date, movement_type, qty, extra = {}) => ({ dairy_unit_id: '6', product_id, entry_date, movement_type, doc_id: null, qty_l: qty, qty_kg: qty, kg_fat: qty * 0.04, kg_snf: qty * 0.08, ...extra });
const db = {
  production_products: [{ id: 1, dairy_unit_id: '6', code: 'WHOLE_MILK', name: 'Whole Milk', kind: 'ingredient' }, { id: 2, dairy_unit_id: '6', code: 'DELITE_500', name: 'Pouch', kind: 'finished' }],
  dairy_units: [{ id: '6', name: 'Namakkal' }],
  mfg_stock_ledger: [move(1, '2026-11-30', 'OPENING', 1000), move(1, '2026-12-01', 'BMC_RECEIPT', 500), move(2, '2026-12-01', 'DISPATCH', -99), move(1, '2026-12-01', 'DESPATCH_SNR', -200)],
  solids_closing: [], dairy_transfers: [], dairy_destinations: [], mfg_day_close: [], mfg_audit_log: [],
};
function table(name) {
  const rows = db[name];
  const filters = []; let one = false; let write;
  const o = {
    select: () => o, order: () => o, limit: () => o, range: () => o,
    eq: (k, v) => { filters.push((r) => String(r[k]) === String(v)); return o; },
    in: (k, vs) => { filters.push((r) => vs.map(String).includes(String(r[k]))); return o; },
    gte: (k, v) => { filters.push((r) => String(r[k]) >= String(v)); return o; },
    lte: (k, v) => { filters.push((r) => String(r[k]) <= String(v)); return o; },
    insert: (p) => { write = [p].flat(); return o; },
    upsert: (p) => { write = p; return o; },
    maybeSingle: () => { one = true; return o; },
    then: (resolve) => {
      if (write) rows.push(...write);
      const data = write ?? rows.filter((r) => filters.every((f) => f(r)));
      resolve({ data: one ? data[0] ?? null : data, error: null });
    },
  };
  return o;
}
fake('supabase.js', { supabase: { from: table } });
fake('lib/mfgAckStock.js', { syncWholeMilkStock: async () => 0 });
const { getSolids, saveSolidsClosing } = req('../dist/lib/solidsStore.js');

test('before any closing is typed the opening is the book balance and there is no gain or loss', async () => {
  const r = await getSolids('6', '2026-12-01', 'day');
  assert.equal(r.opening_from, 'book');
  assert.equal(r.inflow.find((x) => x.label === 'Whole Milk (WM)').l, 1000);
  assert.equal(r.inflow.find((x) => x.label === 'Receipts from BMCs').l, 500);
  assert.equal(r.outflow.find((x) => x.label === 'TANKER SALES').l, 200); // the pouch despatch is not counted again
  assert.equal(r.summary.variance, null);
});

test('typed closing stock gives the gain or loss and becomes the next opening', async () => {
  await assert.rejects(() => saveSolidsClosing('6', '1', 'A', '2026-12-01', { lines: [{ line: 'CREAM', qty: 758, fat_pct: 4.15 }] }), /Cream: fat 4.15/);
  await saveSolidsClosing('6', '1', 'A', '2026-12-01', { lines: [{ line: 'WM', qty: 1300, fat_pct: 4, snf_pct: 8 }] });
  const r = await getSolids('6', '2026-12-01', 'day');
  assert.equal(r.summary.variance.l, 0);
  const next = await getSolids('6', '2026-12-02', 'day');
  assert.equal(next.opening_from, 'entered');
  assert.equal(next.inflow.find((x) => x.label === 'Whole Milk (WM)').l, 1300);
});
