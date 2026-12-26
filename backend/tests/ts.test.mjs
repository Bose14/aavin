import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildStg } = require('../dist/lib/stg.js');
const { buildTs } = require('../dist/lib/tsReport.js');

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

test('TS totals and loss/gain match the sheet of 01-09-2026', () => {
  near(pick('left', 'G.TOTAL').l, 377634.5, 'arrival litres');
  near(pick('left', 'G.TOTAL').kg_fat, 14646.666, 'arrival fat');
  // the STG now takes SMP at 96.15 SNF (format of 01-05-2026), not the 96.21 of this older sheet
  near(pick('left', 'G.TOTAL').kg_snf, 34192.798, 'arrival SNF', 2);
  near(pick('right', 'G.TOTAL').l, 376812.5, 'disposal litres');
  near(pick('right', 'G.TOTAL').kg_fat, 14625.166, 'disposal fat');
  near(pick('right', 'G.TOTAL').kg_snf, 34203.893, 'disposal SNF', 2);
  near(pick('right', 'LOSS/GAIN').kg_fat, -21.5, 'loss fat');
  near(pick('right', 'LOSS/GAIN').kg_snf, 11.095, 'loss SNF');
});

test('TS keeps the sheet lines: despatch, sales and empty curd lines', () => {
  near(pick('right', 'SNR-RCM').l, 19844, 'SNR', 0.001);
  near(pick('right', 'DLT MILK').kg, 19544.845, 'Delite sales kg', 0.01);
  assert.equal(pick('right', 'DT.MILK(POUCH CURD)').l, 0);
  assert.equal(pick('left', 'RECEIPTS').kind, 'head');
});
