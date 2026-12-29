import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

// A small in-memory stand-in for the database: enough to run the whole batch flow through the real service code.
const req = createRequire(import.meta.url);
const sp = fileURLToPath(new URL('../dist/supabase.js', import.meta.url));
const db = {
  production_products: [
    { dairy_unit_id: '6', id: '161', code: 'WHOLE_MILK', name: 'Whole Milk', unit: 'L', kind: 'ingredient', sort_order: 1 },
    { dairy_unit_id: '6', id: '162', code: 'DELITE', name: 'Delite Milk', unit: 'L', kind: 'milk_variant', sort_order: 2 },
    { dairy_unit_id: '6', id: '218', code: 'CRATE', name: 'Crates', unit: 'Nos', kind: 'consumable', sort_order: 9 },
    { dairy_unit_id: '6', id: '165', code: 'SKIM_MILK', name: 'Skim Milk', unit: 'L', kind: 'ingredient', sort_order: 3 },
    { dairy_unit_id: '6', id: '174', code: 'WATER', name: 'Water', unit: 'L', kind: 'ingredient', sort_order: 5 },
    { dairy_unit_id: '6', id: '173', code: 'SMP', name: 'SMP', unit: 'Kg', kind: 'ingredient', sort_order: 4 },
  ],
  mfg_settings: [{ dairy_unit_id: '6', deviation_tolerance_kg: '0.5', cmpdd_loss_norm_pct: '0.5', allow_negative_stock: false }],
  mfg_stock_ledger: [], v_mfg_stock: [], prep_charts: [], prep_chart_lines: [], production_batches: [], production_batch_lines: [], lab_tests: [], mfg_audit_log: [], mfg_chart_issues: [],
  product_templates: [{ id: '8', dairy_unit_id: '6', product_id: '162', batch_sg: '1.02976', target_fat_pct: '3.5', target_snf_pct: '8.5', allowance_factor: '100.2', balancing_product_id: '161', is_active: true }],
  product_template_ingredients: [
    { template_id: '8', product_id: '161', role: 'balancing', qty_uom: 'L', sg_mode: 'formula', fixed_sg: null, snf_mode: 'entered', default_fat_pct: null, default_snf_pct: null, sort_order: 1 },
    { template_id: '8', product_id: '165', role: 'free', qty_uom: 'L', sg_mode: 'formula', fixed_sg: null, snf_mode: 'entered', default_fat_pct: null, default_snf_pct: null, sort_order: 2 },
    { template_id: '8', product_id: '173', role: 'free', qty_uom: 'kg', sg_mode: 'formula', fixed_sg: null, snf_mode: 'entered', default_fat_pct: null, default_snf_pct: null, sort_order: 3 },
  ],
  production_stock_lines: [],
};
let seq = 100;
function table(name) {
  let rows = db[name] ?? (db[name] = []);
  const filters = []; let op = 'select'; let payload; let one = false; let ord = null;
  const o = {
    select: () => o, not: () => o, limit: () => o,
    eq: (k, v) => { filters.push((r) => String(r[k]) === String(v)); return o; },
    in: (k, vs) => { filters.push((r) => vs.map(String).includes(String(r[k]))); return o; },
    gte: (k, v) => { filters.push((r) => String(r[k]) >= String(v)); return o; },
    lte: (k, v) => { filters.push((r) => String(r[k]) <= String(v)); return o; },
    order: (k) => { ord = k; return o; },
    insert: (p) => { op = 'insert'; payload = p; return o; }, update: (p) => { op = 'update'; payload = p; return o; },
    maybeSingle: () => { one = 'maybe'; return o; }, single: () => { one = 'single'; return o; },
    then: (resolve) => {
      let data;
      if (op === 'insert') { const arr = (Array.isArray(payload) ? payload : [payload]).map((p) => ({ id: String(++seq), ...(name === 'production_batches' ? { status: 'open' } : {}), ...p })); rows.push(...arr); data = arr; }
      else if (op === 'update') { data = rows.filter((r) => filters.every((f) => f(r))); data.forEach((r) => Object.assign(r, payload)); } // like PostgREST .update().select(): the updated rows
      else { data = rows.filter((r) => filters.every((f) => f(r))); }
      if (name === 'prep_charts' || name === 'production_batches') for (const r of data) { r.chart_no = `PC-${r.id}`; r.batch_no = `PB-${r.id}`; }
      if (one) data = data[0] ?? null;
      resolve({ data, error: null });
    },
  };
  void ord;
  return o;
}
const rpcCalls = [];
req.cache[sp] = { id: sp, filename: sp, loaded: true, exports: { supabase: {
  from: (t) => table(t),
  rpc: async (fn, args) => { rpcCalls.push({ fn, args }); return { data: 1, error: null }; },
} } };
// Milk ACK has no rows in this stand-in, so the Whole Milk link adds nothing here
const ackPath = fileURLToPath(new URL('../dist/lib/milkAckData.js', import.meta.url));
req.cache[ackPath] = { id: ackPath, filename: ackPath, loaded: true, exports: { loadAckDays: async () => [] } };
const store = req('../dist/lib/mfgBatchStore.js');
const base = req('../dist/lib/mfgStore.js');

test('stock entries keep quantity, fat and SNF; selling more than is there is refused', async () => {
  await store.addStockEntry('6', '1', 'Bose', { product_id: 161, movement_type: 'RECEIPT', entry_date: '2026-12-07', qty: 200052, uom: 'L', fat_pct: 4.1046, snf_pct: 7.9984, direction: 'in' });
  const row = db.mfg_stock_ledger[0];
  assert.ok(row.qty_kg > 200052 && Math.abs(row.kg_fat - (row.qty_kg * 4.1046) / 100) < 1e-6);
  await assert.rejects(store.addStockEntry('6', '1', 'Bose', { product_id: 173, movement_type: 'PHYSICAL_ADJUSTMENT', entry_date: '2026-12-07', qty: 5, uom: 'kg', fat_pct: 1, snf_pct: 96, direction: 'out' }), /Not enough/);
  await assert.rejects(store.addStockEntry('6', '1', 'Bose', { product_id: 161, movement_type: 'SALE', entry_date: '2026-12-07', qty: 1, fat_pct: 4, snf_pct: 8 }), /Opening, Receipt or Adjustment/);
});

test('Water has no stock: using it is not refused, its balance goes negative (the litres used)', async () => {
  await store.addStockEntry('6', '1', 'Bose', { product_id: 174, movement_type: 'PHYSICAL_ADJUSTMENT', entry_date: '2026-12-07', qty: 300, uom: 'L', fat_pct: 0, snf_pct: 0, direction: 'out' });
  const w = db.mfg_stock_ledger.filter((r) => Number(r.product_id) === 174);
  assert.equal(w.length, 1);
  assert.ok(w[0].qty_kg < 0, 'the water used is a negative row');
});

test('counted items (crates) are entered in Nos: no kg, litres, fat or SNF', async () => {
  await store.addStockEntry('6', '1', 'Bose', { product_id: 218, movement_type: 'OPENING', entry_date: '2026-12-07', qty: 50, uom: 'nos', direction: 'in' });
  const row = db.mfg_stock_ledger.find((r) => r.product_id === 218);
  assert.equal(row.qty_nos, 50); assert.equal(row.qty_kg, 0); assert.equal(row.kg_fat, 0); assert.equal(row.qty_l, null);
  await assert.rejects(store.addStockEntry('6', '1', 'Bose', { product_id: 218, movement_type: 'OPENING', entry_date: '2026-12-07', qty: 2.5, uom: 'nos', direction: 'in' }), /whole number/);
  await assert.rejects(store.addStockEntry('6', '1', 'Bose', { product_id: 161, movement_type: 'RECEIPT', entry_date: '2026-12-07', qty: 5, uom: 'nos', direction: 'in' }), /not counted in Nos/);
  await assert.rejects(store.addStockEntry('6', '1', 'Bose', { product_id: 161, movement_type: 'OPENING', entry_date: '2026-12-07', qty: 0, direction: 'in' }), /needs no opening/);
});

test('the unit of a stock entry follows the product: film in KG only, Kg products default to KG, board counts in Nos', async () => {
  const added = [
    { dairy_unit_id: '6', id: '217', code: 'FILM', name: 'Packing Film', unit: 'Kg', kind: 'consumable', sort_order: 10 },
    { dairy_unit_id: '6', id: '230', code: 'CUP_BOARD', name: 'Cup Boards', unit: 'Nos', kind: 'consumable', sort_order: 11 },
  ];
  db.production_products.push(...added);
  try {
    await assert.rejects(store.addStockEntry('6', '1', 'Bose', { product_id: 217, movement_type: 'OPENING', entry_date: '2026-12-07', qty: 10, uom: 'L', direction: 'in' }), /KG, not Lit/);
    await store.addStockEntry('6', '1', 'Bose', { product_id: 217, movement_type: 'OPENING', entry_date: '2026-12-07', qty: 12.5, direction: 'in' });
    const film = db.mfg_stock_ledger.filter((r) => r.product_id === 217).pop();
    assert.equal(film.qty_kg, 12.5); assert.equal(film.qty_nos, 0); assert.equal(film.kg_fat, 0);
    await store.addStockEntry('6', '1', 'Bose', { product_id: 230, movement_type: 'OPENING', entry_date: '2026-12-07', qty: 300, uom: 'nos', direction: 'in' });
    const boards = db.mfg_stock_ledger.filter((r) => r.product_id === 230).pop();
    assert.equal(boards.qty_nos, 300); assert.equal(boards.qty_kg, 0);
    // SMP is a Kg product: with no unit given the quantity is KG, not litres
    await store.addStockEntry('6', '1', 'Bose', { product_id: 173, movement_type: 'OPENING', entry_date: '2026-12-07', qty: 100, direction: 'in', fat_pct: 1, snf_pct: 96 });
    const smp = db.mfg_stock_ledger.filter((r) => r.product_id === 173).pop();
    assert.equal(smp.qty_kg, 100);
  } finally {
    for (const a of added) db.production_products.splice(db.production_products.indexOf(a), 1);
  }
});

test('a batch cannot start before the chart is issued; the batch takes the chart as its starting point', async () => {
  db.prep_charts.push({ id: '1', dairy_unit_id: '6', status: 'draft', version: 1, product_id: '162', template_id: '8', request_id: null, chart_date: '2026-12-07' });
  await assert.rejects(store.startBatch('6', '1', 'Bose', 1), /Issue the chart/);
  await assert.rejects(store.issueChart('6', '1', 'Bose', 1, ''), /approved chart/);
  db.prep_charts[0].status = 'approved';
  await store.issueChart('6', '1', 'Bose', 1, '');
  assert.equal(db.prep_charts[0].status, 'issued');
  db.prep_chart_lines.push(
    { chart_id: '1', product_id: '161', qty_entered: null, qty_uom: 'L', fat_pct: 4.101473316814695, snf_pct: 8.18, qty_kg: 17577.64706, qty_l: 17098.898, is_balancing: true, sort_order: 0 },
    { chart_id: '1', product_id: '165', qty_entered: 2850, qty_uom: 'L', fat_pct: 0.027298073435894618, snf_pct: 8.220980294979151, qty_kg: 2939.5529357, qty_l: 2850, is_balancing: false, sort_order: 1 },
    { chart_id: '1', product_id: '173', qty_entered: 78, qty_uom: 'kg', fat_pct: 0.65, snf_pct: 96.21, qty_kg: 78, qty_l: 56, is_balancing: false, sort_order: 2 },
  );
  const { id } = await store.startBatch('6', '1', 'Bose', 1);
  db.production_batches[0].prep_charts = { chart_no: 'PC-1', chart_date: '2026-12-07', result: null }; // what the database join would give
  assert.equal(db.prep_charts[0].status, 'in_production');
  const b = await store.getBatch('6', id);
  assert.equal(b.lines.length, 3);
  assert.ok(Math.abs(b.lines[0].deviation_kg) < 1e-3);
});

test('confirming needs the reason for any difference, the produced milk fat/SNF, and stock; then posts everything in one call', async () => {
  const id = Number(db.production_batches[0].id);
  // actual whole milk is 100 L over the chart: a reason is needed
  await store.saveBatch('6', '1', 'Bose', id, { lines: [{ product_id: 161, actual: 17198.898 }] });
  await assert.rejects(store.confirmBatch('6', '1', 'Bose', id, '2026-12-07'), /reason for the difference in/);
  await store.saveBatch('6', '1', 'Bose', id, { lines: [{ product_id: 161, actual: 17198.898, reason: 'Tank reading higher' }] });
  // the lab result: 3.51 / 8.52 with a 5 litre sample
  await store.addLab('6', '1', 'Bose', id, { stage: 'post', fat_pct: 3.51, snf_pct: 8.52, sample_qty_l: 5 });
  await store.confirmBatch('6', '1', 'Bose', id, '2026-12-29'); // a date sent by an old screen is not used: the stock is posted on the chart date
  const call = rpcCalls.at(-1);
  assert.equal(call.fn, 'mfg_post_batch');
  assert.equal(call.args.p.date, '2026-12-07');
  const types = call.args.p.ledger.map((r) => r.movement_type);
  assert.deepEqual(types, ['ISSUE_TO_PRODUCTION', 'ISSUE_TO_PRODUCTION', 'ISSUE_TO_PRODUCTION', 'PRODUCTION_OUTPUT', 'LAB_SAMPLE']);
  assert.equal(call.args.p.batch.out_source, 'lab');
  assert.equal(call.args.p.batch.out_fat_pct, 3.51);
  assert.equal(call.args.p.batch.sample_l, 5);
  assert.deepEqual(call.args.p.old_lines.map((o) => o.type_code), ['PRODUCTION_OUT', 'PRODUCTION_OUT', 'PRODUCTION_OUT', 'PRODUCTION_IN', 'LAB_SAMPLE']);
  // already confirmed batches are not posted twice
  db.production_batches[0].status = 'confirmed';
  const before = rpcCalls.length;
  const again = await store.confirmBatch('6', '1', 'Bose', id, '2026-12-07');
  assert.equal(again.already, true);
  assert.equal(rpcCalls.length, before);
});

test('availability warns when the stock (less what other charts hold) is short', async () => {
  db.v_mfg_stock.push({ dairy_unit_id: '6', product_id: '173', qty_kg: '50', kg_fat: '0', kg_snf: '0', qty_l: '0' });
  const [a] = await store.availability('6', [{ product_id: 173, qty_kg: 78 }], 1);
  assert.equal(a.short, true);
  assert.equal(a.available, 50);
  assert.equal(a.unit, 'KG');
  void base;
});

test('a litre product is checked and shown in Lit, a KG product in KG', async () => {
  db.v_mfg_stock.push({ dairy_unit_id: '6', product_id: '161', qty_kg: '1030', kg_fat: '0', kg_snf: '0', qty_l: '1000' });
  const out = await store.availability('6', [{ product_id: 161, qty_kg: 2060, qty_l: 2000 }, { product_id: 173, qty_kg: 10, qty_l: 7 }], 1);
  const milk = out.find((x) => x.product_id === 161);
  assert.equal(milk.unit, 'Lit'); assert.equal(milk.required, 2000); assert.equal(milk.available, 1000); assert.equal(milk.short, true);
  const smp = out.find((x) => x.product_id === 173);
  assert.equal(smp.unit, 'KG'); assert.equal(smp.required, 10);
  const msg = await req('../dist/lib/stockMessage.js').inProductUnit('6', 'Not enough Whole Milk in stock (1030.0 KG available, 2060.0 KG needed)', [{ product_id: 161, qty_l: -2000 }]);
  assert.match(msg, /1,000 Lit available, 2,000 Lit needed/);
  assert.equal(await req('../dist/lib/stockMessage.js').inProductUnit('6', 'Not enough SMP in stock (50.0 KG available)', []), 'Not enough SMP in stock (50.0 KG available)');
});

test('opening a saved chart gives numeric ids (the database sends bigint ids as text), so its product and lines show', async () => {
  db.prep_charts.push({ id: '77', dairy_unit_id: '6', status: 'in_production', version: 3, product_id: '162', template_id: '8', request_id: null });
  db.prep_chart_lines.push({ id: '501', chart_id: '77', product_id: '161', sort_order: 1 });
  const c = await base.getChart('6', 77);
  assert.equal(c.id, 77);
  assert.equal(c.product_id, 162);
  assert.equal(c.template_id, 8);
  assert.equal(c.lines[0].product_id, 161);
  assert.equal(typeof c.lines[0].id, 'number');
});
