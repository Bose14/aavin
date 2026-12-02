import test from 'node:test';
import assert from 'node:assert/strict';

const note = (over = {}) => ({
  dc_number: ' 008081 ',
  tanker_number: 'tn46v6682',
  driver_name: 'Murugan',
  driver_phone: '6380055048',
  dispatch_date: '2026-11-28',
  dispatch_time: '06:30 am',
  entry_date: '2026-11-28',
  entry_time: '09:45 AM',
  outlet_seal_no: 'sl-out-1',
  lines: [
    { bmc_id: 1, advice_no: '01629', cells: [{ cell_key: 'FC', quantity_litres: 5258, fat_pct: 4.1, snf_pct: 8.0, temperature: 4, cob: 'Negative', manhole_seal_no: 'm1', valve_seal_no: 'v1' }] },
    { bmc_id: 2, advice_no: '01661', cells: [
      { cell_key: 'FC', quantity_litres: 1000, fat_pct: 4.5, snf_pct: 8.4 },
      { cell_key: 'MC', quantity_litres: 3705, fat_pct: 4.5, snf_pct: 8.4, cob: 'Positive' },
    ] },
  ],
  ...over,
});

test('a despatch note becomes one DC with a line per BMC', async () => {
  const { planReceipt } = await import('../dist/lib/receiptEntry.js');
  const { error, plan } = planReceipt(note());
  assert.equal(error, undefined);
  assert.equal(plan.dc_number, '008081');
  assert.equal(plan.tanker_number, 'TN46V6682');
  assert.equal(plan.dispatch_time, '06:30 AM');
  assert.equal(plan.total_litres, 9963);
  assert.equal(plan.lines.length, 2);
  assert.equal(plan.lines[0].advice_no, '01629');
  assert.equal(plan.lines[0].loadings[0].manhole_seal_no, 'M1');
  assert.equal(plan.lines[0].loadings[0].cob, 'Negative');
  assert.equal(plan.lines[1].loadings[1].cob, 'Positive');
  assert.equal(plan.lines[1].loadings[0].cob, null);
  // litre-weighted quality over every cell of the note
  assert.equal(plan.weighted_fat, Math.round(((5258 * 4.1 + 1000 * 4.5 + 3705 * 4.5) / 9963) * 100) / 100);
});

test('the required fields of the note are checked', async () => {
  const { planReceipt } = await import('../dist/lib/receiptEntry.js');
  assert.match(planReceipt(note({ dc_number: ' ' })).error, /DC number/);
  assert.match(planReceipt(note({ tanker_number: '' })).error, /Tanker/);
  assert.match(planReceipt(note({ driver_name: '' })).error, /Driver/);
  assert.match(planReceipt(note({ outlet_seal_no: '' })).error, /seal/i);
  assert.match(planReceipt(note({ dispatch_time: '25:99' })).error, /Dispatch time/);
  assert.match(planReceipt(note({ entry_date: '28/11/2026' })).error, /Entry date/);
  assert.match(planReceipt(note({ lines: [] })).error, /BMC line/);
});

test('cells, BMCs and values on the lines are checked', async () => {
  const { planReceipt } = await import('../dist/lib/receiptEntry.js');
  const one = (cells, bmc = 1) => note({ lines: [{ bmc_id: bmc, advice_no: 'A1', cells }] });
  assert.match(planReceipt(one([{ cell_key: 'XX', quantity_litres: 5 }])).error, /unknown cell/);
  assert.match(planReceipt(one([{ cell_key: 'FC', quantity_litres: 0 }])).error, /greater than zero/);
  assert.match(planReceipt(one([{ cell_key: 'FC', quantity_litres: 5 }, { cell_key: 'FC', quantity_litres: 6 }])).error, /twice/);
  assert.match(planReceipt(one([{ cell_key: 'FC', quantity_litres: 5, fat_pct: 40 }])).error, /Fat/);
  assert.match(planReceipt(one([{ cell_key: 'FC', quantity_litres: 5, cob: 'Maybe' }])).error, /COB/);
  assert.match(planReceipt(note({ lines: [
    { bmc_id: 1, cells: [{ cell_key: 'FC', quantity_litres: 5 }] },
    { bmc_id: 1, cells: [{ cell_key: 'MC', quantity_litres: 5 }] },
  ] })).error, /already on the note/);
  assert.match(planReceipt(note({ lines: Array.from({ length: 7 }, (_, i) => ({ bmc_id: i + 1, cells: [{ cell_key: 'FC', quantity_litres: 1 }] })) })).error, /at most 6/);
  assert.match(planReceipt(one([])).error, /at least one cell/);
});

test('time between dispatch and entry is HH.MM', async () => {
  const { receiptTimeDiff } = await import('../dist/lib/receiptEntry.js');
  assert.equal(receiptTimeDiff('2026-11-28', '06:30 AM', '2026-11-28', '09:45 AM'), '03.15');
  assert.equal(receiptTimeDiff('2026-11-28', '11:30 PM', '2026-11-29', '01:10 AM'), '01.40');
  assert.equal(receiptTimeDiff('2026-11-28', '12:15 AM', '2026-11-28', '12:15 PM'), '12.00');
  assert.equal(receiptTimeDiff('2026-11-28', '09:00 AM', '2026-11-28', '08:00 AM'), '00.00');
});

test('dispatch time is optional; vehicle status and delay reason are kept', async () => {
  const { planReceipt } = await import('../dist/lib/receiptEntry.js');
  const { error, plan } = planReceipt(note({ dispatch_time: '', vehicle_status: 'Alternate', delay_reason: ' road block ' }));
  assert.equal(error, undefined);
  assert.equal(plan.dispatch_time, '');
  assert.equal(plan.vehicle_status, 'Alternate');
  assert.equal(plan.delay_reason, 'road block');
  assert.equal(planReceipt(note({ vehicle_status: 'Other' })).plan.vehicle_status, null);
  assert.match(planReceipt(note({ dispatch_time: '9 o clock' })).error, /Dispatch time/);
});

test('a BMC note needs no arrival but must say when it left', async () => {
  const { planReceipt } = await import('../dist/lib/receiptEntry.js');
  const bmc = (over = {}) => note({ entry_date: '', entry_time: '', lines: [note().lines[0]], ...over });
  const ok = planReceipt(bmc(), { arrival: false });
  assert.equal(ok.error, undefined);
  assert.equal(ok.plan.lines.length, 1);
  assert.equal(ok.plan.total_litres, 5258);
  // the gate/admin form still insists on the arrival
  assert.match(planReceipt(bmc()).error, /Entry date/);
  assert.match(planReceipt(bmc({ dispatch_time: '' }), { arrival: false }).error, /Dispatch time/);
});
