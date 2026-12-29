import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const m = req('../dist/lib/mfgSeparation.js');
const { DEFAULT_CHART_SETTINGS: S } = req('../dist/lib/prepChart.js');

// Separation act chart: 20,993 L whole milk (4.10 / 8.00) gives 2,182 L cream (41 / 5.36)
const input = { milk_l: 20993, milk_fat_pct: 4.1, milk_snf_pct: 8, cream: [{ litres: 2182, fat_pct: 41, snf_pct: 5.36 }] };

test('separation: skim litres are whole milk less cream; cream fat matches the chart', () => {
  const c = m.sepCalc(input, S);
  assert.deepEqual(c.errors, []);
  assert.equal(c.skim_l, 18811);
  assert.equal(c.cream_l, 2182);
  assert.ok(Math.abs(c.cream_kg_fat - 883.18) < 0.05, `cream fat ${c.cream_kg_fat}`);
  assert.ok(Math.abs(c.milk_sg - 1.027269879) < 0.00002);
});

test('separation: fat, SNF and kg are conserved and skim % is calculated from the totals', () => {
  const c = m.sepCalc(input, S);
  assert.equal(c.skim_kg, Math.round((c.milk_kg - c.cream_kg) * 1000) / 1000);
  assert.ok(Math.abs(c.milk_kg_fat - c.cream_kg_fat - c.skim_kg_fat) < 0.002);
  assert.ok(Math.abs(c.milk_kg_snf - c.cream_kg_snf - c.skim_kg_snf) < 0.002);
  assert.equal(c.fat_loss_kg, c.skim_kg_fat);
  assert.ok(Math.abs(c.skim_fat_pct - (c.skim_kg_fat / c.skim_kg) * 100) < 1e-9);
});

test('separation rows: whole milk out, skim and cream in, and the three rows net to zero', () => {
  const c = m.sepCalc(input, S);
  const rows = m.sepRows('SP-00001', c, { milk: 1, skim: 2, cream: 3 });
  assert.equal(rows.length, 3);
  assert.equal(rows[0].qty_l, -20993);
  for (const k of ['qty_kg', 'kg_fat', 'kg_snf', 'qty_l']) {
    const sum = rows.reduce((a, r) => a + r[k], 0);
    assert.ok(Math.abs(sum) < 0.0005, `${k} nets ${sum}`);
  }
});

test('separation: several cream lots add up; a blank cream SNF uses the cream formula', () => {
  const c = m.sepCalc({ ...input, cream: [{ litres: 1000, fat_pct: 41, snf_pct: null }, { litres: 1182, fat_pct: 38, snf_pct: 5.64 }] }, S);
  assert.equal(c.cream_l, 2182);
  assert.deepEqual(c.errors, []);
});

test('separation: impossible figures are refused', () => {
  assert.ok(m.sepCalc({ ...input, cream: [] }, S).errors.length > 0);
  assert.ok(m.sepCalc({ ...input, cream: [{ litres: 25000, fat_pct: 41, snf_pct: 5 }] }, S).errors.length > 0);
  assert.ok(m.sepCalc({ ...input, cream: [{ litres: 2182, fat_pct: 80, snf_pct: 5 }] }, S).errors.some((e) => /more fat/.test(e)));
});

// 1 May 2026 act chart (CREAM ACT sheet): 1,815 L cream at 36% from milk of 3.870908526720839 / 7.977401563787649
test('separation: the fat check follows the CREAM ACT sheet (milk by fat 16,316 L, skim 14,501 L, loss norm 1.62 kg, 16,354 L with the loss)', () => {
  const c = m.sepCalc({ milk_l: 16400, milk_fat_pct: 3.870908526720839, milk_snf_pct: 7.977401563787649, cream: [{ litres: 1815, fat_pct: 36, snf_pct: null }] }, S);
  assert.equal(c.skim_l, 14585, 'skim stays whole milk less cream, as in the STMT');
  assert.equal(c.check_milk_l, 16316);
  assert.equal(c.check_skim_l, 14501);
  assert.equal(c.norm_fat_loss_kg, 1.622);
  assert.equal(c.check_milk_with_loss_l, 16354);
});

test('separation: the cream SNF is the formula (100 - fat) / 11 and is returned for display', () => {
  const c = m.sepCalc({ milk_l: 16400, milk_fat_pct: 3.87, milk_snf_pct: 7.98, cream: [{ litres: 1815, fat_pct: 36, snf_pct: null }] }, S);
  assert.equal(Math.round(c.cream_snf_pct[0] * 100) / 100, 5.82);
});
