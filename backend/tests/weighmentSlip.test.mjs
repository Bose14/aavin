import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weighmentSlip, shiftOf, typedAt } from '../dist/lib/weighmentSlip.js';

const base = { slip_no: 1, unit_name: 'Namakkal', type: 'DESPATCH', supplier: null, material: 'BUTTER', invoice_no: null, invoice_date: null, arrival_at: null, vehicle_no: 'TN1', driver: null, seal_no: null, fat_pct: null, snf_pct: null, litres: null };

test('a slip works with one weight; net comes with both; dated by the first weighment', () => {
  const tare = { kg: 7660, at: '2026-12-03T02:41:53Z', by: 'A' };
  const one = weighmentSlip({ ...base, tare, gross: null, first: 'tare' });
  assert.deepEqual([one.net_kg, one.shift, one.shift_incharge, one.date], [null, 1, 'A', tare.at]);
  const both = weighmentSlip({ ...base, tare, gross: { kg: 12860, at: '2026-12-03T05:43:39Z', by: 'B' }, first: 'tare' });
  assert.equal(both.net_kg, 5200);
  assert.equal(shiftOf('2026-12-03T09:00:00Z'), 2);
  assert.equal(shiftOf('2026-12-03T18:00:00Z'), 3);
});

test('the typed weighment date (day first) and 12 hour time are read as Indian time', () => {
  assert.equal(typedAt('24/12/2026', '02:14 PM'), '2026-12-24T08:44:00.000Z');
  assert.equal(typedAt('2026-12-24', '12:53 AM'), '2026-12-23T19:23:00.000Z');
  assert.equal(typedAt('24/12/2026', ''), null);
});

test('a slip opens before any weighment, dated by the arrival, with the weights empty', () => {
  const slip = weighmentSlip({ ...base, arrival_at: '2026-12-24', tare: null, gross: null, first: 'gross' });
  assert.deepEqual([slip.date, slip.shift, slip.shift_incharge, slip.gross, slip.tare, slip.net_kg], ['2026-12-24', null, null, null, null, null]);
});
