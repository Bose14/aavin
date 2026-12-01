import test from 'node:test';
import assert from 'node:assert/strict';

const plan = async (stage_name, changes, stage, trip = {}, stages = []) => {
  const { planCorrection } = await import('../dist/lib/stageCorrection.js');
  return planCorrection({ stage_name, changes, stage, trip, stages });
};

test('gross weight correction updates net weight and re-derives litres', async () => {
  const p = await plan('gross_weight', { gross_weight_kg: 18000 }, { stage_name: 'gross_weight', status: 'done' }, { tare_weight_kg: 8000 });
  assert.equal(p.tripPatch.gross_weight_kg, 18000);
  assert.equal(p.tripPatch.net_weight_kg, 10000);
  assert.ok(p.rederiveLitres && p.refreshAck);
});

test('weights must stay consistent', async () => {
  const p = await plan('tare_weight', { tare_weight_kg: 20000 }, { stage_name: 'tare_weight', status: 'done' }, { gross_weight_kg: 18000 });
  assert.match(p.error, /less than gross/);
  const bad = await plan('gross_weight', { gross_weight_kg: -5 }, { stage_name: 'gross_weight', status: 'done' });
  assert.ok(bad.error);
});

test('QC quality edit updates the trip fat/SNF and refreshes acknowledgements', async () => {
  const stage = { stage_name: 'qc_completed', status: 'done', stage_data: { received_fat_pct: 4.1, received_snf_pct: 8.1 } };
  const p = await plan('qc_completed', { received_quality: [{ qty: 100, fat: 4.2, snf: 8.2 }, { qty: 100, fat: 4.4, snf: 8.4 }] }, stage);
  assert.equal(p.tripPatch.received_fat_pct, 4.3);
  assert.equal(p.tripPatch.received_snf_pct, 8.3);
  assert.equal(p.stageStatus, 'done');
  assert.ok(p.rederiveLitres && p.refreshAck);
  const same = await plan('qc_completed', {}, stage);
  assert.equal(same.tripPatch.received_fat_pct, 4.1); // keeps what was recorded
});

test('QC decision cannot be flipped', async () => {
  const p = await plan('qc_completed', { qc_status: 'rejected', rejection_reason: 'x' }, { stage_name: 'qc_completed', status: 'done' });
  assert.match(p.error, /cannot be changed/);
});

test('unloaded: typed litres are kept, otherwise litres follow weights', async () => {
  const typed = await plan('unloaded', { unloaded_litres: 9000 }, { stage_name: 'unloaded', status: 'done' });
  assert.equal(typed.tripPatch.received_litres, 9000);
  assert.equal(typed.rederiveLitres, false);
  const derived = await plan('unloaded', { silo_or_bay: 'Bay 2' }, { stage_name: 'unloaded', status: 'done' });
  assert.equal(derived.rederiveLitres, true);
});

test('CIP result updates the trip, but not after the tanker has left', async () => {
  const p = await plan('cip_completed', { qc_inspection: 'UNSATISFIED' }, { stage_name: 'cip_completed', status: 'done' });
  assert.equal(p.stageStatus, 'rejected');
  assert.equal(p.tripPatch.cip_status, 'unsatisfied');
  assert.equal(p.tripPatch.status, 'cip_unsatisfied');
  const gone = await plan('cip_completed', { qc_inspection: 'UNSATISFIED' }, { stage_name: 'cip_completed', status: 'done' }, {}, [{ stage_name: 'vehicle_exit', status: 'done' }]);
  assert.match(gone.error, /already left/);
});

test('entry and exit details are copied to the trip', async () => {
  const e = await plan('vehicle_entered', { driver_name: ' Ravi ', seal_number: 'S9', dc_number: 'DC-1' }, { stage_name: 'vehicle_entered', status: 'done' });
  assert.deepEqual(e.tripPatch, { driver_name: 'Ravi' });
  assert.equal(e.loadingPatch.outlet_seal_no, 'S9');
  assert.equal(e.dcNumber, 'DC-1');
  const x = await plan('vehicle_exit', { security_guard: 'Mani' }, { stage_name: 'vehicle_exit', status: 'done' });
  assert.equal(x.tripPatch.security_guard, 'Mani');
});

const entered = { stage_name: 'vehicle_entered', status: 'done' };

test('vehicle entry edits reach the trip and the BMC loading rows', async () => {
  const p = await plan('vehicle_entered', {
    driver_name: ' Murugan ', driver_phone: '98', outlet_seal_no: 'ab12', dc_number: 'DC-9',
    dispatch_date: '2026-12-01', dispatch_time: '10:30 PM', entry_date: '2026-12-02', entry_time: '01:15 AM',
  }, entered, { date: '2026-12-01', dc_number: 'DC-1' });
  assert.equal(p.error, undefined);
  assert.equal(p.tripPatch.driver_name, 'Murugan');
  assert.equal(p.tripPatch.driver_phone, '98');
  assert.equal(p.loadingPatch.outlet_seal_no, 'AB12');
  assert.equal(p.loadingPatch.dispatch_time_text, '10:30 PM');
  assert.equal(p.dcNumber, 'DC-9');
  assert.deepEqual(p.doneAt, { date: '2026-12-02', time: '01:15 AM' });
  assert.equal(p.stageData.seal_number, 'AB12');
});

test('an unchanged DC number is left alone and a changed dispatch date is refused', async () => {
  const same = await plan('vehicle_entered', { dc_number: 'DC-1' }, entered, { date: '2026-12-01', dc_number: 'DC-1' });
  assert.equal(same.dcNumber, undefined);
  const moved = await plan('vehicle_entered', { dispatch_date: '2026-12-05' }, entered, { date: '2026-12-01' });
  assert.match(moved.error, /dispatch date/i);
});

test('vehicle exit edits update the gate pass number and exit moment', async () => {
  const p = await plan('vehicle_exit', { gate_pass_number: '000123', exit_date: '2026-12-02', exit_time: '02:00 PM' }, { stage_name: 'vehicle_exit', status: 'done' });
  assert.equal(p.tripPatch.gate_pass_no, '000123');
  assert.deepEqual(p.doneAt, { date: '2026-12-02', time: '02:00 PM' });
});

test('the date and time typed on any stage form move the stage to that moment', async () => {
  const tare = await plan('tare_weight', { tare_weight_kg: 5000, tare_date: '03/12/2026', tare_time: '09:05 AM' }, { stage_name: 'tare_weight', status: 'done' }, { gross_weight_kg: 18000 });
  assert.deepEqual(tare.doneAt, { date: '2026-12-03', time: '09:05 AM' });
  const qc = await plan('qc_completed', { received_fat_pct: 4.2, received_snf_pct: 8.3, qc_date: '2026-12-03', qc_time: '10:00 PM' }, { stage_name: 'qc_completed', status: 'done' });
  assert.deepEqual(qc.doneAt, { date: '2026-12-03', time: '10:00 PM' });
  const none = await plan('tare_weight', { tare_weight_kg: 5000 }, { stage_name: 'tare_weight', status: 'done' }, { gross_weight_kg: 18000 });
  assert.equal(none.doneAt, undefined);
  const bad = await plan('vehicle_exit', { exit_date: '31/02/2026', exit_time: '01:00 PM' }, { stage_name: 'vehicle_exit', status: 'done' });
  assert.match(bad.error, /date/i);
});

test('gross weight edit carries the corrected dispatch litres, fat and SNF per BMC row', async () => {
  const stage = { stage_name: 'gross_weight', status: 'done' };
  const ok = await plan('gross_weight', {
    gross_weight_kg: 20000,
    quality_breakdown: [{ key: 'FC|7|DC-1', qty: '5000', fat: '4.3', snf: '8.4', temp: '4.5' }, { id: 'x', qty: '1' }],
  }, stage, { tare_weight_kg: 8000 });
  assert.equal(ok.error, undefined);
  assert.deepEqual(ok.dispatchEdits, [{ key: 'FC|7|DC-1', qty: 5000, fat: 4.3, snf: 8.4, temp: 4.5 }]);
  assert.ok(ok.refreshAck);
  const bad = await plan('gross_weight', { gross_weight_kg: 20000, quality_breakdown: [{ key: 'FC|7|DC-1', qty: '0', fat: '4', snf: '8' }] }, stage, { tare_weight_kg: 8000 });
  assert.match(bad.error, /litres/);
  const badFat = await plan('gross_weight', { gross_weight_kg: 20000, quality_breakdown: [{ key: 'FC|7|DC-1', qty: '10', fat: '40', snf: '8' }] }, stage, { tare_weight_kg: 8000 });
  assert.match(badFat.error, /fat/i);
});

test('gross weight correction can also change COB, seals and the advice no of a dispatch row', async () => {
  const { planCorrection } = await import('../dist/lib/stageCorrection.js');
  const stage = { stage_name: 'gross_weight', status: 'done', stage_data: {} };
  const base = { key: 'FC|1|DC1', qty: 1000, fat: 4.2, snf: 8.4 };
  const run = (row) => planCorrection({ stage_name: 'gross_weight', changes: { gross_weight_kg: 2000, quality_breakdown: [row] }, stage, trip: {}, stages: [stage] });
  const ok = run({ ...base, cob: 'Positive', manhole_seal: 'm9', valve_seal: ' v9 ', advice_no: 'a1' });
  assert.equal(ok.error, undefined);
  assert.deepEqual(ok.dispatchEdits[0], { key: 'FC|1|DC1', qty: 1000, fat: 4.2, snf: 8.4, temp: null, cob: 'Positive', manhole_seal: 'M9', valve_seal: 'V9', advice_no: 'A1' });
  const cleared = run({ ...base, cob: '', valve_seal: '' });
  assert.equal(cleared.dispatchEdits[0].cob, null);
  assert.equal(cleared.dispatchEdits[0].valve_seal, null);
  assert.equal('manhole_seal' in cleared.dispatchEdits[0], false);
  assert.match(run({ ...base, cob: 'Maybe' }).error, /COB/);
});
