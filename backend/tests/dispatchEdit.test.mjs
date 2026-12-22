import test from 'node:test';
import assert from 'node:assert/strict';
import dispatch from '../dist/lib/dispatchEdit.js';
import receipt from '../dist/lib/receiptEntry.js';

const row = (id, bmc, cell, over = {}) => ({
  id, bmc_id: bmc, cell_key: cell, dc_number: '100', advice_no: null, outlet_seal_no: 'S1', cell_seal_no: null,
  valve_seal_no: null, shift: 'MOR', milk_type: 'RCM', quantity_litres: 1000, fat_pct: 4, snf_pct: 8,
  temperature: null, cob: 'Negative', dispatch_time_text: '03:14 PM', dispatch_at: '2026-12-21T09:44:00.000Z',
  client_request_id: null, created_by: 7, ...over,
});
const lines = (raw) => receipt.planReceiptLines(raw).lines;
const cell = (key, litres) => ({ cell_key: key, quantity_litres: litres, fat_pct: 4, snf_pct: 8 });
const run = (existing, raw, header = { dcNumber: '100' }) => dispatch.planDispatchEdit({
  tripId: '5', existing, lines: lines(raw), header, userId: '9', timestamp: (d, t) => `${d} ${t}`,
});

test('moving a compartment drops the old row and keeps the trip history on the new one', () => {
  const out = run([row(1, 1, 'FC'), row(2, 2, 'MC')], [
    { bmc_id: '1', cells: [cell('MC', 900)] },
    { bmc_id: '2', cells: [cell('MC', 500)] },
  ]);
  assert.deepEqual(out.removedIds, [1]);
  assert.equal(out.rows[0].cell_key, 'MC');
  assert.equal(out.rows[0].shift, 'MOR');
  assert.equal(out.rows[0].dispatch_at, '2026-12-21T09:44:00.000Z');
  assert.equal(out.rows[1].created_by, 7);
});

test('untouched header values stay per BMC; a typed one applies to every row', () => {
  const existing = [row(1, 1, 'FC'), row(2, 2, 'MC', { outlet_seal_no: 'S2' })];
  const raw = [{ bmc_id: '1', cells: [cell('FC', 1)] }, { bmc_id: '2', cells: [cell('MC', 1)] }];
  assert.deepEqual(run(existing, raw).rows.map((r) => r.outlet_seal_no), ['S1', 'S2']);
  assert.deepEqual(run(existing, raw, { dcNumber: '100', outletSealNo: 'S9' }).rows.map((r) => r.outlet_seal_no), ['S9', 'S9']);
});

test('a new DC number replaces the old rows; a new date re-stamps the dispatch', () => {
  const out = run([row(1, 1, 'FC')], [{ bmc_id: '1', cells: [cell('FC', 1000)] }], { dcNumber: '200', dispatchDate: '2026-12-20' });
  assert.deepEqual(out.removedIds, [1]);
  assert.equal(out.rows[0].dc_number, '200');
  assert.equal(out.rows[0].dispatch_at, '2026-12-20 03:14 PM');
});

test('one BMC may have two lines only under different DC numbers', () => {
  const two = (a, b) => receipt.planReceiptLines([{ bmc_id: '1', dc_number: a, cells: [cell('FC', 1)] }, { bmc_id: '1', dc_number: b, cells: [cell('MC', 1)] }]);
  assert.equal(two('100', '101').error, undefined);
  assert.match(two('100', '100').error, /already on the note/);
});
