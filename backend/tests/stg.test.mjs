import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { buildStg } = createRequire(import.meta.url)('../dist/lib/stg.js');

const product = (p) => ({ ob_l: 0, wm_l: 0, wm_snf: 8.2, skim_l: 0, smp_kg: 0, cream_l: 0, water_l: 0, filled_l: 0, others: [], ...p });
/** The typed figures of the plant's STG sheet of 01-09-2026. */
const input = {
  wm: {
    ob: { l: 200052, fat: 4.104644171872963, snf: 7.9983986662782325 },
    bmc: { l: 104160, kg: 107010.90499999994, kg_fat: 4383.06, kg_snf: 8583.259000000002 },
    receipts: [], disposals: [],
  },
  skim: { ob: { l: 51847, fat: 0.02977737680222154, snf: 8.192287915995918 }, receipts: [], despatch: [{ label: 'SNR-SSM', l: 19844 }] },
  cream: { ob: { l: 1957, fat: 39.76103023070308 }, disposals: [] },
  sep: { milk_l: 21000, cream_l: 2182, cream_fat: 41, skim_l: 18818, skim_fat: 0.03, skim_snf: 8.3, adj_fat: 8.5, adj_snf: 3 },
  delite: product({ ob_l: 4990.5, wm_l: 17099, wm_snf: 8.18, skim_l: 2850, smp_kg: 78, filled_l: 18980 }),
  fcm: product({ ob_l: 10712, wm_l: 40761, wm_snf: 8.21, smp_kg: 487, cream_l: 2430, filled_l: 42780 }),
  std: product({ ob_l: 3916, wm_l: 24630, wm_snf: 8.2, smp_kg: 107, cream_l: 300, filled_l: 24492 }),
  curd: { ob_l: 0, milk_l: 542, milk_fat: 3.5, milk_snf: 8.5, skim_l: 710, smp_kg: 48, water_l: 0 },
  delite_curd: [{ label: 'DT.MILK(POUCH CURD)', l: 542 }],
  smp: { ob_kg: 3028, received_kg: 0 },
};

const sections = Object.fromEntries(buildStg(input).map((s) => [s.key, s]));
const row = (key, side, label) => sections[key][side].find((x) => x.label === label);
const near = (actual, expected, what, within = 0.02) => assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual} != ${expected}`);

// closing balance (litres), loss/gain kg fat and kg SNF as the sheet shows them
const SHEET = {
  wm: [200722, 1.751, 167.266], skim: [47261, 0.042, 19.62], cream: [1409, -0.015, -0.003], sep: [0, -4.33, -3.164],
  delite: [5468.5, -1.473, -3.901], fcm: [11432, -4.337, -7.429], std: [4424, -1.423, -8.786], curd: [0, 0, 0],
};

for (const [key, [cb, fat, snf]] of Object.entries(SHEET)) {
  test(`STG ${key}: closing balance and loss/gain match the sheet`, () => {
    near(row(key, 'disposals', 'CB').l, cb, `${key} CB`, 0.001);
    near(row(key, 'disposals', 'Loss/Gain').kg_fat, fat, `${key} fat`);
    near(row(key, 'disposals', 'Loss/Gain').kg_snf, snf, `${key} SNF`);
  });
}

test('STG SMP closing stock in kg', () => near(row('smp', 'disposals', 'CB').kg, 2308, 'SMP CB', 0.001));

test('a day where only one of Delite and STD was made does not use a zero SNF', () => {
  const only = buildStg({ ...input, std: product({ wm_snf: 0 }) }).find((s) => s.key === 'wm');
  assert.equal(only.disposals.find((x) => x.label === 'DLT MILK').snf, 8.18);
});
