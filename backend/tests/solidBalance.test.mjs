import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { solidBalance, buildSolidBalanceWorkbook } = require('../dist/lib/solidBalance.js');
const { dailyLedger } = require('../dist/lib/mfgClose.js');

const row = (product_id, movement_type, kg, fat, snf, entry_date = '2026-09-01') => ({ product_id, entry_date, movement_type, qty_kg: kg, kg_fat: fat, kg_snf: snf, qty_l: kg / 1.03, qty_nos: 0 });
const products = [{ id: 1, name: 'Whole Milk', kind: 'ingredient' }, { id: 2, name: 'Skim Milk', kind: 'ingredient' }, { id: 3, name: 'Delite 500 ml Pouch', kind: 'finished' }];
const report = () => solidBalance(dailyLedger([
  row(1, 'OPENING', 1000, 40, 80, '2026-08-31'),
  row(1, 'BMC_RECEIPT', 500, 20, 40),
  row(1, 'SEPARATION_MILK_OUT', -200, -8, -16),
  row(2, 'SEPARATION_OUTPUT', 180, 0.1, 15),
  row(2, 'DESPATCH_SNR', -100, -0.05, -8),
  row(1, 'PACKING_MILK_OUT', -300, -12, -24),
  row(3, 'PACKING_OUTPUT', 300, 12, 24),
  row(1, 'RETURN_SACHET_DELITE', 10, 0.35, 0.85),
], '2026-09-01', [1, 2, 3]), products, 0.5);

test('solid balance: sections, loss from internal movements, pouches left out', () => {
  const r = report();
  assert.deepEqual(r.arrivals.map((x) => [x.section, x.label]), [['Opening stock', 'Whole Milk'], ['Receipts', 'BMC milk'], ['Receipts', 'Delite sachet return (Whole Milk)']]);
  assert.deepEqual(r.disposals.map((x) => x.label), ['SNR (Skim Milk)', 'Whole Milk', 'Whole Milk', 'Skim Milk']);
  assert.equal(r.arrival_total.kg_fat, 60.35);
  // only the separation is internal: cream not entered here, so its fat shows as loss
  assert.equal(r.loss_fat, -7.9);
  assert.equal(r.loss_snf, -1);
  assert.equal(r.norm_pct, 0.5);
});

test('solid balance: an opening typed on the day counts as opening stock', () => {
  const r = solidBalance(dailyLedger([row(1, 'OPENING', 1000, 40, 80)], '2026-09-01', [1]), products, 0.5);
  assert.equal(r.arrivals[0].kg, 1000);
  assert.equal(r.loss_fat, 0);
});

test('solid balance workbook has both sides and the loss lines', async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildSolidBalanceWorkbook(report(), '2026-09-01', 'Namakkal'));
  const ws = wb.getWorksheet('TS');
  const text = [];
  ws.eachRow((r) => r.eachCell((c) => text.push(String(c.value))));
  for (const want of ['DAILY MILK SOLID BALANCE - 01/09/2026', 'OPENING STOCK', 'DESPATCH / SALE', 'SNR (Skim Milk)', 'G. TOTAL', 'LOSS / GAIN (kg)']) assert.ok(text.includes(want), want);
});
