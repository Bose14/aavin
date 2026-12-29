import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capacityUse, partyAccounts } from '../dist/lib/capacityParty.js';
import { headOf } from '../dist/lib/productRegister.js';

const products = [
  { id: 1, name: 'Cream', unit: 'L', kind: 'ingredient', code: 'CREAM' },
  { id: 2, name: 'Butter', unit: 'KG', kind: 'finished', code: 'BUTTER' },
  { id: 3, name: 'Butter Milk', unit: 'KG', kind: 'finished' },
  { id: 4, name: 'Ghee 500ml', unit: 'Nos', kind: 'finished' },
  { id: 5, name: 'Tin', unit: 'Nos', kind: 'consumable' },
];

test('capacity is per day times the days of the month in the period', () => {
  const rows = capacityUse([{ product_id: 2, name: 'Butter', unit: 'KG', per_day: 100 }],
    [{ product_id: 2, entry_date: '2026-12-02', movement_type: 'CONVERSION_IN', qty_kg: 310, qty_l: null, qty_nos: 0 }, { product_id: 2, entry_date: '2026-12-02', movement_type: 'DISPATCH', qty_kg: -50, qty_l: null, qty_nos: 0 }], '2026-12-01', '2026-12-31');
  assert.equal(rows[0].capacity, 3100);
  assert.equal(rows[0].used_pct, 10);
});

test("other union's account keeps opening, receipt, disposal and closing apart", () => {
  const e = { party: 'Salem', product_id: 2, fat_pct: 80, snf_pct: 0, cancelled: false };
  const [r] = partyAccounts([
    { ...e, entry_date: '2026-03-01', entry_type: 'receipt', qty: 100 },
    { ...e, entry_date: '2026-05-01', entry_type: 'disposal', qty: 30 },
    { ...e, entry_date: '2026-05-02', entry_type: 'receipt', qty: 5, cancelled: true },
  ], products, '2026-04-01', '2027-03-31');
  assert.deepEqual([r.opening, r.received, r.disposed, r.closing, r.closing_fat_kg], [100, 0, 30, 70, 56]);
});

test('the product register names a process entry by its process', () => {
  assert.equal(headOf('CONVERSION_OUT', 'Churning', -1).label, 'To Churning');
  assert.equal(headOf('CONVERSION_IN', 'Churning', 1).label, 'Churning output');
});
