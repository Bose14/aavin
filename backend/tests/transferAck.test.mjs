import test from 'node:test';
import assert from 'node:assert/strict';

const t = (o = {}) => ({
  id: 1, transfer_date: '2026-11-23', sent_at: '2026-11-23T02:00:00.000Z', status: 'received', unit: 'L', product_code: 'SKIM_MILK',
  vehicle_number: 'TN34U7258', dc_number: '190', destination_code: 'SLM', destination_name: 'Salem Union',
  sent_qty: 14905, sent_fat_pct: 0.5, sent_snf_pct: 8.4, received_qty: 14890, received_fat_pct: 0.5, received_snf_pct: 8.4, ...o,
});

test('a CC to CC milk dispatch becomes a Milk ACK line laid out like the printed statement', async () => {
  const { transfersToAckInputs } = await import('../dist/lib/transferAck.js');
  const [r] = transfersToAckInputs([t()]);
  assert.equal(r.kind, 'CC');
  assert.equal(r.route, '');
  assert.equal(r.shift, '');
  assert.equal(r.code, 1);
  assert.equal(r.name, '');
  assert.equal(r.dest, 'SLM');
  assert.equal(r.tanker, 'TN34U7258');
  assert.equal(r.inv_no, '190');
  assert.equal(r.milk_type, 'SSM');
  assert.deepEqual(r.ack, { qty: 14890, fat: 0.5, snf: 8.4 });
});

test('in-transit transfers are not acknowledged, and products counted in kg are left out', async () => {
  const { transfersToAckInputs } = await import('../dist/lib/transferAck.js');
  const rows = transfersToAckInputs([t({ status: 'in_transit', received_qty: null }), t({ unit: 'Kg', product_code: 'BUTTER' })]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ack, null);
});

test('in the statement the CC to CC line follows the routes of its day and has no TOTAL line', async () => {
  const { transfersToAckInputs } = await import('../dist/lib/transferAck.js');
  const { buildAckDays } = await import('../dist/lib/milkAck.js');
  const bmc = { date: '2026-11-23', shift: 'EVE/MOR', kind: 'BMC', route: 'A ROUTE', milk_type: 'RCM', team: 'X', code: 5, name: 'ALPHA', dest: 'NKL', tanker: 'TN1', inv_no: '9', qty: 1000, fat: 4, snf: 8.5, ack: { qty: 995, fat: 4, snf: 8.5 } };
  const cc = transfersToAckInputs([t()])[0];
  const [day] = buildAckDays([bmc, cc]);
  assert.deepEqual(day.rows.map((r) => `${r.kind}|${r.name}`), ['BMC|ALPHA', '|TOTAL', 'CC|']);
  assert.equal(day.rows[2].qty_diff, -15);
});
