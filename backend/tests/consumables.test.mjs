import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consumables } from '../dist/lib/consumables.js';

const products = [
  { id: 1, name: 'Packing Film', unit: 'Kg', kind: 'consumable' },
  { id: 2, name: 'Delite 500 ml Pouch', unit: 'Nos', kind: 'finished' },
  { id: 3, name: 'Cream', unit: 'L', kind: 'ingredient' },
];
const row = (o) => ({ doc_id: null, qty_kg: 0, qty_l: null, qty_nos: 0, kg_fat: 0, kg_snf: 0, ...o });

test('used and balance per item come from the stock ledger; a cancelled load nets off', () => {
  const c = consumables(products, [
    row({ product_id: 1, entry_date: '2026-12-01', movement_type: 'OPENING', qty_kg: 100 }),
    row({ product_id: 1, entry_date: '2026-12-02', movement_type: 'CONSUMABLE_USED', qty_kg: -5 }),
    row({ product_id: 2, entry_date: '2026-12-01', movement_type: 'PACKING_OUTPUT', qty_nos: 200 }),
    row({ product_id: 2, entry_date: '2026-12-02', movement_type: 'DISPATCH', qty_nos: -150 }),
    row({ product_id: 2, entry_date: '2026-12-02', movement_type: 'DISPATCH', qty_nos: 50 }),
  ], '2026-12-01', '2026-12-04');
  assert.deepEqual(c.items.map((i) => [i.name, i.opening, i.received, i.used, i.closing, i.per_day]), [
    ['Packing Film', 100, 0, 5, 95, 1.25], ['Delite 500 ml Pouch', 0, 200, 100, 100, 25],
  ]);
  assert.deepEqual(c.days, [{ date: '2026-12-02', used: { 1: 5, 2: 100 } }]);
});
