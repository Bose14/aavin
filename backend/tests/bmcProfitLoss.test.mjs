import test from 'node:test';
import assert from 'node:assert/strict';

const base = { shift: 'EVE/MOR', route: 'R1', milk_type: 'RCM', team: 'T', dest: '', tanker: 'TN1', date: '2026-12-01' };
const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('BMC profit / loss compares acknowledged invoices only and puts the biggest loss first', async () => {
  const { buildAckDays } = await import('../dist/lib/milkAck.js');
  const { buildProfitLoss, buildProfitLossWorkbook } = await import('../dist/lib/bmcProfitLoss.js');
  const r = buildProfitLoss(buildAckDays([
    { ...base, kind: 'BMC', code: 1, name: 'GAIN', inv_no: '1', qty: 1000, fat: 4, snf: 8, ack: { qty: 1010, fat: 4, snf: 8 } },
    { ...base, kind: 'BMC', code: 2, name: 'LOSE', inv_no: '2', qty: 1000, fat: 4, snf: 8, ack: { qty: 990, fat: 3.9, snf: 8 } },
    { ...base, kind: 'BMC', code: 2, name: 'LOSE', inv_no: '3', qty: 500, fat: 4, snf: 8, ack: null },
    { ...base, kind: 'CC', code: 9, name: 'CC', inv_no: '4', qty: 300, fat: 4, snf: 8, ack: { qty: 300, fat: 4, snf: 8 } },
  ]));
  assert.deepEqual(r.rows.map((x) => [x.name, x.result]), [['LOSE', 'LOSS'], ['GAIN', 'PROFIT']]);
  const [lose] = r.rows;
  assert.equal(lose.inv_qty, 1000);
  assert.equal(lose.pending_qty, 500);
  assert.equal(lose.diff_qty, -10);
  near(lose.inv_fat, 4);
  near(lose.ack_fat, 3.9);
  near(lose.diff_solids_kg, lose.diff_fat_kg + lose.diff_snf_kg);
  assert.equal(r.total.inv_qty, 2000);
  assert.ok((await buildProfitLossWorkbook(r, 'Namakkal', '2026-12-01', '2026-12-10')).length > 0);
});
