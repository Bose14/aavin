import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildStg } = require('../dist/lib/stg.js');
const { solidStg } = require('../dist/lib/stgSolids.js');

const product = (p) => ({ ob_l: 0, wm_l: 0, wm_snf: 8.2, skim_l: 0, smp_kg: 0, cream_l: 0, water_l: 0, filled_l: 0, others: [], ...p });
const sections = buildStg({
  wm: { ob: { l: 1000, fat: 4, snf: 8 }, bmc: { l: 2000, kg: 2055, kg_fat: 80, kg_snf: 164 }, receipts: [], disposals: [] },
  skim: { ob: { l: 0, fat: 0.05, snf: 8 }, receipts: [], despatch: [] },
  cream: { ob: { l: 0, fat: 40 }, disposals: [] },
  sep: { milk_l: 0, cream_l: 0, cream_fat: 0, skim_l: 0, skim_fat: 0, skim_snf: 0 },
  delite: product({ ob_l: 500, wm_l: 300, filled_l: 400 }), fcm: product({}), std: product({}),
  curd: { ob_l: 0, milk_l: 0, milk_fat: 0, milk_snf: 0, skim_l: 0, smp_kg: 0, water_l: 0 },
  delite_curd: [], smp: { ob_kg: 100, received_kg: 0 },
});
const blocks = Object.fromEntries(solidStg(sections).map((b) => [b.key, b]));
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.001, `${a} != ${b}`);

test('Solids STG has the blocks of the statement with the same kg fat, kg SNF and loss', () => {
  assert.deepEqual(solidStg(sections).map((b) => b.key), sections.map((s) => s.key));
  for (const s of sections) {
    const loss = s.disposals.find((x) => x.label === 'Loss/Gain');
    near(blocks[s.key].loss.kg_fat, loss.kg_fat);
    near(blocks[s.key].loss.kg_snf, loss.kg_snf);
  }
});

test('litre fat is litres x fat %, totals add up and empty lines are left out', () => {
  const b = blocks.delite;
  const sale = b.disposals.find((x) => x.label === 'SACHET FILLING/SALE');
  near(sale.ltr_fat, (sale.l * sale.fat) / 100);
  assert.deepEqual(b.receipts.map((x) => x.label), ['WHOLE MILK', 'Total receipt', 'Opening balance', 'Receipt + opening']);
  near(b.ob.kg_fat + b.received.kg_fat, b.receipts.at(-1).kg_fat);
  near(b.disposed.kg_snf + b.cb.kg_snf + 0, b.disposals.find((x) => x.label === 'Disposal + closing').kg_snf);
});

test('loss is in kg only', () => assert.equal(blocks.delite.loss.ltr_snf, null));

test('powders have kg only: no litres and no litre fat', () => {
  assert.equal(blocks.smp.ob.ltr_fat, null);
  assert.ok(blocks.smp.ob.kg_snf > 0);
});
