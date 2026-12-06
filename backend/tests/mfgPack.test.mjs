import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const m = req('../dist/lib/mfgPack.js');

const base = { milk_l: 1000, pack_ml: 500, packed: 1900, burst: 20, spilled_l: 20, film_kg: 3, crates_used: 160, pouches_per_crate: 12, film_std_per_1000: 1.5 };

test('packing: pouches, losses and consumable standards are calculated', () => {
  const c = m.packCalc(base);
  assert.equal(c.expected_pouches, 2000);
  assert.equal(c.unaccounted_l, 1000 - 1920 * 0.5 - 20);   // 20 Lit unaccounted
  assert.equal(c.film_std_kg, 2.88);
  assert.equal(c.film_diff_kg, 0.12);
  assert.equal(c.crates_std, Math.ceil(1900 / 12));
  assert.equal(c.crates_diff, 160 - 159);
});

test('packing: a blank film standard gives no film comparison', () => {
  const c = m.packCalc({ ...base, film_std_per_1000: null });
  assert.equal(c.film_std_kg, null);
  assert.equal(c.film_diff_kg, null);
});

test('packing rows: milk out, pouches in with their share of fat/SNF, consumables out; fat and SNF of milk balance', () => {
  const milk = { qty_kg: 20600, qty_l: 20000, qty_nos: 0, kg_fat: 721, kg_snf: 1751 };
  const { rows, milk_kg } = m.packingRows('PK-00001', base, { milk: 1, pack: 2, film: 3, crate: 4 }, milk);
  assert.equal(milk_kg, 1030);
  const [out, pack, film, crate] = rows;
  assert.equal(out.qty_l, -1000);
  assert.equal(out.kg_fat, -36.05);
  assert.equal(pack.qty_nos, 1900);
  assert.equal(pack.qty_l, 950);
  assert.ok(Math.abs(pack.kg_fat - 36.05 * 0.95) < 0.01);
  assert.equal(film.qty_kg, -3);
  assert.equal(crate.qty_nos, -160);
  assert.throws(() => m.packingRows('x', base, { milk: 1, pack: 2, film: null, crate: null }, { ...milk, qty_l: 0 }), /no stock/);
});

test('dispatch: net weight, difference and tolerance', () => {
  const a = m.dispatchCalc(1000, 0.5, 0.5154, 1200, 700, 2);
  assert.equal(a.expected_kg, 515.4);
  assert.equal(a.net_kg, 500);
  assert.equal(a.diff_kg, -15.4);
  assert.equal(a.beyond, true);
  assert.equal(m.dispatchCalc(1000, 0.5, 0.5154, 1200, 700, null).beyond, false);
  assert.equal(m.dispatchCalc(1000, 0.5, 0.5154, null, null, 2).net_kg, null);
});

test('dispatch rows take pouches out of stock with their share of fat and SNF', () => {
  const [r] = m.dispatchRows('DS-00001', 2, 500, { qty_kg: 1000, qty_l: 970, qty_nos: 2000, kg_fat: 35, kg_snf: 85 });
  assert.equal(r.qty_nos, -500);
  assert.equal(r.qty_kg, -250);
  assert.equal(r.kg_fat, -8.75);
  assert.throws(() => m.dispatchRows('x', 2, 5, { qty_kg: 0, qty_l: 0, qty_nos: 0, kg_fat: 0, kg_snf: 0 }), /no packed pouches/);
});
