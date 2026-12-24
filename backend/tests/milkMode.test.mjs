import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateTransfer } from '../dist/lib/transfers.js';
import { milkMode } from '../dist/lib/common.js';

const body = { product_id: 1, destination_id: 2, transfer_date: '2026-12-24', vehicle_number: 'TN28A1', sent_qty: 100 };

test('mode of milk is one of sales, conversion, own use', () => {
  for (const m of ['sales', 'conversion', 'own_use']) assert.equal(validateTransfer({ ...body, milk_mode: m }).value.milk_mode, m);
  assert.equal(validateTransfer({ ...body, milk_mode: 'gift' }).error, 'Unknown mode of milk.');
  assert.equal(milkMode('gift'), null);
});

test('an edit that does not send the mode keeps what is stored', () => {
  assert.equal('milk_mode' in validateTransfer(body).value, false);
});
