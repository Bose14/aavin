import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';
const req = createRequire(import.meta.url);
const { procCalc, procRows, separationView } = req('../dist/lib/processChart.js');
const { DEFAULT_CHART_SETTINGS: S } = req('../dist/lib/prepChart.js');

const SEP = [{ product_id: 2, role: 'balancing', qty_uom: 'L', snf_mode: 'entered' }, { product_id: 3, role: 'typed', qty_uom: 'L', snf_mode: 'formula' }];

test('whole milk -> skim + cream: the figures of the plant sheet (1 Dec test: 16,400 Lit 3.87 / 7.98, cream 1,815 Lit at 36% fat)', () => {
  const r = procCalc({ qty: 16400, uom: 'L', fat_pct: 3.87, snf_pct: 7.98 }, SEP, [{ product_id: 3, qty: 1815, fat_pct: 36, snf_pct: null }], S, 1);
  const skim = r.lines.find((l) => l.product_id === 2); const cream = r.lines.find((l) => l.product_id === 3);
  assert.equal(r.errors.length, 0);
  assert.equal(skim.qty_l, 14585); // whole milk litres less cream litres
  assert.ok(Math.abs(cream.kg_fat - 648.852) < 0.1 && Math.abs(skim.kg_fat - 3.208) < 0.1); // the cream carries nearly all the fat
  assert.equal(r.status, 'OK'); assert.equal(Math.abs(r.loss_kg_fat), 0);
  // the rows use the movement types the STG / STMT sheets read, and balance in kg, fat and SNF
  const rows = procRows('PS-00001', 1, 'WHOLE_MILK', r);
  assert.deepEqual(rows.map((x) => x.movement_type), ['SEPARATION_MILK_OUT', 'SEPARATION_OUTPUT', 'SEPARATION_OUTPUT']);
  for (const k of ['qty_kg', 'kg_fat', 'kg_snf']) assert.ok(Math.abs(rows.reduce((a, x) => a + x[k], 0)) < 0.002, k);
});

test('a product can be obtained in several lots (Cream 1, 2, 3): the line is their total, each lot keeps its own fat', () => {
  const one = procCalc({ qty: 16400, uom: 'L', fat_pct: 3.87, snf_pct: 7.98 }, SEP, [{ product_id: 3, qty: 1800, fat_pct: 36, snf_pct: null }], S, 1);
  const lots = procCalc({ qty: 16400, uom: 'L', fat_pct: 3.87, snf_pct: 7.98 }, SEP, [{ product_id: 3, qty: 900, fat_pct: 36, snf_pct: null }, { product_id: 3, qty: 900, fat_pct: 36, snf_pct: null }], S, 1);
  const a = one.lines.find((l) => l.product_id === 3); const b = lots.lines.find((l) => l.product_id === 3);
  assert.equal(b.lots.length, 2); assert.equal(b.qty_l, 1800);
  assert.ok(Math.abs(a.kg_fat - b.kg_fat) < 0.01);
  assert.equal(lots.lines.find((l) => l.product_id === 2).qty_l, 14600);
  const mixed = procCalc({ qty: 16400, uom: 'L', fat_pct: 3.87, snf_pct: 7.98 }, SEP, [{ product_id: 3, qty: 900, fat_pct: 30, snf_pct: null }, { product_id: 3, qty: 900, fat_pct: 40, snf_pct: null }], S, 1);
  assert.ok(Math.abs(mixed.lines.find((l) => l.product_id === 3).fat_pct - 35) < 0.3); // between the two lots
});

test('cream -> butter (kg) + butter milk (what is left); other processes use their own movement types', () => {
  const defs = [{ product_id: 5, role: 'typed', qty_uom: 'kg', snf_mode: 'entered' }, { product_id: 6, role: 'balancing', qty_uom: 'L', snf_mode: 'entered' }];
  const r = procCalc({ qty: 1000, uom: 'L', fat_pct: 40, snf_pct: 5.5 }, defs, [{ product_id: 5, qty: 450, fat_pct: 82, snf_pct: 1 }], S, 1);
  assert.equal(r.errors.length, 0);
  const butter = r.lines.find((l) => l.product_id === 5); const bm = r.lines.find((l) => l.product_id === 6);
  assert.equal(butter.qty_l, null); assert.equal(butter.qty_kg, 450);
  assert.ok(bm.qty_kg > 0 && bm.qty_l > 0 && bm.fat_pct >= 0);
  assert.ok(Math.abs(r.in_kg_fat - (butter.kg_fat + bm.kg_fat)) < 0.002);
  assert.deepEqual(procRows('PS-2', 4, 'CREAM', r).map((x) => x.movement_type), ['PROCESS_ISSUE', 'PROCESS_OUTPUT', 'PROCESS_OUTPUT']);
});

test('a measured fat / SNF on the balancing product makes the difference the loss, and Adjust when it is over the tolerance', () => {
  const ok = procCalc({ qty: 10000, uom: 'L', fat_pct: 4, snf_pct: 8.5 }, SEP, [{ product_id: 3, qty: 1000, fat_pct: 40, snf_pct: null }, { product_id: 2, qty: 0, fat_pct: 0.05, snf_pct: 8.5 }], S, 100);
  assert.equal(ok.status, 'OK');
  const far = procCalc({ qty: 10000, uom: 'L', fat_pct: 4, snf_pct: 8.5 }, SEP, [{ product_id: 3, qty: 1000, fat_pct: 40, snf_pct: null }, { product_id: 2, qty: 0, fat_pct: 0.5, snf_pct: 8.5 }], S, 1);
  assert.equal(far.status, 'Adjust');
  assert.ok(far.loss_kg_fat < 0); // more fat measured than went in
});

test('bad entries are refused: nothing obtained, more obtained than used, no balancing product', () => {
  assert.match(procCalc({ qty: 100, uom: 'L', fat_pct: 4, snf_pct: 8.5 }, SEP, [], S, 1).errors[0], /quantity of every product/);
  assert.match(procCalc({ qty: 100, uom: 'L', fat_pct: 4, snf_pct: 8.5 }, SEP, [{ product_id: 3, qty: 200, fat_pct: 4, snf_pct: null }], S, 1).errors.join(' '), /as much as/);
  assert.match(procCalc({ qty: 100, uom: 'L', fat_pct: 4, snf_pct: 8.5 }, [SEP[1]], [{ product_id: 3, qty: 10, fat_pct: 40, snf_pct: null }], S, 1).errors.join(' '), /balancing/);
});

test('a whole milk chart reads as a separation for the act sheet and the audit; any other chart does not', () => {
  const input = { qty: 16300, uom: 'L', fat_pct: 3.87, snf_pct: 7.98 };
  const r = procCalc(input, SEP, [{ product_id: 3, qty: 1500, fat_pct: 35, snf_pct: null }], S, 1);
  const code = (id) => ({ 1: 'WHOLE_MILK', 2: 'SKIM_MILK', 3: 'CREAM' })[id];
  const v = separationView(input, r, code, 'WHOLE_MILK');
  assert.deepEqual(v.cream_lots.map((l) => l.l), [1500]); assert.equal(v.cream_l, 1500); assert.equal(v.skim_l, 14800); assert.equal(v.milk_kg_fat, r.in_kg_fat);
  assert.equal(separationView(input, r, code, 'CREAM'), null);
});
