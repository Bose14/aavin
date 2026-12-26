import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stockSections, packLitres, PRODUCT_SECTIONS } from '../dist/lib/stockSections.js';

const products = [
  { id: 1, code: 'DELITE_500', name: 'Delite 500 ml Pouch', unit: 'Nos', kind: 'finished' },
  { id: 2, code: 'CRATE', name: 'Crates', unit: 'Nos', kind: 'consumable' },
  { id: 3, code: 'CREAM', name: 'Cream', unit: 'L', kind: 'ingredient' },
  { id: 4, code: 'SMP', name: 'SMP', unit: 'Kg', kind: 'ingredient' },
];
const move = (o) => ({ id: 1, entry_date: '2026-12-02', doc_type: 'manual', doc_id: null, qty_kg: 0, qty_l: null, qty_nos: 0, kg_fat: 0, kg_snf: 0, note: null, ...o });
const sent = { date: '2026-12-02', destination: 'Salem', product: 'Whole Milk', vehicle: 'TN1', dc_number: '1', litres: 1000, fat_pct: 4, snf_pct: 8, status: 'received', from: 'Dairy' };

test('sales, conversion and receipts each land in their own report once', () => {
  const s = stockSections([
    move({ product_id: 1, movement_type: 'DISPATCH', qty_nos: -100 }),
    move({ product_id: 2, movement_type: 'DISPATCH', qty_nos: -10 }),
    move({ product_id: 3, movement_type: 'CREAM_CONVERSION', qty_l: -50, qty_kg: -49, kg_fat: -20, kg_snf: -2 }),
    move({ id: 9, product_id: 4, movement_type: 'RECEIPT', doc_type: 'conversion_receipt', qty_kg: 500, kg_snf: 480 }),
    move({ id: 10, product_id: 4, movement_type: 'RECEIPT', doc_type: 'conversion_receipt', qty_kg: 5 }),
    move({ id: 11, product_id: 4, movement_type: 'RECEIPT', doc_type: 'conversion_receipt_cancel', doc_id: 10, qty_kg: -5 }),
  ], [{ ...sent, mode: 'Sales' }, { ...sent, mode: 'Conversion' }, { ...sent, mode: 'Own Dairy Use' }, { ...sent, mode: 'Sales', status: 'rejected' }], products);
  assert.equal(s.bulk.length, 1);
  assert.equal(s.conversion.length, 2);
  assert.deepEqual(s.sachet, [{ date: '2026-12-02', product: 'Delite 500 ml Pouch', nos: 100, litres: 50 }]);
  assert.deepEqual(s.receipts.map((r) => [r.qty, r.cancelled]), [[500, false], [5, true]]);
});

test('pouch size comes from the name; product sections pick their own products', () => {
  assert.equal(packLitres('FCM 200 ml Pouch'), 0.2);
  assert.equal(packLitres('Crates'), 0);
  const p = (name, kind = 'finished', code = 'X') => ({ id: 1, code, name, unit: 'Kg', kind });
  assert.ok(PRODUCT_SECTIONS.butter(p('Butter')) && !PRODUCT_SECTIONS.butter(p('Butter Milk')));
  assert.ok(PRODUCT_SECTIONS.cup_curd(p('Toned Milk (Cup Curd)', 'milk_variant', 'TONED_MILK')) && !PRODUCT_SECTIONS.curd(p('Toned Milk (Cup Curd)')));
  assert.ok(PRODUCT_SECTIONS.curd_packing(p('Cup Boards', 'consumable')));
});
