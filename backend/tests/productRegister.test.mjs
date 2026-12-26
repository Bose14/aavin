import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { buildRegisterSheets, headOf, periodStatement, productRegister } from '../dist/lib/productRegister.js';

const row = (entry_date, movement_type, l, fat = 0, snf = 0, doc_id = null, product_id = 1) =>
  ({ product_id, entry_date, movement_type, doc_id, qty_kg: l * 1.03, qty_l: l, qty_nos: 0, kg_fat: fat, kg_snf: snf });
const rows = [
  row('2026-11-30', 'OPENING', 100, 4, 8.5),
  row('2026-12-01', 'BMC_RECEIPT', 1000, 40, 85),
  row('2026-12-01', 'BMC_RECEIPT', -10, -0.4, -0.85),            // a correction stays on its own head
  row('2026-12-01', 'ISSUE_TO_PRODUCTION', -300, -12, -25, 7),
  row('2026-12-02', 'SEPARATION_MILK_OUT', -200, -8, -17),
  row('2026-12-02', 'DAIRY_TRANSFER', -100, -4, -8.5),
  row('2026-12-03', 'PHYSICAL_ADJUSTMENT', -5, -0.2, -0.4),
  row('2026-12-03', 'RETURN_LEAKY_MILK', 2, 0.07, 0.17),
];
const made = new Map([[7, 'Delite Milk']]);

test('every movement lands on one head and each day balances', () => {
  const r = productRegister(rows, 'L', '2026-12-01', '2026-12-04', made);
  assert.deepEqual(r.heads.map((h) => h.label), ['BMC milk', 'Leaky milk return (LKY)', 'To Delite Milk', 'To separation', 'To other dairy']);
  assert.equal(r.days.length, 4);
  assert.equal(r.days[0].opening.qty, 100);
  assert.equal(r.days[0].values['receipt:BMC milk'].qty, 990);
  assert.equal(r.days[0].values['disposal:To Delite Milk'].qty, 300);
  assert.equal(r.days[0].closing.qty, 790);
  assert.equal(r.days[1].opening.qty, 790);
  assert.equal(r.days[2].gain.qty, -5);
  assert.equal(r.days[3].closing.qty, 487);
  const t = r.total;
  for (const k of ['qty', 'fat', 'snf']) assert.ok(Math.abs(t.opening[k] + t.received[k] - t.disposed[k] + t.gain[k] - t.closing[k]) < 0.001, k);
});

test('a later start carries the earlier days into the opening; an opening typed inside the period is not a receipt', () => {
  assert.equal(productRegister(rows, 'L', '2026-12-02', '2026-12-02', made).total.opening.qty, 790);
  const r = productRegister(rows, 'L', '2026-11-29', '2026-11-30', made);
  assert.equal(r.total.received.qty, 0);
  assert.equal(r.total.opening.qty, 100);
  assert.equal(r.total.closing.qty, 100);
});

test('the stock page entry types and unknown types are placed by name', () => {
  assert.equal(headOf('DESPATCH_SNR', undefined, -1).label, 'Despatch: SNR');
  assert.equal(headOf('LAB_SAMPLE_OUT', undefined, -1).key, headOf('LAB_SAMPLE', undefined, -1).key);
  assert.equal(headOf('NEW_THING', undefined, -1).side, 'disposal');
  assert.equal(headOf('NEW_THING', undefined, 1).side, 'receipt');
});

test('the period statement lists only products with stock or movement, and the workbook has quantity, fat and SNF sheets', async () => {
  const s = periodStatement([{ id: 1, name: 'Whole Milk', unit: 'L' }, { id: 2, name: 'Cream', unit: 'L' }], rows, '2026-12-01', '2026-12-31', made);
  assert.deepEqual(s.filter((x) => x.kind === 'product').map((x) => x.particulars), ['Whole Milk (Lit)']);
  assert.equal(s.find((x) => x.particulars === 'Closing stock').amount.qty, 487);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildRegisterSheets('Whole Milk', productRegister(rows, 'L', '2026-12-01', '2026-12-03', made), '2026-12-01', '2026-12-03'));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Quantity', 'Fat KG', 'SNF KG']);
});

test('pouches are counted in Nos and carry no fat or SNF', () => {
  const pouch = [{ product_id: 3, entry_date: '2026-12-01', movement_type: 'PACKING_OUTPUT', doc_id: 1, qty_kg: 102, qty_l: 99, qty_nos: 198, kg_fat: 3.5, kg_snf: 8.6 }];
  const t = productRegister(pouch, 'Nos', '2026-12-01', '2026-12-01', made).total;
  assert.deepEqual(t.closing, { qty: 198, fat: 0, snf: 0 });
});
