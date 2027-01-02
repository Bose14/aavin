import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildStg } = require('../dist/lib/stg.js');
const { buildTs } = require('../dist/lib/tsReport.js');
const { prepBlocks, sepActBlocks } = require('../dist/lib/dayBlocks.js');

const product = (p) => ({ ob_l: 0, wm_l: 0, wm_snf: 8.2, skim_l: 0, smp_kg: 0, cream_l: 0, water_l: 0, filled_l: 0, others: [], ...p });
/** The typed figures of the plant's STG sheet of 01-09-2026. */
const input = {
  wm: {
    ob: { l: 200052, fat: 4.104644171872963, snf: 7.9983986662782325 },
    bmc: { l: 104160, kg: 107010.90499999994, kg_fat: 4383.06, kg_snf: 8583.259000000002 },
    receipts: [], disposals: [],
  },
  skim: { ob: { l: 51847, fat: 0.02977737680222154, snf: 8.192287915995918 }, receipts: [], despatch: [{ label: 'SNR', l: 19844 }] },
  cream: { ob: { l: 1957, fat: 39.76103023070308 }, disposals: [] },
  sep: { milk_l: 21000, cream_l: 2182, cream_fat: 41, skim_l: 18818, skim_fat: 0.03, skim_snf: 8.3 },
  delite: product({ ob_l: 4990.5, wm_l: 17099, wm_snf: 8.18, skim_l: 2850, smp_kg: 78, filled_l: 18980 }),
  fcm: product({ ob_l: 10712, wm_l: 40761, wm_snf: 8.21, smp_kg: 487, cream_l: 2430, filled_l: 42780 }),
  std: product({ ob_l: 3916, wm_l: 24630, wm_snf: 8.2, smp_kg: 107, cream_l: 300, filled_l: 24492 }),
  curd: { ob_l: 0, milk_l: 542, milk_fat: 3.5, milk_snf: 8.5, skim_l: 710, smp_kg: 48, water_l: 0 },
  delite_curd: [{ label: 'DT.MILK(POUCH CURD)', l: 542 }],
  smp: { ob_kg: 3028, received_kg: 0 },
};

const rows = buildTs(buildStg(input), 0.5);
const pick = (half, label, nth = 0) => rows.map((r) => r[half]).filter((x) => x.label === label)[nth];
const near = (actual, expected, what, within = 0.5) => assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual} != ${expected}`);

// the sheet left the curd lines empty: its totals are matched without them
const curd = buildStg(input).find((s) => s.key === 'curd').receipts.find((r) => r.label === 'Total');

test('TS totals and loss/gain match the sheet of 01-09-2026, plus the curd the sheet left out', () => {
  near(pick('left', 'G.TOTAL').l, 377634.5, 'arrival litres');
  near(pick('left', 'G.TOTAL').kg_fat, 14646.666, 'arrival fat');
  // the STG now takes SMP at 96.15 SNF (format of 01-05-2026), not the 96.21 of this older sheet
  near(pick('left', 'G.TOTAL').kg_snf, 34192.798, 'arrival SNF', 2);
  near(pick('right', 'G.TOTAL').l, 376812.5 + curd.l, 'disposal litres');
  near(pick('right', 'G.TOTAL').kg_fat, 14625.166 + curd.kg_fat, 'disposal fat');
  near(pick('right', 'G.TOTAL').kg_snf, 34203.893 + curd.kg_snf, 'disposal SNF', 2);
  near(pick('right', 'LOSS/GAIN').kg_fat, -21.5 + curd.kg_fat, 'loss fat');
  near(pick('right', 'LOSS/GAIN').kg_snf, 11.095 + curd.kg_snf, 'loss SNF', 2);
});

test('TS keeps the sheet lines: despatch and sales', () => {
  near(pick('right', 'SNR-RCM').l, 19844, 'SNR', 0.001);
  near(pick('right', 'DLT MILK').kg, 19544.845, 'Delite sales kg', 0.01);
  assert.equal(pick('left', 'RECEIPTS').kind, 'head');
});

test('TS curd lines: cup curd apart, pouch curd the rest, together the STG curd block', () => {
  near(pick('right', 'DT.MILK(POUCH CURD)').kg_snf, curd.kg_snf, 'all pouch', 0.001);
  const split = buildTs(buildStg(input), 0.5, undefined, { l: 100, kg: 103, kg_fat: 2, kg_snf: 9 });
  const at = (label) => split.map((r) => r.right).find((x) => x.label === label);
  near(at('DT.MILK (CUP CURD)').l, 100, 'cup', 0.001);
  near(at('DT.MILK(POUCH CURD)').kg_fat + at('DT.MILK (CUP CURD)').kg_fat, curd.kg_fat, 'both', 0.001);
});

test('STG: SET CURD block is kept (nil), and whole milk used straight in curd leaves the whole milk block', () => {
  const stg = buildStg({ ...input, curd: { ...input.curd, wm_l: 300 } });
  assert.equal(stg.find((s) => s.key === 'setcurd').disposals[0].l, 0);
  assert.equal(stg.find((s) => s.key === 'wm').disposals.find((x) => x.label === 'TM CURD').l, 300);
});

test('Preparation chart sheet: result, target x 100.2 and difference of the plant sheet', () => {
  const line = (name, l, kg, fat, snf) => ({ name, code: name, l, sg: 1.03, fat, snf, kg, kg_fat: (kg * fat) / 100, kg_snf: (kg * snf) / 100 });
  const [chart, batch] = prepBlocks([{ chart_no: 'PC-1', product: 'Delite', status: 'approved', batch_l: 17700, batch_sg: 1.0298, target_fat: 3.5, target_snf: 8.5, allowance: 100.2,
    lines: [line('Whole Milk', 14630, 15048.561, 4.2375, 8.36), line('SSM', 3050, 3147.899, 0.027, 8.39), line('SMP', null, 31, 0.65, 96.18)] }]);
  near(chart.rows[3].cells[6], 638.744, 'kg fat', 0.01);
  near(chart.rows[3].cells[7], 1551.984, 'kg SNF', 0.01);
  assert.equal(chart.rows[5].cells[2], 'DIFF');
  assert.equal(batch.rows.length, 3);
});

test('Separation ACT sheet: actual whole milk and SSM', () => {
  const sg = (fat, snf) => 1 + (snf - 0.2 * fat - 0.36) / 250;
  const [b] = sepActBlocks([{ no: 'SP-1', status: 'confirmed', milk_l: 28890, milk_fat: 4.2375, milk_snf: 8.21, skim_l: 25790, cream: [{ l: 3100, fat: 41 }] }], sg);
  const value = (label) => b.rows.find((r) => r.cells[0] === label).cells[1];
  near(value('Total Fat (Kg)'), 1254.75, 'fat', 0.01);
  near(value('Actual Whole Milk (Lit)'), 28890.133, 'milk', 0.05);
  near(value('SSM (Lit)'), 25790.133, 'SSM', 0.05);
});

const madeCurd = { ...input.curd, ob_l: 0, milk_l: 406, milk_fat: 3.5, milk_snf: 8.5, skim_l: 530, smp_kg: 36, water_l: 0 };
const curdBlock = (curd) => buildStg({ ...input, curd }).find((x) => x.key === 'curd');
const line = (s, label) => s.disposals.find((x) => x.label === label);

test('STG curd block works the litres of the curd made back from its kg (1.5 / 11.5, SG 1.0434)', () => {
  const total = curdBlock(madeCurd).receipts.find((r) => r.label === 'Total');
  assert.equal(total.l, Math.round((total.kg / 1.0434) * 100) / 100);
});

test('STG curd closing balance is what was not packed or sold: opening + made - disposed', () => {
  const unpacked = curdBlock(madeCurd);
  const made = unpacked.receipts.find((r) => r.label === 'Total').l;
  assert.equal(line(unpacked, 'SACHET FILLING/SALE').l, 0);
  assert.ok(Math.abs(line(unpacked, 'CB').l - made) < 0.001);
  // opening stock packed the same day leaves nothing behind
  const packed = curdBlock({ ...madeCurd, ob_l: 2130, milk_l: 0, skim_l: 0, smp_kg: 0, filled_l: 2130 });
  assert.equal(line(packed, 'CB').l, 0);
  assert.equal(line(packed, 'Loss/Gain').kg_fat, 0);
  const sold = curdBlock({ ...madeCurd, ob_l: 100, filled_l: made, others: [{ label: 'LOCAL SALE', l: 40 }] });
  assert.ok(Math.abs(line(sold, 'CB').l - 60) < 0.001);
});
