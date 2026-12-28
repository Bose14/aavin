import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ExcelJS = require('exceljs');
const { buildReceiptDays, figureKey } = require('../dist/lib/bmcReceipts');
const { buildUtilDays, buildUtilWorkbook, buildUtilAverages, buildUtilAverageWorkbook } = require('../dist/lib/bmcUtilization');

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

test('monthly and yearly averages are per counted day, and a day without milk for the dairy is left out', async () => {
  const two = new Map([
    [figureKey('1', '2026-10-31'), { am: 500, pm: 500, loaded: 0 }],
    [figureKey('1', '2026-11-01'), { am: 1008, pm: 775, loaded: 0 }],
    [figureKey('2', '2026-11-01'), { am: 1817, pm: 905, loaded: 0 }],
    [figureKey('1', '2026-11-02'), { am: 1000, pm: 217, loaded: 0 }],
  ]);
  const data = buildUtilAverages(buildUtilDays(buildReceiptDays(bmcs, two, '2026-10-31', '2026-10-31', '2026-11-03')));
  assert.deepEqual(data.months, [{ month: '2026-10', days: 1 }, { month: '2026-11', days: 2 }]);
  assert.equal(data.year_days, 3);
  const [first, second] = data.rows;
  assert.deepEqual(first.months, [{ litres: 1000, util: 50 }, { litres: 1500, util: 75 }]);
  assert.deepEqual(first.year, { litres: 1333.33, util: 66.67 });
  assert.deepEqual(second.months, [{ litres: 0, util: 0 }, { litres: 1361, util: 45.37 }], 'no milk on a counted day is zero');
  assert.equal(data.total.year.litres, 2240.67);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildUtilAverageWorkbook(data, 'x'));
  const ws = wb.getWorksheet('Averages');
  assert.equal(ws.getCell('F2').value, 'Oct 2026 (1 days)');
  assert.equal(ws.getCell('I4').value, 75);
  assert.equal(ws.getCell('J4').value, 1333.33);
});
