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
  assert.deepEqual(e.tripPatch, { driver_name: 'Ravi', seal_number: 'S9', dc_number: 'DC-1' });
  const x = await plan('vehicle_exit', { security_guard: 'Mani' }, { stage_name: 'vehicle_exit', status: 'done' });
  assert.equal(x.tripPatch.security_guard, 'Mani');
});
