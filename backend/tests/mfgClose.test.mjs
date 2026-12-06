import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const m = createRequire(import.meta.url)('../dist/lib/mfgClose.js');

const rows = [
  { product_id: 1, entry_date: '2026-12-05', movement_type: 'OPENING', qty_kg: 1000, kg_fat: 40, kg_snf: 80, qty_l: 970, qty_nos: 0 },
  { product_id: 1, entry_date: '2026-12-06', movement_type: 'ISSUE_TO_PRODUCTION', qty_kg: -300, kg_fat: -12, kg_snf: -24, qty_l: -291, qty_nos: 0 },
  { product_id: 1, entry_date: '2026-12-06', movement_type: 'RECEIPT', qty_kg: 50, kg_fat: 2, kg_snf: 4, qty_l: 48, qty_nos: 0 },
  { product_id: 1, entry_date: '2026-12-07', movement_type: 'RECEIPT', qty_kg: 999, kg_fat: 1, kg_snf: 1, qty_l: 1, qty_nos: 0 },
];
test('daily ledger: opening is everything before the date, closing adds the day, later dates are ignored', () => {
  const [d] = m.dailyLedger(rows, '2026-12-06', [1]);
  assert.equal(d.opening.kg, 1000);
  assert.equal(d.in_kg, 50);
  assert.equal(d.out_kg, 300);
  assert.equal(d.closing.kg, 750);
  assert.equal(d.closing.fat, 30);
  assert.equal(d.moves.ISSUE_TO_PRODUCTION.kg, -300);
});
test('physical difference: adjustment follows the stock average of kg, fat and SNF', () => {
  const stock = { kg: 750, fat: 30, snf: 60, l: 727, nos: 0 };
  assert.equal(m.countedQty('L', stock), 727);
  const a = m.adjustmentRow(1, 'L', -7.27, stock, 'n');   // 1% short
  assert.equal(a.qty_l, -7.27);
  assert.equal(a.qty_kg, -7.5);
  assert.equal(a.kg_fat, -0.3);
  const k = m.adjustmentRow(2, 'Kg', 5, { kg: 100, fat: 1, snf: 96, l: 0, nos: 0 }, 'n');
  assert.equal(k.qty_kg, 5);
  assert.equal(k.kg_snf, 4.8);
  const n = m.adjustmentRow(3, 'Nos', -10, { kg: 500, fat: 17, snf: 42, l: 485, nos: 1000 }, 'n');
  assert.equal(n.qty_nos, -10);
  assert.equal(n.qty_kg, -5);
});
