import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changes, reversalRows } from '../dist/lib/vehicleTripChange.js';

test('only the changed fields are logged, with the old and the new value', () => {
  assert.deepEqual(changes({ vehicle_no: 'TN28', driver: null, tare_kg: 3200 }, { vehicle_no: 'TN28', driver: 'Ravi', tare_kg: 3250 }), [
    { field: 'driver', from: '-', to: 'Ravi' }, { field: 'tare_kg', from: '3200', to: '3250' }]);
});

test('an edit reverses the net of what the trip posted, also after an earlier edit', () => {
  const row = (nos) => ({ product_id: 5, movement_type: 'DISPATCH', entry_date: '2026-12-30', qty_kg: 0, kg_fat: 0, kg_snf: 0, qty_l: null, qty_nos: nos });
  // loaded 100, changed to 80: the next change takes back 80
  const [r] = reversalRows([row(-100), row(100), row(-80)]);
  assert.equal(r.qty_nos, 80);
  assert.deepEqual(reversalRows([row(-100), row(100)]), []);
});
