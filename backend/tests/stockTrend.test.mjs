import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stockTrend } from '../dist/lib/mfgClose.js';

test('stock trend: the day\'s in and out, and fat and SNF held at the end of each day', () => {
  const row = (entry_date, qty_kg, kg_fat, kg_snf) => ({ product_id: 1, entry_date, movement_type: 'RECEIPT', qty_kg, kg_fat, kg_snf, qty_l: 0, qty_nos: 0 });
  const t = stockTrend([row('2026-12-01', 100, 4, 8), row('2026-12-02', 50, 2, 4), row('2026-12-02', -30, -1.2, -2.4)], ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.deepEqual(t.map((d) => [d.in_kg, d.out_kg, d.fat_kg, d.snf_kg]), [[100, 0, 4, 8], [50, 30, 4.8, 9.6], [0, 0, 4.8, 9.6]]);
});
