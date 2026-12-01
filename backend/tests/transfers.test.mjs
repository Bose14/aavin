import test from 'node:test';
import assert from 'node:assert/strict';

test('a transfer needs product, destination, date, vehicle and quantity', async () => {
  const { validateTransfer } = await import('../dist/lib/transfers.js');
  const ok = validateTransfer({ product_id: 3, destination_id: 2, transfer_date: '2026-12-02', vehicle_number: ' tn30 ab 1234 ', sent_qty: '12000', sent_fat_pct: '4.2', sent_snf_pct: '8.4', seal_number: 'ab1' });
  assert.equal(ok.error, undefined);
  assert.equal(ok.value.vehicle_number, 'TN30 AB 1234');
  assert.equal(ok.value.sent_qty, 12000);
  assert.equal(ok.value.seal_number, 'AB1');
  assert.ok(validateTransfer({ destination_id: 2, transfer_date: '2026-12-02', vehicle_number: 'X', sent_qty: 5 }).error);
  assert.ok(validateTransfer({ product_id: 1, destination_id: 2, transfer_date: '2026-12-02', vehicle_number: 'X', sent_qty: 0 }).error);
  assert.ok(validateTransfer({ product_id: 1, destination_id: 2, transfer_date: '2026-12-02', vehicle_number: 'X', sent_qty: 5, sent_fat_pct: 400 }).error);
});

test('a receipt needs the quantity received unless it was rejected', async () => {
  const { validateReceipt } = await import('../dist/lib/transfers.js');
  assert.ok(validateReceipt({ status: 'received' }).error);
  assert.equal(validateReceipt({ status: 'received', received_qty: 11950 }).value.received_qty, 11950);
  assert.equal(validateReceipt({ status: 'rejected' }).value.received_qty, 0);
  assert.ok(validateReceipt({ received_qty: 5, received_gross_kg: 100, received_tare_kg: 200 }).error);
});

test('variance is sent minus received, with solids when both sides gave them', async () => {
  const { transferVariance } = await import('../dist/lib/transfers.js');
  assert.equal(transferVariance({ sent_qty: 100, received_qty: null }), null);
  const v = transferVariance({ sent_qty: 12000, received_qty: 11940, sent_fat_pct: 4, sent_snf_pct: 8, received_fat_pct: 4, received_snf_pct: null });
  assert.equal(v.qty_diff, 60);
  assert.equal(v.qty_diff_pct, 0.5);
  assert.equal(v.fat_kg_diff, 2.4);
  assert.equal(v.snf_kg_diff, null);
});
