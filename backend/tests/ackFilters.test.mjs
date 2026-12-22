import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAckDays, filterAckDays, ackFilterOptions } from '../dist/lib/milkAck.js';

const line = (over) => ({
  date: '2026-12-01', shift: 'MOR', kind: 'BMC', route: 'Ariyur', milk_type: 'RCM', team: '', code: 83, name: 'ARIYUR', dest: 'SNR',
  tanker: 'TN01', inv_no: 'A1', serial: '008081', qty: 1000, fat: 4, snf: 8, ack: { qty: 990, fat: 4, snf: 8 }, block: 'trip-1', ...over,
});
const days = buildAckDays([line({}), line({ name: 'TOLUR', code: 91, inv_no: 'A2', qty: 500 })]);

test('the tanker TOTAL line shows the despatch note serial number', () => {
  const total = days[0].rows.find((r) => r.is_total);
  assert.equal(total.inv_no, '008081');
});

test('filtering keeps matching lines and totals only them', () => {
  const [day] = filterAckDays(days, { name: 'TOLUR' });
  assert.deepEqual(day.rows.map((r) => [r.name, r.qty]), [['TOLUR', 500], ['TOTAL', 500]]);
  assert.equal(day.rows[1].inv_no, '008081');
  assert.deepEqual(filterAckDays(days, { dest: 'ND' }), []);
  assert.deepEqual(ackFilterOptions(days).name, ['ARIYUR', 'TOLUR']);
});
