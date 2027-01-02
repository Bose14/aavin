import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboard, bucketOf } from '../dist/lib/stockDashboard.js';

const row = (entry_date, movement_type, l, fat = 0, snf = 0) => ({ product_id: 1, entry_date, movement_type, qty_kg: l, kg_fat: fat, kg_snf: snf, qty_l: l, qty_nos: 0 });
const milk = { id: 1, code: 'DELITE', name: 'Delite Milk', unit: 'L', kind: 'milk_variant' };

test('every movement has its column', () => {
  assert.deepEqual(['DISPATCH', 'LOCAL_SALE', 'SALE_OTHER'].map((t) => bucketOf(t, -1, 0)), ['sales', 'sales', 'sales']);
  assert.deepEqual(['DESPATCH_SNR', 'DAIRY_TRANSFER', 'CONVERSION_OUT'].map((t) => bucketOf(t, -1, 0)), ['despatch', 'despatch', 'despatch']);
  assert.deepEqual([bucketOf('PACKING_OUTPUT', 1, 5), bucketOf('PACKING_MILK_OUT', -1, 0), bucketOf('RETURN_RINSE_MILK', 1, 0), bucketOf('BMC_RECEIPT', 1, 0), bucketOf('PHYSICAL_ADJUSTMENT', -1, 0)], ['made', 'used', 'returned', 'received', 'other']);
  assert.deepEqual([bucketOf('SOMETHING_NEW', -1, 0), bucketOf('SOMETHING_NEW', 1, 0)], ['used', 'received']);
});

test('a period: opening, the columns and the closing agree, with solids, and each day has its stock and sales', () => {
  const r = buildDashboard([
    row('2026-12-01', 'PRODUCTION_OUTPUT', 1000, 35, 85), row('2026-12-03', 'DISPATCH', -300, -10.5, -25.5), row('2026-12-03', 'ISSUE_TO_PRODUCTION', -100, -3.5, -8.5),
    row('2026-12-04', 'PHYSICAL_ADJUSTMENT', -5), row('2026-12-04', 'OPENING', 50), row('2026-12-09', 'DISPATCH', -999),
  ], [milk], ['2026-12-02', '2026-12-03', '2026-12-04']);
  const f = r.products[0].figures;
  assert.deepEqual(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.qty])), { opening: 1050, received: 0, made: 0, returned: 0, sales: 300, despatch: 0, used: 100, other: -5, closing: 645 });
  assert.equal(f.opening.qty + f.received.qty + f.made.qty + f.returned.qty - f.sales.qty - f.despatch.qty - f.used.qty + f.other.qty, f.closing.qty);
  assert.deepEqual([f.sales.fat, f.sales.snf, f.closing.fat, f.closing.snf], [10.5, 25.5, 21, 51]);
  assert.deepEqual(r.days.map((d) => [d.stock, d.sales]), [[1000, 0], [600, 300], [645, 0]]);
  assert.deepEqual(r.days.map((d) => d.sold_ts), [0, 36, 0]);
});
