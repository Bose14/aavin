import test from 'node:test';
import assert from 'node:assert/strict';

const { calculateChart, suggestMix, specificGravity, creamSnf, defaultBatchSg } = await import('../dist/lib/prepChart.js');

const close = (a, e, rel = 1e-6) => assert.ok(Math.abs(a - e) <= Math.abs(e) * rel + 1e-9, `${a} vs ${e}`);
const header = { batch_litres: 20000, batch_sg: 1.02976, target_fat_pct: 3.5, target_snf_pct: 8.5, allowance_factor: 100.2, ok_band_pct: 0.1 };
const lines = [
  { item_id: 1, code: 'MILK-1', qty_uom: 'L', fat_pct: 4.101473316814695, snf_pct: 8.18, sg_mode: 'formula', snf_mode: 'entered', is_balancing: true },
  { item_id: 2, code: 'SSM', qty_entered: 2850, qty_uom: 'L', fat_pct: 0.027298073435894618, snf_pct: 8.220980294979151, sg_mode: 'formula', snf_mode: 'entered' },
  { item_id: 3, code: 'SMP', qty_entered: 78, qty_uom: 'kg', fat_pct: 0.65, snf_pct: 96.21, sg_mode: 'formula', snf_mode: 'entered' },
  { item_id: 4, code: 'WATER', qty_entered: 0, qty_uom: 'L', fat_pct: 0, snf_pct: 0, sg_mode: 'fixed', fixed_sg: 1, snf_mode: 'entered' },
];

test('Aavin chart of 01-09-2026 matches the sheet', () => {
  const r = calculateChart(header, lines);
  close(r.target_kg, 20595.2); close(r.target_kg_fat, 720.832); close(r.target_kg_snf, 1750.592);
  close(r.reference_kg_fat, 722.27366399); close(r.reference_kg_snf, 1754.093184);
  const milk = r.lines.find((l) => l.code === 'MILK-1');
  const ssm = r.lines.find((l) => l.code === 'SSM');
  close(milk.sg, 1.0279988213); close(milk.qty_kg, 17577.64706); close(milk.qty_l, 17098.898, 1e-6);
  close(ssm.sg, 1.0314220827); close(ssm.qty_kg, 2939.5529357);
  close(r.balancing_litres, 17098.898);
  close(r.total_kg_fat, 722.25194538); close(r.total_kg_snf, 1754.5553974);
  close(r.result_fat_pct, 3.5068945); close(r.result_snf_pct, 8.5192443);
  close(r.diff_fat, -0.021718617); close(r.diff_snf, 0.4622134641);
  assert.equal(r.status, 'OK');
  assert.deepEqual(r.errors, []);
});

test('Suggest solves milk, skim and SMP for exactly the target', () => {
  const s = suggestMix(header, { fat: 4.101473316814695, snf: 8.18 }, { fat: 0.027298073435894618, snf: 8.220980294979151 }, { fat: 0.65, snf: 96.21 });
  close(s.milk_kg, 17543.5, 1e-3); close(s.skim_kg, 2978.2, 1e-3); close(s.smp_kg, 73.48, 1e-3);
});

test('balancing below zero is reported and the chart is not OK', () => {
  const big = lines.map((l) => (l.code === 'SSM' ? { ...l, qty_entered: 30000 } : l));
  const r = calculateChart(header, big);
  assert.ok(r.errors.some((e) => /balancing milk/.test(e)));
  assert.equal(r.status, 'ADJUST');
});

test('water only: all solids come from the balancing milk', () => {
  const r = calculateChart(header, [lines[0], { ...lines[3], qty_entered: 1000 }]);
  close(r.lines.find((l) => l.code === 'WATER').qty_kg, 1000);
  close(r.total_kg, 20595.2);
});

test('cream takes its SNF from the formula (100 - fat) / 11', () => {
  close(creamSnf(40), 60 / 11);
  const cream = { item_id: 5, code: 'CREAM', qty_entered: 100, qty_uom: 'L', fat_pct: 40, sg_mode: 'formula', snf_mode: 'cream_formula' };
  const r = calculateChart(header, [lines[0], cream]);
  const c = r.lines.find((l) => l.code === 'CREAM');
  close(c.snf_pct, 60 / 11); close(c.qty_kg, 100 * specificGravity(40, 60 / 11));
});

test('default batch SG comes from the target fat and SNF', () => {
  close(defaultBatchSg(3.5, 8.5), 1 + (8.5 - (0.2 * 3.5 + 0.36)) / 250);
});

test('validation: one balancing line, fat range, negative quantity', () => {
  const r = calculateChart(header, [{ ...lines[1], qty_entered: -1, fat_pct: 120 }]);
  assert.ok(r.errors.length >= 3);
});

test('template rules build the chart inputs: balancing always present, defaults applied, foreign ingredient refused', async () => {
  process.env.SUPABASE_URL ??= 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';
  const { buildInputs } = await import('../dist/lib/mfgStore.js');
  const template = {
    id: 1, product_id: 162, product_name: 'Delite Milk', batch_sg: 1.02976, target_fat_pct: 3.5, target_snf_pct: 8.5, allowance_factor: 100.2, balancing_product_id: 161,
    ingredients: [
      { product_id: 161, code: 'WHOLE_MILK', name: 'Whole Milk', role: 'balancing', qty_uom: 'L', sg_mode: 'formula', fixed_sg: null, snf_mode: 'entered', default_fat_pct: null, default_snf_pct: null },
      { product_id: 165, code: 'SKIM_MILK', name: 'Skim', role: 'free', qty_uom: 'L', sg_mode: 'formula', fixed_sg: null, snf_mode: 'entered', default_fat_pct: null, default_snf_pct: null },
      { product_id: 173, code: 'SMP', name: 'SMP', role: 'free', qty_uom: 'kg', sg_mode: 'formula', fixed_sg: null, snf_mode: 'entered', default_fat_pct: null, default_snf_pct: null },
    ],
  };
  const body = { batch_litres: 20000, lines: [
    { product_id: 161, fat_pct: 4.101473316814695, snf_pct: 8.18 },
    { product_id: 165, qty_entered: 2850, fat_pct: 0.027298073435894618, snf_pct: 8.220980294979151 },
    { product_id: 173, qty_entered: 78, fat_pct: 0.65, snf_pct: 96.21 },
  ] };
  const { header, lines } = buildInputs(template, body);
  assert.equal(header.batch_sg, 1.02976);
  assert.equal(lines.length, 3);
  const r = calculateChart(header, lines);
  close(r.balancing_litres, 17098.898); close(r.result_fat_pct, 3.5068945);
  assert.throws(() => buildInputs(template, { ...body, lines: [...body.lines, { product_id: 999, qty_entered: 1, fat_pct: 1, snf_pct: 1 }] }), /not allowed/);
  // balancing line still appears when the planner sends no lines at all
  assert.equal(buildInputs(template, { batch_litres: 1000, lines: [] }).lines.length, 1);
});

test('a typed balancing quantity is kept, and what the batch needs is still shown', () => {
  const typed = lines.map((l) => (l.is_balancing ? { ...l, qty_entered: 10000 } : l));
  const r = calculateChart(header, typed);
  close(r.balancing_litres, 10000); close(r.required_litres, 17098.898);
  assert.equal(r.status, 'ADJUST');
  close(calculateChart(header, lines).balancing_litres, 17098.898); // nothing given: worked out as before
});
