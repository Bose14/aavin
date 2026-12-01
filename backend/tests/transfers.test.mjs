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

test('a transfer sent with compartments takes its totals from them', async () => {
  const { validateTransfer } = await import('../dist/lib/transfers.js');
  const base = { product_id: 3, destination_id: 2, transfer_date: '2026-11-23', vehicle_number: 'tn34 u7258', sent_qty: 1 };
  const ok = validateTransfer({
    ...base, transporter: ' G.S.T Transports ', vehicle_status: 'Approved', top_seal_no: 'spg-1.0322', door_seal_no: '005911', sealed_by: 'Sanjay',
    expected_delivery_at: '2026-11-24T05:00:00.000Z',
    cells: [
      { cell_key: 'FC', quantity_litres: 7400, fat_pct: 0.5, snf_pct: 8.4, cob: 'Negative', temperature: 2.2, mbrt: 'about 6 hours', seal_no: '005939' },
      { cell_key: 'BC', quantity_litres: 7505, snf_pct: 8.4, cob: 'Negative', temperature: 2.4, seal_no: '005940' },
    ],
  });
  assert.equal(ok.error, undefined);
  assert.equal(ok.value.sent_qty, 14905);
  assert.equal(ok.value.sent_snf_pct, 8.4);
  assert.equal(ok.value.sent_fat_pct, 0.5);
  assert.equal(ok.value.cells.length, 2);
  assert.equal(ok.value.cells[0].seal_no, '005939');
  assert.equal(ok.value.transporter, 'G.S.T Transports');
  assert.equal(ok.value.top_seal_no, 'SPG-1.0322');
  assert.equal(ok.value.vehicle_status, 'Approved');
  // fields that were not sent stay out of the object, so an edit does not wipe them
  const plain = validateTransfer({ ...base, sent_qty: 500 });
  assert.equal('cells' in plain.value, false);
  assert.equal('transporter' in plain.value, false);
  assert.match(validateTransfer({ ...base, cells: [] }).error, /at least one compartment/);
  assert.match(validateTransfer({ ...base, cells: [{ cell_key: 'XX', quantity_litres: 5 }] }).error, /Unknown compartment/);
  assert.match(validateTransfer({ ...base, cells: [{ cell_key: 'FC', quantity_litres: 5 }, { cell_key: 'FC', quantity_litres: 6 }] }).error, /twice/);
  assert.match(validateTransfer({ ...base, cells: [{ cell_key: 'FC', quantity_litres: 5, cob: 'Maybe' }] }).error, /COB/);
  assert.match(validateTransfer({ ...base, cells: [{ cell_key: 'FC', quantity_litres: 5 }], vehicle_status: 'Other' }).error, /Approved or Alternate/);
});

test('skim milk can carry 0 % fat, but a negative or missing-number fat is refused', async () => {
  const { validateTransfer } = await import('../dist/lib/transfers.js');
  const base = { product_id: 3, destination_id: 2, transfer_date: '2026-11-23', vehicle_number: 'tn34 u7258' };
  const ok = validateTransfer({ ...base, cells: [{ cell_key: 'FC', quantity_litres: 5000, fat_pct: 0, snf_pct: 8.6 }] });
  assert.equal(ok.error, undefined);
  assert.equal(ok.value.sent_fat_pct, 0);
  assert.equal(validateTransfer({ ...base, sent_qty: 100, sent_fat_pct: 0 }).value.sent_fat_pct, 0);
  assert.match(validateTransfer({ ...base, cells: [{ cell_key: 'FC', quantity_litres: 5, fat_pct: -1 }] }).error, /fat/);
  assert.match(validateTransfer({ ...base, cells: [{ cell_key: 'FC', quantity_litres: 5, fat_pct: 'abc' }] }).error, /fat/);
});
