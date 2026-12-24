import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateReceipt } from '../dist/lib/transfers.js';

const cell = (cell_key, quantity_litres, fat_pct, snf_pct) => ({ cell_key, quantity_litres, fat_pct, snf_pct });

test('compartment-wise receipt: quantity is the total, fat and SNF are litre-weighted', () => {
  const v = validateReceipt({ status: 'received', received_cells: [cell('FC', '3000', '4', '8'), cell('BC', '1000', '5', '8.4')] }).value;
  assert.deepEqual([v.received_qty, v.received_fat_pct, v.received_snf_pct, v.received_cells.length], [4000, 4.25, 8.1, 2]);
});

test('a rejected tanker needs no compartments, an accepted one needs a quantity', () => {
  assert.equal(validateReceipt({ status: 'rejected', received_cells: [] }).value.received_cells, null);
  assert.ok(validateReceipt({ status: 'received', received_cells: [] }).error);
});
