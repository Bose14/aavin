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

test('Milk ACK carries the mode of milk on the line, its TOTAL, the columns and the filter', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  const { buildAckDays, filterAckDays } = await import('../dist/lib/milkAck.js');
  const { ackSheetTable } = await import('../dist/lib/milkAckData.js');
  const line = (over) => ({ date: '2026-12-24', shift: 'MOR', kind: 'BMC', route: 'R', milk_type: 'RCM', milk_mode: 'Sales', team: '', code: 1, name: 'A', dest: 'SNR', tanker: 'TN1', inv_no: '1', qty: 100, fat: 4, snf: 8, ack: null, ...over });
  const days = buildAckDays([line({}), line({ tanker: 'TN2', milk_mode: 'Own Dairy Use' })]);
  assert.deepEqual(days[0].rows.map((r) => r.milk_mode), ['Sales', 'Sales', 'Own Dairy Use', 'Own Dairy Use']);
  const table = ackSheetTable(days, true);
  const at = table.columns.indexOf('MODE OF MILK');
  assert.equal(table.rows[0][at], 'Sales');
  assert.equal(filterAckDays(days, { milk_mode: 'Sales' })[0].rows.length, 2);
});
