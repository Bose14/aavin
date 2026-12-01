import test from 'node:test';
import assert from 'node:assert/strict';

const t = (o = {}) => ({
  id: 1, transfer_date: '2026-11-23', sent_at: '2026-11-23T02:00:00.000Z', status: 'received', unit: 'L', product_code: 'SKIM_MILK',
  vehicle_number: 'TN34U7258', dc_number: '190', destination_code: 'SLM', destination_name: 'Salem Union',
  sent_qty: 14905, sent_fat_pct: 0.5, sent_snf_pct: 8.4, received_qty: 14890, received_fat_pct: 0.5, received_snf_pct: 8.4, ...o,
});

test('a CC to CC milk dispatch becomes a Milk ACK line, with the other CC\'s figures as the acknowledgement', async () => {
  const { transfersToAckInputs } = await import('../dist/lib/transferAck.js');
  const [r] = transfersToAckInputs([t()]);
  assert.equal(r.kind, 'CC');
  assert.equal(r.name, 'SALEM UNION (CC TO CC)');
  assert.equal(r.dest, 'SLM');
  assert.equal(r.tanker, 'TN34U7258');
  assert.equal(r.inv_no, '190');
  assert.equal(r.milk_type, 'SSM');
  assert.equal(r.shift, 'MOR');                 // 02:00 UTC = 07:30 IST
  assert.deepEqual(r.ack, { qty: 14890, fat: 0.5, snf: 8.4 });
});

test('in-transit transfers are not acknowledged, and products counted in kg are left out', async () => {
  const { transfersToAckInputs, ackShift } = await import('../dist/lib/transferAck.js');
  const rows = transfersToAckInputs([t({ status: 'in_transit', received_qty: null }), t({ unit: 'Kg', product_code: 'BUTTER' })]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ack, null);
  assert.equal(ackShift('2026-11-23T09:00:00.000Z'), 'EVE'); // 14:30 IST
});
