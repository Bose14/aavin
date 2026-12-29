import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildStmt, buildStmtWorkbook, STMT_COLUMNS } = require('../dist/lib/stmt.js');
const ExcelJS = require('exceljs');

const m = (code, type, qty, made) => ({ code, type, qty, made });
const issue = (code, made, qty) => m(code, 'ISSUE_TO_PRODUCTION', -qty, made);
/** The entries behind the plant's STMT sheet of 01-09-2026. */
const input = {
  opening: { WHOLE_MILK: 200052, DELITE: 4990, FCM: 10712, STD: 3916, SKIM_MILK: 51847, CREAM: 1957, SMP: 3028 },
  moves: [
    m('WHOLE_MILK', 'BMC_RECEIPT', 104160), m('DELITE', 'PRODUCTION_OUTPUT', 20000), m('FCM', 'PRODUCTION_OUTPUT', 43500),
    m('STD', 'PRODUCTION_OUTPUT', 25000), m('SACHET_CURD', 'PRODUCTION_OUTPUT', 1300),
    m('SKIM_MILK', 'SEPARATION_OUTPUT', 18818), m('CREAM', 'SEPARATION_OUTPUT', 2182),
    m('SKIM_MILK', 'DESPATCH_SNR', -19844), issue('WHOLE_MILK', 'DELITE', 17099), issue('SKIM_MILK', 'DELITE', 2850), issue('SMP', 'DELITE', 78),
    issue('WHOLE_MILK', 'FCM', 40761), issue('CREAM', 'FCM', 2430), issue('SMP', 'FCM', 487),
    issue('WHOLE_MILK', 'STD', 24630), issue('CREAM', 'STD', 300), issue('SMP', 'STD', 107),
    m('WHOLE_MILK', 'SEPARATION_MILK_OUT', -21000),
    m('DELITE', 'PACKING_MILK_OUT', -18980), m('FCM', 'PACKING_MILK_OUT', -42780), m('STD', 'PACKING_MILK_OUT', -24492), m('SACHET_CURD', 'PACKING_MILK_OUT', -1300),
    issue('DELITE', 'SACHET_CURD', 542), issue('SKIM_MILK', 'SACHET_CURD', 710), issue('SMP', 'SACHET_CURD', 48),
  ],
  physical: { WHOLE_MILK: 258060 },
  sep: { milk_l: 21000, fat: 4.1, snf: 8, cream_l: 2182, cream_fat: 41, cream_snf: 5.36, skim_fat: 0.04, skim_snf: 8.3 },
};

const stmt = buildStmt(input);
const at = (label, key, nth = 0) => stmt.rows.filter((r) => r.label === label)[nth].values[STMT_COLUMNS.findIndex((c) => c.key === key)];

test('STMT totals and closing balances match the sheet', () => {
  const sheet = { wm: [304212, 103490, 200722], delite: [24990, 19522, 5468], fcm: [54212, 42780, 11432], std: [28916, 24492, 4424], curd: [1300, 1300, 0], skim: [70665, 23404, 47261], cream: [4139, 2730, 1409], smp: [3028, 720, 2308] };
  for (const [key, [total, used, closing]] of Object.entries(sheet)) {
    assert.deepEqual([at('TOTAL', key), at('TOTAL', key, 1), at('Closing Balance', key)], [total, used, closing], key);
  }
});

test('STMT: lines with no entry are 0, an uncounted product has no difference', () => {
  assert.equal(at('Re-Processing', 'wm'), 0);
  assert.equal(at('To HMST', 'wm'), 0);
  assert.equal(at('difference', 'wm'), -57338);
  assert.equal(at('difference', 'delite'), null);
  assert.equal(stmt.separation.find(([l]) => l === 'SSM (Lts)')[1], 18818);
});

test('STMT workbook keeps the sheet cells and formulas', async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildStmtWorkbook(stmt, '2026-09-01'));
  const ws = wb.getWorksheet('STMT');
  assert.equal(ws.getCell('A13').value, 'TOTAL');
  assert.equal(ws.getCell('B13').value.formula, 'SUM(B3:B12)');
  assert.equal(ws.getCell('B29').value.formula, 'B13-B28');
  assert.equal(ws.getCell('B32').value.formula, 'B29-B31');
  assert.equal(ws.getCell('O16').value.formula, 'O3-O10');
  assert.equal(ws.getCell('A15').value, 'To other Dairies');
});

test('stmt: the report sends its column headings, one for each value in a row', async () => {
  const { STMT_COLUMNS: cols } = require('../dist/lib/stmt.js');
  assert.equal(stmt.rows[0].values.length, cols.length);
  assert.deepEqual(cols.map((c) => c.label).slice(-4), ['Butter Milk', 'R.Con', 'SMP', 'Water']);
});
