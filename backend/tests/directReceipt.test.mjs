import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planDirectReceipt } from '../dist/lib/directReceipt.js';

const loadings = [
  { bmc_id: 1, dc_number: 'D1', cell_key: 'FC', quantity_litres: 3000 },
  { bmc_id: 1, dc_number: 'D1', cell_key: 'BC', quantity_litres: 1000 },
  { bmc_id: 2, dc_number: 'D1', cell_key: 'MC', quantity_litres: 500 },
];
const cell = (l, quantity_litres, fat_pct, snf_pct) => ({ ...l, quantity_litres, fat_pct, snf_pct });
const all = [cell(loadings[0], 3000, 4, 8), cell(loadings[1], 1000, 5, 8.4), cell(loadings[2], 490, 4.2, 8.2)];

test('a BMC acknowledgement is the total of its lines, fat and SNF by litres', () => {
  const p = planDirectReceipt(loadings, { status: 'received', cells: all });
  assert.deepEqual(p.acks[0], { bmc_id: '1', dc_number: 'D1', ack_litres: 4000, ack_fat_pct: 4.25, ack_snf_pct: 8.1 });
  assert.equal(p.acks[1].ack_litres, 490);
  assert.equal(p.litres, 4490);
});

test('every loaded line must be filled when accepted; a rejected tanker acknowledges nothing', () => {
  assert.match(planDirectReceipt(loadings, { status: 'received', cells: all.slice(1) }).error, /every line/);
  const r = planDirectReceipt(loadings, { status: 'rejected' });
  assert.deepEqual([r.litres, r.acks.map((a) => a.ack_litres)], [0, [0, 0]]);
});
