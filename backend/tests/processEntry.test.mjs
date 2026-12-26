import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildProcess, processLoss, capacityUse, partyAccounts } from '../dist/lib/processEntry.js';
import { headOf } from '../dist/lib/productRegister.js';

const products = [
  { id: 1, name: 'Cream', unit: 'L', kind: 'ingredient', code: 'CREAM' },
  { id: 2, name: 'Butter', unit: 'KG', kind: 'finished', code: 'BUTTER' },
  { id: 3, name: 'Butter Milk', unit: 'KG', kind: 'finished' },
  { id: 4, name: 'Ghee 500ml', unit: 'Nos', kind: 'finished' },
  { id: 5, name: 'Tin', unit: 'Nos', kind: 'consumable' },
];

test('churning takes cream out and brings butter in, with fat and SNF in kg', () => {
  const r = buildProcess('Churning', products, [{ product_id: 1, qty: 100, fat_pct: 40, snf_pct: 5 }], [{ product_id: 2, qty: 45, fat_pct: 82, snf_pct: 2 }]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.ledger[0].movement_type, 'CONVERSION_OUT');
  assert.equal(r.ledger[0].qty_l, -100);
  assert.equal(r.ledger[0].qty_kg, -98.656);
  assert.equal(r.ledger[1].movement_type, 'CONVERSION_IN');
  assert.equal(r.ledger[1].qty_kg, 45);
  assert.equal(r.out_kg_fat, 36.9);
  assert.equal(r.is_packing, false);
});

test('filling tins counts Nos without fat and uses the consumable', () => {
  const r = buildProcess('Ghee tin filling', products, [{ product_id: 2, qty: 10, fat_pct: 99.5, snf_pct: 0 }, { product_id: 5, qty: 20 }], [{ product_id: 4, qty: 20 }]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.is_packing, true);
  assert.equal(r.ledger[1].movement_type, 'CONSUMABLE_USED');
  assert.equal(r.ledger[2].qty_nos, 20);
  assert.equal(r.ledger[2].kg_fat, 0);
});

test('milk and cream are not made here, and missing figures are refused', () => {
  assert.match(buildProcess('X', products, [{ product_id: 2, qty: 1, fat_pct: 1, snf_pct: 1 }], [{ product_id: 1, qty: 1, fat_pct: 1, snf_pct: 1 }]).errors[0], /own screen/);
  assert.match(buildProcess('X', products, [{ product_id: 1, qty: 10 }], [{ product_id: 2, qty: 1, fat_pct: 80, snf_pct: 1 }]).errors[0], /fat %/);
  assert.equal(buildProcess('X', products, [], []).errors.length, 2);
});

test('loss per month beside the norm; cancelled and packing entries are left out', () => {
  const e = { entry_date: '2026-12-02', process_id: 7, status: 'posted', is_packing: false, in_kg_fat: 100, in_kg_snf: 10, out_kg_fat: 98, out_kg_snf: 10 };
  const rows = processLoss([e, { ...e, status: 'cancelled' }, { ...e, is_packing: true }], [{ id: 7, name: 'Churning', norm_fat_loss_pct: 1, norm_snf_loss_pct: null }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].loss_fat_pct, 2);
  assert.equal(rows[0].norm_fat, 1);
});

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
