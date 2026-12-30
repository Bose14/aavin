import test from 'node:test';
import assert from 'node:assert/strict';

const { actualLine, batchTotals, postingRows, stockEntry } = await import('../dist/lib/mfgBatch.js');
const close = (a, e, rel = 1e-6) => assert.ok(Math.abs(a - e) <= Math.abs(e) * rel + 1e-9, `${a} vs ${e}`);

// the 01-09-2026 chart used as the actuals (production exactly as per chart)
const lines = [
  actualLine({ qty_uom: 'L', qty: 17098.898, fat_pct: 4.101473316814695, snf_pct: 8.18, sg_mode: 'formula', snf_mode: 'entered' }),
  actualLine({ qty_uom: 'L', qty: 2850, fat_pct: 0.027298073435894618, snf_pct: 8.220980294979151, sg_mode: 'formula', snf_mode: 'entered' }),
  actualLine({ qty_uom: 'kg', qty: 78, fat_pct: 0.65, snf_pct: 96.21, sg_mode: 'formula', snf_mode: 'entered' }),
];

test('actual lines: litres go through SG, kg stay kg, water is 1', () => {
  close(lines[0].kg, 17577.64706, 1e-6); close(lines[1].kg, 2939.5529357, 1e-6); close(lines[2].kg, 78);
  const water = actualLine({ qty_uom: 'L', qty: 100, fat_pct: 0, snf_pct: 0, sg_mode: 'fixed', fixed_sg: 1, snf_mode: 'entered' });
  close(water.kg, 100);
  const cream = actualLine({ qty_uom: 'L', qty: 10, fat_pct: 40, snf_pct: 0, sg_mode: 'formula', snf_mode: 'cream_formula' });
  close(cream.snf_pct, 60 / 11);
});

test('batch totals: output weighs what went in; fat and SNF from the lab test; loss/gain against the input solids', () => {
  const t = batchTotals(lines, 3.51, 8.52, 5);
  close(t.in_kg, 20595.2, 1e-6);
  close(t.out_kg, t.in_kg);
  close(t.out_kg_fat, (t.in_kg * 3.51) / 100); close(t.out_kg_snf, (t.in_kg * 8.52) / 100);
  close(t.loss_fat, t.out_kg_fat - t.in_kg_fat); close(t.loss_snf, t.out_kg_snf - t.in_kg_snf);
  close(t.loss_fat_pct, (t.loss_fat / t.in_kg_fat) * 100);
  assert.ok(t.sample_kg > 5 && t.sample_kg < 5.5);
});

test('posting rows: inputs out, bulk in, sample out; the solids balance with the loss/gain', () => {
  const t = batchTotals(lines, 3.51, 8.52, 5);
  const inputs = lines.map((l, i) => ({ product_id: [161, 165, 173][i], unit: ['L', 'L', 'Kg'][i], kg: l.kg, l: l.l, kg_fat: l.kg_fat, kg_snf: l.kg_snf }));
  const { ledger, old_lines } = postingRows('PB-00001', 162, inputs, t);
  assert.deepEqual(ledger.map((r) => r.movement_type), ['ISSUE_TO_PRODUCTION', 'ISSUE_TO_PRODUCTION', 'ISSUE_TO_PRODUCTION', 'PRODUCTION_OUTPUT', 'LAB_SAMPLE']);
  const sum = (k) => ledger.reduce((a, r) => a + r[k], 0);
  close(sum('qty_kg'), -t.sample_kg, 1e-6);                       // all mass in = out; only the sample leaves
  close(sum('kg_fat'), t.loss_fat - t.sample_kg_fat, 1e-6);       // fat that appeared (gain) less the sample
  assert.deepEqual(old_lines.map((o) => o.type_code), ['PRODUCTION_OUT', 'PRODUCTION_OUT', 'PRODUCTION_OUT', 'PRODUCTION_IN', 'LAB_SAMPLE']);
  assert.equal(old_lines[2].qty, 78);                             // SMP in kg, milk lines in litres
  assert.ok(Math.abs(old_lines[0].qty - 17098.898) < 0.01);
});

test('no sample: no lab-sample row; stock entry converts litres with SG', () => {
  const t = batchTotals(lines, 3.5, 8.5, 0);
  const { ledger } = postingRows('PB-1', 162, [], t);
  assert.deepEqual(ledger.map((r) => r.movement_type), ['PRODUCTION_OUTPUT']);
  const e = stockEntry('L', 200052, 4.1046, 7.9984, 'in');
  close(e.qty_kg, 200052 * (1 + (7.9984 - (0.2 * 4.1046 + 0.36)) / 250), 1e-9);
  close(e.kg_fat, (e.qty_kg * 4.1046) / 100);
  assert.ok(stockEntry('kg', 10, 1, 2, 'out').qty_kg < 0);
});

test('balancing milk kept in KG on the template still starts the batch in litres: KG matches the chart', async () => {
  const { startLine } = await import('../dist/lib/mfgBatch.js');
  const i = { fat_pct: 3.5, snf_pct: 8.5, sg_mode: 'fixed', fixed_sg: 1.02976, snf_mode: 'entered' };
  const bal = startLine({ is_balancing: true, qty_uom: 'kg', qty_l: 405.5524, qty_entered: 0 }, i);
  assert.equal(bal.qty_uom, 'L');
  assert.equal(bal.l, 405.5524);
  assert.ok(Math.abs(bal.kg - 417.6217) < 0.001);
  const skim = startLine({ is_balancing: false, qty_uom: 'kg', qty_l: 530, qty_entered: 546.82 }, i);
  assert.deepEqual([skim.qty_uom, skim.entered, skim.kg], ['kg', 546.82, 546.82]);
});

test('output litres follow the chart batch SG: 971.1 L planned stays 971.1 L in stock', () => {
  const lines = [{ sg: 1.0297, snf_pct: 11.5, kg: 999.94167, l: 971.1, kg_fat: 15.013, kg_snf: 115.0704 }];
  const t = batchTotals(lines, 1.5014, 11.5077, 0, undefined, 1.0297);
  assert.equal(Math.round(t.out_l * 10) / 10, 971.1);
  assert.equal(Math.round(t.out_kg * 1000) / 1000, 999.942);
  assert.equal(Math.round(batchTotals(lines, 1.5014, 11.5077, 0).out_l * 10) / 10, 958.4);
});
