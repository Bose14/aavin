import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { BULK_LINES, COLS, buildMilkRec, buildMilkRecWorkbook, parseEntries } from '../dist/lib/milkRec.js';

const tanker = (qty, dest = 'ND') => ({ tanker: 'TN1', inv_no: '1', qty, fat: 4.3, snf: 8.1, dest });
const sale = (l) => ({ pouches: 0, l });
const zero = { l: 0, fat: 0, snf: 0 };
const input = (over = {}) => ({
  date: '2026-12-24', union: 'NAMAKKAL',
  receipts: [tanker(12774), tanker(19204)], despatch: [tanker(15190, 'SNR')], direct: [tanker(17782, 'SNR')],
  dmr_qty: 49760, bmc_cb: 55000,
  bulk: BULK_LINES.map((_, n) => ({ opening: n === 0 ? 1000 : 0, closing: n === 0 ? 500 : 0, counted: null })),
  packed: { DELITE_500: { opening: 100, closing: 60 } },
  sales: { DELITE_500: { morning: sale(6036), evening: sale(11825.5) } },
  account: { DLT: { silo_ob: 19030, to_curd: 0, leaky: 1220, returned: 0 }, FCM: { silo_ob: 0, to_curd: 0, leaky: 0, returned: 0 }, STD: { silo_ob: 0, to_curd: 0, leaky: 0, returned: 0 } },
  entries: { tanks: {}, waiting: [], curd_100: 0, curd_500: 0, to_nd: 0, to_snr: 0 },
  used: { curd: 0, khoa: 0, cup_curd: 0 }, curd_kg: 103, butter_kg: 40, smp_kg: 525,
  separation: { milk: { l: 23500, fat: 4.37, snf: 8.11 }, cream: { l: 2550, fat: 40, snf: 5.07 }, skim: { l: 21654, fat: 0.02, snf: 8.45 } },
  ...over,
});
const v = (r, at) => r.cells[at]?.v;

test('the columns run A to AF', () => {
  assert.equal(COLS.length, 32);
  assert.deepEqual([COLS[25], COLS[26], COLS[31]], ['Z', 'AA', 'AF']);
});

test('summary, sales and separation follow the sheet', () => {
  const r = buildMilkRec(input());
  assert.equal(v(r, 'I17'), 31978);
  assert.equal(v(r, 'B5'), 1050); // silo 1000 + 100 pouches of 500 ml
  assert.equal(v(r, 'B7'), 33028);
  assert.equal(v(r, 'B10'), 15190);
  assert.equal(v(r, 'S6'), 503);
  assert.equal(v(r, 'T6'), 985);
  assert.equal(v(r, 'Y6'), 17861.5);
  assert.equal(v(r, 'B12'), 17861.5);
  assert.equal(v(r, 'AE30'), 1026.95);
  assert.equal(v(r, 'AB35'), 704);
  assert.equal(v(r, 'AE35'), -2.62);
});

test('gain or loss is shown only against a physical count', () => {
  assert.equal(v(buildMilkRec(input()), 'E22'), undefined);
  const counted = input();
  counted.bulk[0].counted = 600;
  const r = buildMilkRec(counted);
  assert.equal(r.counted, true);
  assert.equal(v(r, 'B22'), 600);
  assert.equal(v(r, 'E22'), Math.round((v(r, 'B19') + v(r, 'B21') - v(r, 'B7')) * 1000) / 1000);
});

test('direct despatch and the DMR difference sit at the foot', () => {
  const r = buildMilkRec(input());
  const at = Object.keys(r.cells).find((k) => r.cells[k].v === 'DIFF').slice(1);
  assert.equal(v(r, `D${at}`), 0); // 17782 direct + 31978 received - 49760 on the invoices
});

test('more than eleven tankers push the lower rows down without overwriting them', () => {
  const r = buildMilkRec(input({ receipts: Array.from({ length: 14 }, () => tanker(1000)) }));
  assert.equal(v(r, 'I20'), 14000);
  assert.equal(v(r, 'F19'), 14);
  assert.equal(r.cells.B6.f, 'I20');
  assert.equal(v(r, 'A20'), 'Products - KHOA');
});

test('the workbook keeps the cells and formulas', async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildMilkRecWorkbook(buildMilkRec(input())));
  const ws = wb.worksheets[0];
  assert.equal(ws.name, '24-12-2026');
  assert.equal(ws.getCell('A1').value, 'NAMAKKAL UNION MILK DETAILS & DISPOSAL ACCOUNT');
  assert.equal(ws.getCell('B7').value.formula, 'B5+B6');
  assert.equal(ws.getCell('B7').value.result, 33028);
});

test('tank opening stock and leaked milk go into the disposal account', () => {
  const r = buildMilkRec(input());
  assert.equal(v(r, 'AB7'), 19030);
  assert.equal(v(r, 'AB14'), 1220);
  assert.equal(r.cells.AB16.f, 'AB13+AB14+AB15');
});

test('the typed tanks, waiting tankers and curd pouches fill their blocks', () => {
  const r = buildMilkRec(input({ curd_kg: 0, entries: {
    tanks: { 'RMST-1': { qty: 5000, type: 'WM' }, CMST: { qty: 290, type: 'CREAM' } }, waiting: [{ tanker: 'TN2', inv_no: '9', qty: 700 }],
    curd_100: 1000, curd_500: 24, to_nd: 100, to_snr: 0,
  } }));
  assert.equal(v(r, 'O6'), 5000);
  assert.equal(v(r, 'O20'), 5290);
  assert.equal(v(r, 'P26'), 700);
  assert.equal(v(r, 'B29'), 290); // CMST line of the stock table
  assert.equal(v(r, 'B31'), 700); // waiting tankers
  assert.equal(v(r, 'U31'), 112);
  assert.equal(v(r, 'V31'), 112);
  assert.equal(v(r, 'B11'), 15290);
});

test('typed entries are cleaned and negatives are refused', () => {
  const e = parseEntries({ tanks: { 'RMST-1': { qty: '10', type: 'WM' }, NOPE: { qty: 5 } }, waiting: [{}, { tanker: 'TN1', qty: '2' }], curd_100: '3' });
  assert.deepEqual(Object.keys(e.tanks), ['RMST-1']);
  assert.equal(e.waiting.length, 1);
  assert.equal(e.curd_100, 3);
  assert.throws(() => parseEntries({ to_nd: -1 }), /negative/);
});

test('the curd back-calculation uses the dairy\'s kg per litre (1.03 as standard)', () => {
  const cell = (r) => Object.entries(r.cells).find(([k, c]) => /^W\d+$/.test(k) && typeof c.f === 'string' && c.f.startsWith('V') && c.f.includes('/'));
  const std = cell(buildMilkRec(input()));
  const own = cell(buildMilkRec(input({ curd_density: 1.05 })));
  assert.equal(std[1].f.split('/')[1], '1.03'); assert.equal(own[1].f.split('/')[1], '1.05');
  assert.equal(own[1].v, Math.round((103 / 1.05) * 1000) / 1000);
});
