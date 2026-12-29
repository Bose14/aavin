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
    { id: 9, dairy_unit_id: '7', code: 'WHOLE_MILK', name: 'Whole Milk', unit: 'L', kind: 'ingredient', sort_order: 1, is_active: true },
  ],
  mfg_process_templates: [], mfg_process_template_outputs: [], mfg_process_charts: [], mfg_separations: [], mfg_audit_log: [],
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
const store = req('../dist/lib/processChartStore.js');

const CREAM_LINE = { product_id: 3, qty: 1500, fat_pct: 35, snf_pct: null };

test('Whole Milk starts with its separation template (Skim Milk left, Cream typed) and is listed as a product that can be split', async () => {
  const list = await store.listProcessProducts('6');
  assert.deepEqual(list.map((p) => p.name), ['Whole Milk']);
  assert.deepEqual(list[0].outputs.map((o) => [o.code, o.role, o.qty_uom, o.snf_mode]), [['SKIM_MILK', 'balancing', 'L', 'entered'], ['CREAM', 'typed', 'L', 'formula']]);
  assert.equal((await store.listProcessProducts('7')).length, 0); // another unit has no Skim / Cream: nothing is made for it
});

test('a template needs one balancing product and at least one more, and only this unit\'s products', async () => {
  const out = (id, role = 'typed', qty_uom = 'kg') => ({ product_id: id, role, qty_uom, snf_mode: 'entered' });
  await assert.rejects(store.saveTemplate('6', '1', 'Bose', 3, { outputs: [out(4), out(5)] }), /one product as the balancing/);
  await assert.rejects(store.saveTemplate('6', '1', 'Bose', 3, { outputs: [out(5, 'balancing', 'L')] }), /at least one more/);
  await assert.rejects(store.saveTemplate('6', '1', 'Bose', 3, { outputs: [out(3), out(5, 'balancing')] }), /from itself/);
  await assert.rejects(store.saveTemplate('6', '1', 'Bose', 3, { outputs: [out(4), out(9, 'balancing')] }), /Choose the products/);
  await store.saveTemplate('6', '1', 'Bose', 3, { outputs: [out(4), out(5, 'balancing', 'L')] });
  const t = await store.getTemplate('6', 3);
  assert.deepEqual(t.outputs.map((o) => [o.code, o.role]), [['BUTTER', 'typed'], ['BUTTER_MILK', 'balancing']]);
  assert.equal((await store.listProcessProducts('6')).length, 2);
});

test('a chart is saved open, then confirmed once: the stock rows are posted through mfg_post_doc and the old separations are listed read-only', async () => {
  db.mfg_separations.push({ id: 1, dairy_unit_id: '6', sep_no: 'SP-00001', entry_date: '2026-12-01', milk_l: 16300, status: 'confirmed', remarks: null });
  const body = { product_id: 1, entry_date: '2026-12-02', input: { qty: 16300, fat_pct: 3.87, snf_pct: 7.98 }, lines: [CREAM_LINE] };
  await assert.rejects(store.saveProcessChart('6', '1', 'Bose', null, { ...body, entry_date: '' }), /Choose the date/);
  await assert.rejects(store.saveProcessChart('6', '1', 'Bose', null, { ...body, lines: [] }), /quantity of every product/);
  const saved = await store.saveProcessChart('6', '1', 'Bose', null, body);
  assert.equal(saved.result.status, 'OK');
  const row = db.mfg_process_charts.find((c) => c.id === saved.id);
  assert.notEqual(row.status, 'confirmed'); assert.equal(row.dairy_unit_id, '6'); row.status = 'open'; // the database default
  const done = await store.confirmProcessChart('6', '1', 'Bose', saved.id);
  assert.equal(done.id, saved.id);
  const call = posted[0].args.p;
  assert.equal(posted[0].name, 'mfg_post_doc'); assert.equal(call.doc_type, 'process'); assert.equal(call.date, '2026-12-02');
  assert.deepEqual(call.ledger.map((l) => [l.product_id, l.movement_type]), [[1, 'SEPARATION_MILK_OUT'], [2, 'SEPARATION_OUTPUT'], [3, 'SEPARATION_OUTPUT']]);
  assert.equal(Math.round(call.ledger.reduce((a, l) => a + l.qty_kg, 0) * 100), 0);
  assert.equal((await store.confirmProcessChart('6', '1', 'Bose', saved.id)).already, true);
  await assert.rejects(store.saveProcessChart('6', '1', 'Bose', saved.id, body), /confirmed chart cannot be changed/);
  const list = await store.listProcessCharts('6');
  assert.deepEqual(list.map((r) => r.kind), ['process', 'legacy']);
  assert.equal(list[1].no, 'SP-00001');
  // another unit cannot see or confirm it
  await assert.rejects(store.getProcessChart('7', saved.id), /not found/i);
});
