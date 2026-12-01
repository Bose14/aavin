import test from 'node:test';
import assert from 'node:assert/strict';

const row = (o) => ({
  is_total: false, date: '2026-11-23', shift: 'MOR', kind: 'BMC', route: '', milk_type: 'RCM', team: '', code: 12, name: 'ALPHA BMC', dest: 'NKL', tanker: 'TN34U7258', inv_no: '101',
  qty: 5000, fat: 4, snf: 8.5, lit_fat: 0, lit_snf: 0, kg: 5150, sg: 1.03, kg_fat: 206, kg_snf: 437.75,
  acked: true, ack_qty: 4990, ack_fat: 4, ack_snf: 8.5, ack_lit_fat: null, ack_lit_snf: null, ack_kg: 5140, ack_sg: 1.03, ack_kg_fat: 205.6, ack_kg_snf: 436.9,
  qty_diff: -10, diff_fat_kg: -0.4, diff_snf_kg: -0.85, ...o,
});
const days = [
  { date: '2026-11-23', rows: [row({}), row({ inv_no: '102', qty: 3000, kg_fat: 100, kg_snf: 250, acked: false, ack_qty: null, ack_kg_fat: null, ack_kg_snf: null, qty_diff: null }), row({ is_total: true, name: 'TOTAL' })] },
  { date: '2026-11-24', rows: [row({ date: '2026-11-24', code: 7, name: 'BETA BMC', inv_no: '9' })] },
];

test('receipt register lists each invoice line and leaves out daily totals', async () => {
  const { buildReceiptRegister } = await import('../dist/lib/productionReports.js');
  const r = buildReceiptRegister(days);
  assert.equal(r.length, 3);
  assert.equal(r[0].invoice_no, '101');
  assert.equal(r[0].diff_qty, -10);
  assert.equal(r[1].acked, false);
  assert.equal(r[1].ack_qty, null);
});

test('BMC-wise loss compares acknowledged invoices only', async () => {
  const { buildBmcLoss } = await import('../dist/lib/productionReports.js');
  const { rows, total } = buildBmcLoss(days);
  assert.deepEqual(rows.map((x) => x.name), ['BETA BMC', 'ALPHA BMC']); // by code
  const alpha = rows.find((x) => x.name === 'ALPHA BMC');
  assert.equal(alpha.loads, 2);
  assert.equal(alpha.not_acked, 1);
  assert.equal(alpha.inv_qty, 8000);        // sent counts every invoice
  assert.equal(alpha.ack_qty, 4990);
  assert.equal(alpha.diff_qty, -10);        // 4990 - 5000, the unacknowledged 3000 is not a loss
  assert.equal(alpha.diff_qty_pct, -0.2);
  assert.equal(total.loads, 3);
  assert.equal(total.name, 'TOTAL');
});
