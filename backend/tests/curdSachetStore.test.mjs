import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

// in-memory stand-in for the tables the process chart screen uses
const db = {
  production_products: [
    { id: 1, dairy_unit_id: '6', code: 'WHOLE_MILK', name: 'Whole Milk', unit: 'L', kind: 'ingredient', sort_order: 1, is_active: true },
    { id: 2, dairy_unit_id: '6', code: 'SKIM_MILK', name: 'Skim Milk', unit: 'L', kind: 'ingredient', sort_order: 2, is_active: true },
    { id: 3, dairy_unit_id: '6', code: 'CREAM', name: 'Cream', unit: 'L', kind: 'ingredient', sort_order: 3, is_active: true },
    { id: 4, dairy_unit_id: '6', code: 'BUTTER', name: 'Butter', unit: 'Kg', kind: 'finished', sort_order: 4, is_active: true },
    { id: 5, dairy_unit_id: '6', code: 'BUTTER_MILK', name: 'Butter Milk', unit: 'L', kind: 'ingredient', sort_order: 5, is_active: true },
    { id: 6, dairy_unit_id: '6', code: 'SACHET_CURD', name: 'Sachet Curd Milk', unit: 'L', kind: 'milk_variant', sort_order: 6, is_active: true },
    { id: 9, dairy_unit_id: '7', code: 'WHOLE_MILK', name: 'Whole Milk', unit: 'L', kind: 'ingredient', sort_order: 1, is_active: true },
  ],
  mfg_process_templates: [], mfg_process_charts: [], mfg_audit_log: [], dairy_units: [{ id: 6 }, { id: 7 }], v_mfg_stock: [],
};
const posted = [];
let seq = 100;
const builder = (table) => {
  db[table] ??= [];
  let rows = db[table]; let op = 'select'; let payload = null; let head = false; let sort = null; let upsertKey = null;
  const filters = [];
  const o = {
    select: (_c, opts) => { if (opts?.head) head = true; return o; },
    insert: (p) => { op = 'insert'; payload = p; return o; },
    update: (p) => { op = 'update'; payload = p; return o; },
    delete: () => { op = 'delete'; return o; },
    upsert: (p, opts) => { op = 'upsert'; payload = p; upsertKey = opts?.onConflict; return o; },
    not: (k, _op, v) => { filters.push((r) => (v === null ? r[k] != null : true)); return o; },
    eq: (k, v) => { filters.push((r) => String(r[k]) === String(v)); return o; },
    gte: () => o, lte: () => o,
    is: (k, v) => { filters.push((r) => (v === null ? r[k] == null : true)); return o; },
    neq: (k, v) => { filters.push((r) => String(r[k]) !== String(v)); return o; },
    in: (k, v) => { filters.push((r) => v.map(String).includes(String(r[k]))); return o; },
    ilike: (k, v) => { filters.push((r) => String(r[k]).toLowerCase() === String(v).replace(/\\/g, '').toLowerCase()); return o; },
    order: (k, opts) => { sort = { k, desc: opts?.ascending === false }; return o; }, limit: () => o,
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    single: async () => ({ data: run()[0] ?? null, error: null }),
    then: (res) => res(head ? { count: run().length, error: null } : { data: run(), error: null }),
  };
  function run() {
    if (op === 'insert') {
      const list = (Array.isArray(payload) ? payload : [payload]).map((p) => ({ id: ++seq, ...p }));
      db[table].push(...list); return list;
    }
    if (op === 'upsert') {
      const keys = upsertKey.split(',');
      const fresh = (Array.isArray(payload) ? payload : [payload]).filter((p) => !db[table].some((r) => keys.every((k) => String(r[k]) === String(p[k])))).map((p) => ({ id: ++seq, ...p }));
      db[table].push(...fresh); return fresh;
    }
    const hit = rows.filter((r) => filters.every((f) => f(r)));
    if (op === 'update') { hit.forEach((r) => Object.assign(r, payload)); return hit; }
    if (op === 'delete') { db[table] = db[table].filter((r) => !hit.includes(r)); return hit; }
    return sort ? [...hit].sort((a, b) => (Number(a[sort.k]) - Number(b[sort.k])) * (sort.desc ? -1 : 1)) : hit;
  }
  return o;
};

const rpc = async (name, args) => { posted.push({ name, args }); db.mfg_process_charts.filter((c) => c.id === args.p.doc_id).forEach((c) => { c.status = 'confirmed'; }); return { data: args.p.doc_id, error: null }; };
const req = createRequire(import.meta.url);
const sp = fileURLToPath(new URL('../dist/supabase.js', import.meta.url));
req.cache[sp] = { id: sp, filename: sp, loaded: true, exports: { supabase: { from: builder, rpc } } };
const store = req('../dist/lib/curdSachetStore.js');
const sep = req('../dist/lib/processChartStore.js');


test('the first use adds the six sachet and film products; the curd milk must already be a product', async () => {
  const s = await store.curdSetup('6', '1', 'Bose');
  assert.deepEqual(s.sizes.map((x) => [x.size_g, x.sachet_name, x.film_name]), [[100, 'Curd Sachet 100 g', 'Curd Film 100 g'], [120, 'Curd Sachet 120 g', 'Curd Film 120 g'], [500, 'Curd Sachet 500 g', 'Curd Film 500 g']]);
  assert.equal(s.loss_pct, 2); assert.equal(s.sizes[1].film_g, 1.226);
  const made = db.production_products.filter((p) => p.dairy_unit_id === '6' && /^CURD_(SACHET|FILM)_/.test(p.code));
  assert.equal(made.length, 6);
  assert.deepEqual([...new Set(made.map((p) => `${p.kind}/${p.unit}`))].sort(), ['consumable/Kg', 'finished/Nos']);
  await store.curdSetup('6', '1', 'Bose'); // again: nothing is added twice
  assert.equal(db.production_products.filter((p) => /^CURD_(SACHET|FILM)_/.test(p.code) && p.dairy_unit_id === '6').length, 6);
  await assert.rejects(store.curdSetup('7', '1', 'Bose'), /Sachet Curd Milk product/);
});

test('an entry is saved open, listed apart from the separation charts, and confirmed once through mfg_post_doc', async () => {
  const body = { entry_date: '2026-12-01', milk_l: 2900, lines: [{ size_g: 100, nos: 7600, film_kg: 8.99 }, { size_g: 500, nos: 4416, film_kg: 10.72 }] };
  await assert.rejects(store.saveSachetRun('6', '1', 'Bose', null, { ...body, entry_date: '' }), /Choose the date/);
  await assert.rejects(store.saveSachetRun('6', '1', 'Bose', null, { ...body, milk_l: 0 }), /milk issued/);
  const saved = await store.saveSachetRun('6', '1', 'Bose', null, body);
  assert.ok(Math.abs(saved.result.back_l - 2903.71) < 0.01);
  const row = db.mfg_process_charts.find((c) => c.id === saved.id);
  assert.equal(row.template_id, null); assert.equal(row.input.kind, 'sachet'); row.status = 'open';
  // no curd milk in stock yet: the posting is refused with a clear message
  await assert.rejects(store.confirmSachetRun('6', '1', 'Bose', saved.id), /no stock of this curd/);
  db.v_mfg_stock.push({ dairy_unit_id: '6', product_id: 6, qty_kg: 30000, kg_fat: 450, kg_snf: 3450, qty_l: 28750, qty_nos: 0 });
  assert.equal((await store.confirmSachetRun('6', '1', 'Bose', saved.id)).id, saved.id);
  const call = posted[0].args.p;
  assert.equal(call.doc_type, 'process'); assert.equal(call.date, '2026-12-01');
  assert.deepEqual(call.ledger.map((l) => l.movement_type), ['PACKING_MILK_OUT', 'PACKING_OUTPUT', 'CONSUMABLE_USED', 'PACKING_OUTPUT', 'CONSUMABLE_USED']);
  assert.equal(call.ledger[1].qty_nos, 7600);
  assert.equal((await store.confirmSachetRun('6', '1', 'Bose', saved.id)).already, true);
  await assert.rejects(store.saveSachetRun('6', '1', 'Bose', saved.id, body), /confirmed entry cannot be changed/);
  assert.equal((await store.listSachetRuns('6')).length, 1);
  assert.equal((await sep.listProcessCharts('6')).length, 0); // the separation list does not show sachet entries
  await assert.rejects(store.getSachetRun('7', saved.id), /not found/i);
});

test('a draft can be deleted by its own unit; an entry added to stock cannot', async () => {
  const body = { entry_date: '2026-12-03', milk_l: 500, lines: [{ size_g: 100, nos: 1000, film_kg: 1.2 }] };
  const a = await store.saveSachetRun('6', '1', 'Bose', null, body);
  const b = await store.saveSachetRun('6', '1', 'Bose', null, body);
  assert.notEqual(a.id, b.id);
  db.mfg_process_charts.filter((c) => c.id === a.id || c.id === b.id).forEach((c) => { c.status = 'open'; }); // the database default
  await assert.rejects(store.deleteSachetRun('7', '1', 'Bose', a.id), /not found/i);
  await store.deleteSachetRun('6', '1', 'Bose', a.id);
  await assert.rejects(store.getSachetRun('6', a.id), /not found/i);
  db.mfg_process_charts.find((c) => c.id === b.id).status = 'confirmed';
  await assert.rejects(store.deleteSachetRun('6', '1', 'Bose', b.id), /cannot be deleted/);
});

test('curd made as another curd product can be chosen, and the stock is taken from it', async () => {
  db.production_products.push({ id: 7, dairy_unit_id: '6', code: 'CURD', name: 'CURD', unit: 'Kg', kind: 'milk_variant', sort_order: 7, is_active: true });
  db.v_mfg_stock.push({ dairy_unit_id: '6', product_id: 7, qty_kg: 999.94, kg_fat: 30, kg_snf: 85, qty_l: 958.36, qty_nos: 0 });
  const s = await store.curdSetup('6', '1', 'Bose');
  assert.deepEqual(s.milks.map((m) => m.name), ['Sachet Curd Milk', 'CURD']);
  assert.equal(s.milks[1].stock_l, 958.36);
  const r = await store.saveSachetRun('6', '1', 'Bose', null, { entry_date: '2026-12-30', milk_id: 7, milk_l: 500, lines: [{ size_g: 500, nos: 1000, film_kg: 0 }] });
  assert.equal((await store.getSachetRun('6', r.id)).milk_id, 7);
  await store.confirmSachetRun('6', '1', 'Bose', r.id);
  const out = posted.at(-1).args.p.ledger.find((x) => x.movement_type === 'PACKING_MILK_OUT');
  assert.deepEqual([out.product_id, out.qty_l], [7, -500]);
  await assert.rejects(store.saveSachetRun('6', '1', 'Bose', null, { entry_date: '2026-12-30', milk_id: 4, milk_l: 5, lines: [{ size_g: 100, nos: 1, film_kg: 0 }] }), /Choose the curd to pack from/);
});
