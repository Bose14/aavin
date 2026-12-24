import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { buildProcurement } = createRequire(import.meta.url)('../dist/lib/procurementReport.js');

test('one line per date, both shifts and all BMCs, weighted averages', () => {
  const { rows, total } = buildProcurement([
    { collection_date: '2026-12-23', litres: '100', kg_fat: '5', kg_snf: '8.5' },
    { collection_date: '2026-12-23', litres: 300, kg_fat: 12, kg_snf: 24 },
    { collection_date: '2026-12-22', litres: 200, kg_fat: 8, kg_snf: 16 },
  ], 1.03);
  assert.deepEqual(rows.map((r) => r.name), ['22/12/2026', '23/12/2026']);
  assert.equal(rows[1].milk_lit, 400);
  assert.equal(rows[1].milk_kg, 412);
  assert.equal(rows[1].lit_fat, 17);
  assert.equal(rows[1].kg_fat, 17.51);
  assert.equal(rows[1].avg_fat, 4.25);
  assert.equal(total.milk_lit, 600);
  assert.equal(total.avg_snf, 8.08);
});
