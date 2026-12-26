import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { buildStg } = createRequire(import.meta.url)('../dist/lib/stg.js');

const product = (p) => ({ ob_l: 0, wm_l: 0, wm_snf: 8.2, skim_l: 0, smp_kg: 0, cream_l: 0, water_l: 0, filled_l: 0, others: [], ...p });
/** The typed figures of the plant's STG sheet of 01-05-2026. */
const bmcPct = (fat) => (fat * 32736 * 1.0275) / 100;
const input = {
  wm: {
    ob: { l: 40052, fat: 3.8553786445052993, snf: 7.98194440075818 },
    bmc: { l: 32736, kg: 33629.693, kg_fat: bmcPct(3.88884190948644), kg_snf: bmcPct(7.97215564929174) },
    receipts: [], disposals: [],
  },
  skim: { ob: { l: 0, fat: 0.05, snf: 8 }, receipts: [], despatch: [{ label: 'CBE-SSM', l: 14585 }] },
  cream: { ob: { l: 2827, fat: 36.43 }, disposals: [] },
  sep: { milk_l: 16400, cream_l: 1815, cream_fat: 36, skim_l: 14585, skim_fat: 0, skim_snf: 8.15 },
  delite: product({ ob_l: 13490, wm_l: 7259, wm_snf: 8.19, smp_kg: 94, water_l: 680, filled_l: 6850 }),
  fcm: product({ ob_l: 24970, wm_l: 11533, wm_snf: 8.19, smp_kg: 145, cream_l: 875, filled_l: 11350 }),
  std: product({ ob_l: 15460, wm_l: 5371, wm_snf: 8.2, smp_kg: 24, cream_l: 113, filled_l: 6360 }),
  curd: { ob_l: 0, milk_l: 0, milk_fat: 0, milk_snf: 0, skim_l: 0, smp_kg: 0, water_l: 0 },
  delite_curd: [],
  smp: { ob_kg: 7274, received_kg: 0 },
};

const sections = Object.fromEntries(buildStg(input).map((s) => [s.key, s]));
const row = (key, side, label) => sections[key][side].find((x) => x.label === label);
const near = (actual, expected, what, within = 0.02) => assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual} != ${expected}`);

// closing balance (litres), loss/gain kg fat and kg SNF as the sheet shows them; `within` allows for the
// places where the right cell is used instead of the sheet's
const SHEET = {
  wm: [32225, 1.102, 55.37, 1], cream: [3654, -0.537, 0.05, 0.6], sep: [0, -11.897, -16.516, 0.1],
  delite: [14640, -1.179, -1.394, 0.05], fcm: [26120, -2.485, -2.421, 0.05], std: [14600, 0.213, -1.442, 0.2], curd: [0, 0, 0, 0.001],
};

for (const [key, [cb, fat, snf, within]] of Object.entries(SHEET)) {
  test(`STG ${key}: closing balance and loss/gain match the sheet`, () => {
    near(row(key, 'disposals', 'CB').l, cb, `${key} CB`, 0.001);
    near(row(key, 'disposals', 'Loss/Gain').kg_fat, fat, `${key} fat`, within);
    near(row(key, 'disposals', 'Loss/Gain').kg_snf, snf, `${key} SNF`, within);
  });
}

test('STG SMP closing stock in kg', () => near(row('smp', 'disposals', 'CB').kg, 7011, 'SMP CB', 0.001));

test('the Delite and STD rows of whole milk carry their own SNF', () => {
  assert.equal(row('wm', 'disposals', 'DLT MILK').snf, 8.19);
  assert.equal(row('wm', 'disposals', 'STD.Milk').snf, 8.2);
});

test('WMP, butter and butter oil have their own blocks and feed the product blocks', () => {
  const butter = { kg: 100, kg_fat: 82, kg_snf: 1 };
  const out = Object.fromEntries(buildStg({
    ...input,
    fcm: product({ ...input.fcm, solids: { BUTTER: butter } }),
    solids: { BUTTER: { ob: { kg: 500, kg_fat: 410, kg_snf: 5 }, received: { kg: 0, kg_fat: 0, kg_snf: 0 }, used: [{ label: 'FC.MILK', ...butter }] } },
  }).map((s) => [s.key, s]));
  assert.equal(out.butter.disposals.find((x) => x.label === 'CB').kg, 400);
  assert.equal(out.butter.disposals.find((x) => x.label === 'Loss/Gain').kg_fat, 0);
  assert.equal(out.fcm.receipts.find((x) => x.label === 'BUTTER').kg_fat, 82);
  assert.ok(out.wmp && out.oil);
});

test('a dairy with its own STG norms: the standards, the separation adjustment and the BMC density follow them', () => {
  const { DEFAULT_NORMS } = createRequire(import.meta.url)('../dist/lib/normDefs.js');
  const own = buildStg(input, 0.5, { ...DEFAULT_NORMS, stg_sep_adj_fat_kg: 9, stg_sep_adj_snf_kg: 4, stg_bmc_density: 1.03, stg_smp_fat: 1, stg_curd_fat: 4.2 });
  const get = (s, side, label) => s.find((x) => x.key === 'sep')[side].find((x) => x.label.startsWith(label));
  assert.match(get(own, 'receipts', 'WHOLE MILK').label, /\+9 fat, \+4 SNF kg/);
  assert.notEqual(own.find((x) => x.key === 'wm').receipts[0].fat, sections.wm.receipts[0].fat, "BMC's fat % uses the density of the dairy");
  assert.equal(own.find((x) => x.key === 'smp').receipts[0].fat, 1);
  const same = buildStg(input, 0.5, DEFAULT_NORMS);
  assert.deepEqual(same.find((x) => x.key === 'delite').disposals.map((x) => x.kg_fat), sections.delite.disposals.map((x) => x.kg_fat), 'the standard norms give today\'s output');
});
