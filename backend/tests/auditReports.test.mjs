import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { buildAuditWorkbook, despatchAbstract, financialYear, lossAbstract, receiptAbstract, separationAbstract } from '../dist/lib/auditReports.js';

const load = (date, name, qty, extra = {}) => ({ date, name, kind: 'BMC', is_total: false, acked: true, qty, kg: qty * 1.03, kg_fat: qty * 0.04, kg_snf: qty * 0.085, ...extra });
const transfer = (transfer_date, status, received_qty) => ({
  transfer_date, status, unit: 'L', product_code: 'SKIM_MILK', destination_name: 'SNR', sent_qty: 1000, sent_fat_pct: 0.1, sent_snf_pct: 8.5,
  received_qty, received_fat_pct: received_qty == null ? null : 0.1, received_snf_pct: received_qty == null ? null : 8.5,
});

test('a financial year runs April to March and never past today', () => {
  assert.deepEqual(financialYear(2025, '2026-12-26'), { from: '2025-04-01', to: '2026-03-31' });
  assert.deepEqual(financialYear(2026, '2026-12-26'), { from: '2026-04-01', to: '2026-12-26' });
});

test('the receipt abstract adds each BMC by month and leaves out totals, other dairies and unacknowledged loads', () => {
  const r = receiptAbstract([load('2026-11-01', 'A', 100), load('2026-11-02', 'A', 50), load('2026-12-01', 'B', 10),
    load('2026-12-01', 'B', 10, { is_total: true }), load('2026-12-01', 'B', 10, { kind: 'CC' }), load('2026-12-01', 'B', 10, { acked: false })]);
  assert.deepEqual(r.rows.map((x) => [x.month, x.source, x.l]), [['2026-11', 'A', 150], ['2026-12', 'B', 10]]);
  assert.equal(r.total.l, 160);
});

test('milk to cream adds confirmed separations only', () => {
  const s = { entry_date: '2026-12-09', status: 'confirmed', milk_l: 1000, milk_kg_fat: 40, milk_kg_snf: 85, cream_l: 100, cream_kg_fat: 38, cream_kg_snf: 6, skim_l: 900, skim_kg_fat: 2, skim_kg_snf: 79 };
  const r = separationAbstract([s, { ...s, status: 'open' }]);
  assert.equal(r.rows.length, 1);
  assert.equal(r.total.milk.l, 1000);
  assert.equal(r.total.fat_in_skim_pct, 5);
});

test('despatch difference counts acknowledged loads only; pending and rejected are shown apart', async () => {
  const d = despatchAbstract([transfer('2026-12-01', 'received', 990), transfer('2026-12-02', 'in_transit', null), transfer('2026-12-03', 'rejected', 0)]);
  assert.equal(d.total.loads, 3);
  assert.equal(d.total.sent.l, 3000);
  assert.equal(d.total.acked_loads, 1);
  assert.equal(d.total.difference.l, -10);
  assert.equal(d.total.pending_loads, 1);
  assert.equal(d.total.rejected_loads, 1);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildAuditWorkbook({ from: '2026-04-01', to: '2026-12-26', receipts: receiptAbstract([]), bmc_loss: lossAbstract([]), separation: separationAbstract([]), despatch: d }, []));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Milk receipt', 'BMC-wise receipt and loss', 'Milk to cream', 'Despatch and acknowledgement', 'Statement']);
});

test('BMC-wise loss is listed by code and compares what was sent with what was acknowledged', () => {
  const l = (code, name, qty, ack_qty, extra = {}) => ({ ...load('2026-12-01', name, qty), code, ack_qty, ack_kg_fat: ack_qty * 0.04, ack_kg_snf: ack_qty * 0.085, ...extra });
  const r = lossAbstract([l(13, 'B', 1000, 990), l(12, 'A', 500, 500), l(13, 'B', 4000, 4000), l(13, 'B', 9, 9, { is_total: true }), l(13, 'B', 9, null, { acked: false })]);
  assert.deepEqual(r.rows.map((x) => [x.code, x.loads, x.difference.qty, x.pct.qty]), [[12, 1, 0, 0], [13, 2, -10, -0.2]]);
  assert.equal(r.total.sent.qty, 5500);
  assert.equal(r.total.difference.qty, -10);
});
