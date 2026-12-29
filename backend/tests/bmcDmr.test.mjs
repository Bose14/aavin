import test from 'node:test';
import assert from 'node:assert/strict';

const base = { shift: 'EVE/MOR', route: 'R1', milk_type: 'RCM', team: 'T', dest: '', tanker: 'TN1' };
const near = (a, b, tol = 0.001) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('DMR rolls the Milk Ack rows up per BMC and applies the sheet rules', async () => {
  const { buildAckDays } = await import('../dist/lib/milkAck.js');
  const { buildDmr } = await import('../dist/lib/bmcDmr.js');
  const inputs = [
    { ...base, date: '2026-10-01', kind: 'BMC', code: 1, name: 'B', inv_no: '1', qty: 1000, fat: 4, snf: 8, ack: { qty: 990, fat: 4, snf: 8 } },
    { ...base, date: '2026-10-01', kind: 'BMC', code: 2, name: 'A', inv_no: '2', qty: 1000, fat: 4, snf: 8, ack: { qty: 1000, fat: 4.1, snf: 8 } },
    { ...base, date: '2026-10-02', kind: 'BMC', code: 1, name: 'B', inv_no: '3', qty: 500, fat: 4, snf: 8, ack: null },
    { ...base, date: '2026-10-02', kind: 'CC', route: '', tanker: 'TN2', code: 9, name: 'CCX', inv_no: '4', qty: 300, fat: 4, snf: 8, ack: { qty: 300, fat: 4, snf: 8 } },
  ];
  const collected = [
    { code: 1, name: 'B', qty: 1600, lit_fat: 64, lit_snf: 128 },
    { code: 2, name: 'A', qty: 1000, lit_fat: 40, lit_snf: 80 },
  ];
  const r = buildDmr(buildAckDays(inputs), collected);
  assert.deepEqual(r.rows.map((x) => x.name), ['B', 'A']); // CC left out, sorted by code
  const b = r.rows[0];
  assert.equal(b.qty, 1600); // collected at the BMC, not what was loaded
  assert.equal(b.pending_qty, 500); // loaded, not yet acknowledged
  // DMR at the DC fat of the tankers, whatever the shifts read
  near(b.lit_fat, 64);
  // the tanker lost 10 of 1000 L: the same rate on the 1600 L collected
  near(b.diff_qty, -16);
  near(b.ack_qty, 1584);
  near(b.diff_fat, 1584 * 0.04 - 64);
  near(b.p032_fat, 1600 * 0.00032);
  near(b.total_fat, b.kg30_lit_fat + b.p032_fat);
  near(b.excess_fat, b.diff_fat + b.total_fat);
  near(b.excess_snf, b.diff_snf + b.total_snf);
  near(r.total.qty, 2600);
  near(r.total.excess_fat, r.rows[1].excess_fat + b.excess_fat);
});

test('a BMC with no acknowledged tanker shows its DMR but no difference', async () => {
  const { buildDmr } = await import('../dist/lib/bmcDmr.js');
  const [row] = buildDmr([], [{ code: 1, name: 'B', qty: 1600, lit_fat: 64, lit_snf: 128 }]).rows;
  assert.equal(row.qty, 1600);
  near(row.lit_fat, 64); // from the shifts when no tanker carried it
  assert.equal(row.ack_qty, 0);
  assert.equal(row.excess_fat, 0);
});

test('DMR workbook is built with a title and one line per BMC', async () => {
  const { buildDmr, buildDmrWorkbook } = await import('../dist/lib/bmcDmr.js');
  const { default: ExcelJS } = await import('exceljs');
  const report = buildDmr([], []);
  const buf = await buildDmrWorkbook(report, 'Namakkal', '2026-10-01', '2026-10-10');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.getWorksheet('01-10');
  assert.ok(ws);
  assert.match(String(ws.getCell(1, 1).value), /NAMAKKAL/);
  assert.equal(ws.getCell(5, 2).value, 'Grand Total');
});

test('sheet name is dd-dd within a month and the full dates across months', async () => {
  const { periodSheetName } = await import('../dist/lib/sheetName.js');
  assert.equal(periodSheetName('2026-10-01', '2026-10-10'), '01-10');
  assert.equal(periodSheetName('2026-10-01', '2026-10-31'), '01-31');
  assert.equal(periodSheetName('2026-01-01', '2026-12-31'), '2026-01-01 to 2026-12-31');
});

test('DMR takes every AM and PM of the chosen dates from receipts, not the evening before', async () => {
  const { buildReceiptDays, figureKey } = await import('../dist/lib/bmcReceipts.js');
  const { collectReceipts } = await import('../dist/lib/bmcDmr.js');
  const bmcs = [{ id: '1', name: 'B', team: 'T', cc_code: 7, capacity: 5000 }];
  const figures = new Map([
    [figureKey('1', '2026-09-30'), { am: 90, pm: 70, loaded: 0 }],
    [figureKey('1', '2026-10-01'), { am: 100, pm: 200, loaded: 0 }],
    [figureKey('1', '2026-10-02'), { am: 300, pm: 400, loaded: 0 }],
  ]);
  const days = buildReceiptDays(bmcs, figures, '2026-09-30', '2026-10-01', '2026-10-02');
  const [c] = collectReceipts(days, [
    { code: 7, litres: 100, avg_fat: 4, avg_snf: 8 },
    { code: 7, litres: 300, avg_fat: 5, avg_snf: 8 },
  ]);
  assert.equal(c.qty, 1000); // 100 + 200 + 300 + 400
  near(c.lit_fat, 47.5); // 4.75% litre-weighted
  near(c.lit_snf, 80);
});

test('BMCs are listed in code order, not by name', async () => {
  const { buildDmr } = await import('../dist/lib/bmcDmr.js');
  const at = (code, name) => ({ code, name, qty: 100, lit_fat: 4, lit_snf: 8 });
  const { rows } = buildDmr([], [at(30, 'Alpha'), at(4, 'Zulu'), at(12, 'Mike')]);
  assert.deepEqual(rows.map((r) => r.name), ['Zulu', 'Mike', 'Alpha']);
});
