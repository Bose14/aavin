import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { STOCK_LINES, measured, merge, buildSolids, buildSolidsWorkbook } = require('../dist/lib/solids.js');

const line = (key) => STOCK_LINES.find((s) => s.key === key);
const close = (a, b, d = 0.001) => assert.ok(Math.abs(a - b) <= d, `${a} != ${b}`);

test('a typed stock is worked out as the sheet of 01-12-2026 does', () => {
  const wm = measured(line('WM'), 65200, 4.406644, 8.129);
  close(wm.kg, 66996.316, 1.5);
  const smp = measured(line('SMP'), 30550, 0.65, 96.18);
  assert.equal(smp.l, 0);
  close(smp.fat, 198.575);
  const dlt = measured(line('DLT'), 26546, 3.5, 8.5);
  close(dlt.kg, 27336.009);
  close(dlt.snf, 2323.561);
});

test('lines are added by name, never by position', () => {
  const x = { l: 10, kg: 10, fat: 1, snf: 1 };
  const out = merge([{ label: 'CBE', ...x }, { label: 'SNR', ...x }, { label: 'CBE', ...x }]);
  assert.deepEqual(out.map((r) => [r.label, r.l]), [['CBE', 20], ['SNR', 10]]);
});

test('gain or loss is outflow less inflow, and needs the closing stock', async () => {
  const wm = measured(line('WM'), 1000, 4, 8);
  const input = { opening: { WM: wm }, closing: { WM: wm }, receipts: [], despatch: [], sales: [], curd: [], others: [] };
  const report = buildSolids(input);
  assert.equal(report.summary.variance.fat, 0);
  assert.ok(report.inflow.some((r) => r.label === 'Whole Milk (WM) - Line 2'));
  assert.ok(!report.inflow.some((r) => r.label === 'Whole Milk (WM) - Line 3'));
  const open = buildSolids({ ...input, closing: null });
  assert.equal(open.summary.variance, null);
  assert.equal(open.summary.fat_pct, null);
  assert.ok((await buildSolidsWorkbook(report, '2026-12-01', '2026-12-01', 'UNION')).length > 1000);
});
