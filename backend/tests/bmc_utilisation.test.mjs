import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ExcelJS = require('exceljs');
const { buildReceiptDays, figureKey } = require('../dist/lib/bmcReceipts');
const { buildUtilDays, buildUtilWorkbook } = require('../dist/lib/bmcUtilization');

const bmcs = [
  { id: '1', name: 'VETTUKADU', team: 'NKL', cc_code: 12, capacity: 2000 },
  { id: '2', name: 'SOLAKKADU', team: 'NKL', cc_code: 13, capacity: 3000 },
];
const figures = new Map([
  [figureKey('1', '2026-11-01'), { am: 1008, pm: 775, loaded: 0 }],
  [figureKey('2', '2026-11-01'), { am: 1817, pm: 905, loaded: 0 }],
]);

test('utilisation is morning plus evening over capacity, per BMC and for the day', async () => {
  const [day] = buildUtilDays(buildReceiptDays(bmcs, figures, '2026-11-01', '2026-11-01', '2026-11-01'));
  assert.deepEqual(day.rows.map((r) => [r.total, r.util]), [[1783, 89.15], [2722, 90.73]]);
  assert.deepEqual([day.total.capacity, day.total.am, day.total.pm, day.total.total, day.total.util], [5000, 2825, 1680, 4505, 90.1]);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildUtilWorkbook([day], 'x'));
  const ws = wb.getWorksheet('BMC Utilisation');
  assert.equal(ws.getCell('G3').value, 'AM');
  assert.equal(ws.getCell('J4').value, 89.15);
  assert.equal(ws.getCell('I6').value, 4505);
});
