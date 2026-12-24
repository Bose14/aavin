import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';

const core = async () => await import('../dist/lib/qqReport.js');
const ack = async () => await import('../dist/lib/milkAck.js');
const line = (over) => ({ date: '2026-12-01', shift: 'MOR', kind: 'BMC', route: 'R', milk_type: 'RCM', team: '', code: 1, name: 'MINNAKKAL', dest: 'SNR', tanker: 'TN1', inv_no: '16824', qty: 4158, fat: 4.4, snf: 8.3, ack: { qty: 4117, fat: 4.39, snf: 8.25 }, ...over });

test('Q & Q: one line per BMC with acknowledged minus invoice; no TOTAL or transfer lines', async () => {
  const { buildQqRows, qqTotal } = await core();
  const { buildAckDays } = await ack();
  const rows = buildQqRows(buildAckDays([line({}), line({ code: 2, name: 'E.M.PALAYAM', inv_no: '8148', qty: 2044, ack: { qty: 2035, fat: 4.5, snf: 8.2 } }), line({ kind: 'CC', route: '', code: 3, name: '' })]));
  assert.deepEqual(rows.map((r) => [r.bmc, r.invoice_no, r.diff_qty, r.diff_fat, r.diff_snf]), [['MINNAKKAL', '16824', -41, -0.01, -0.05], ['E.M.PALAYAM', '8148', -9, 0.1, -0.1]]);
  assert.deepEqual(qqTotal(rows), { qty: 6202, ack_qty: 6152, diff_qty: -50 });
});

test('Q & Q workbook: the sheet layout with difference and total formulas', async () => {
  const { buildQqRows, buildQqWorkbook } = await core();
  const { buildAckDays } = await ack();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildQqWorkbook(buildQqRows(buildAckDays([line({})])), 'Namakkal', '2026-12-01'));
  const ws = wb.getWorksheet('1');
  assert.equal(ws.getCell('A1').value, 'NAMAKKAL BMCs - TANKER Milk Quantity and Quality Report');
  assert.equal(ws.getCell('E4').value, 16824);
  assert.equal(ws.getCell('L4').value.formula, 'I4-F4');
  assert.equal(ws.getCell('F5').value.formula, 'SUM(F4:F4)');
});

test('Q & Q: an empty date offers the latest dates that have tankers', async () => {
  const { recentDates } = await core();
  const trips = ['2026-12-21', '2026-12-21', '2026-12-20', '2026-12-18'].map((trip_date) => ({ trip_date }));
  assert.deepEqual(recentDates(trips, 2), ['2026-12-21', '2026-12-20']);
});
