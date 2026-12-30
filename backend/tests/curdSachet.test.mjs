import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';
const req = createRequire(import.meta.url);
const { sachetCalc, sachetRows } = req('../dist/lib/curdSachet.js');
const { NORMS, DEFAULT_NORMS } = req('../dist/lib/normDefs.js');

const N = { sg: 1.043, loss_pct: 2, film_g: { 100: 1.16, 120: 1.226, 500: 2.38 } };
const near = (a, b, d = 0.01) => assert.ok(Math.abs(a - b) <= d, `${a} vs ${b}`);

test('1 Dec sheet (SG 1.043): 7,600 x 100 g + 4,416 x 500 g, milk issued 2,900 L', () => {
  const r = sachetCalc(2900, [{ size_g: 100, nos: 7600, film_kg: 8.99 }, { size_g: 500, nos: 4416, film_kg: 10.72 }], N);
  assert.deepEqual(r.errors, []);
  near(r.total_kg, 2968, 0.001); assert.equal(r.total_nos, 12016);
  near(r.back_kg, 3028.571, 0.01); near(r.back_l, 2903.71, 0.01); near(r.diff_l, -3.71, 0.01); near(r.yield_pct, -0.13, 0.01);
  near(r.lines[0].film_std_kg, 8.816, 0.001); near(r.lines[0].film_loss_pct, 1.94, 0.01);
  near(r.lines[1].film_std_kg, 10.51, 0.01); near(r.lines[1].film_loss_pct, 1.96, 0.01);
});

test('June sheet: 1,280 x 120 g needs 1.57 kg of film at 1.226 g', () => {
  const r = sachetCalc(100, [{ size_g: 120, nos: 1280, film_kg: 1.6 }], N);
  near(r.lines[0].film_std_kg, 1.569, 0.001); near(r.lines[0].kg, 153.6, 0.001);
});

test('the film is below the standard: a negative loss is shown, not hidden', () => {
  const r = sachetCalc(100, [{ size_g: 100, nos: 102144, film_kg: 108.85 }], N);
  assert.ok(r.lines[0].film_loss_pct < 0);
});

test('checks: nothing made, no milk, negative figures, a size twice', () => {
  assert.ok(sachetCalc(100, [], N).errors.includes('Enter the sachets made.'));
  assert.ok(sachetCalc(0, [{ size_g: 100, nos: 10, film_kg: 0 }], N).errors.includes('Enter the curd milk issued.'));
  assert.ok(sachetCalc(100, [{ size_g: 100, nos: -1, film_kg: 0 }], N).errors.length > 0);
  assert.ok(sachetCalc(100, [{ size_g: 100, nos: 5, film_kg: 0 }, { size_g: 100, nos: 5, film_kg: 0 }], N).errors.some((e) => e.includes('twice')));
  assert.ok(sachetCalc(100, [{ size_g: 250, nos: 5, film_kg: 0 }], N).errors.length > 0);
});

test('ledger rows: milk out at the stock average, sachets in with their share, film used per size', () => {
  const r = sachetCalc(1000, [{ size_g: 100, nos: 4000, film_kg: 4.7 }, { size_g: 500, nos: 1200, film_kg: 3 }], N);
  const ids = { milk: 1, sachet: { 100: 11, 120: 12, 500: 13 }, film: { 100: 21, 120: 22, 500: 23 } };
  const milk = { qty_kg: 20860, qty_l: 20000, qty_nos: 0, kg_fat: 300, kg_snf: 2300 };
  const rows = sachetRows('PS-00001', ids, r, milk);
  const by = (p, t) => rows.find((x) => x.product_id === p && x.movement_type === t);
  const out = by(1, 'PACKING_MILK_OUT');
  near(out.qty_l, -1000, 0.001); near(out.qty_kg, -1043, 0.01); near(out.kg_fat, -15, 0.001); near(out.kg_snf, -115, 0.001);
  assert.equal(by(11, 'PACKING_OUTPUT').qty_nos, 4000); near(by(11, 'PACKING_OUTPUT').qty_kg, 400, 0.001);
  assert.equal(by(13, 'PACKING_OUTPUT').qty_nos, 1200);
  // the sachets carry all the fat and SNF of the milk issued, split by weight
  near(by(11, 'PACKING_OUTPUT').kg_fat + by(13, 'PACKING_OUTPUT').kg_fat, 15, 0.002);
  near(by(21, 'CONSUMABLE_USED').qty_kg, -4.7, 0.001); near(by(23, 'CONSUMABLE_USED').qty_kg, -3, 0.001);
  assert.equal(by(22, 'CONSUMABLE_USED'), undefined);
  assert.throws(() => sachetRows('PS-2', ids, r, { ...milk, qty_l: 0 }), /no stock of this curd/);
});

test('the curd norms are listed with the standard values of the sheet', () => {
  assert.equal(DEFAULT_NORMS.curd_sg, 1.043); assert.equal(DEFAULT_NORMS.curd_process_loss_pct, 2);
  assert.equal(DEFAULT_NORMS.curd_film_g_120, 1.226);
  assert.ok(NORMS.filter((n) => n.group === 'Curd sachets').length === 5);
});

test('1 Aug sheet row, figure for figure: 5,360 x 120 g + 3,072 x 500 g, milk issued 2,130 L', () => {
  const r = sachetCalc(2130, [{ size_g: 120, nos: 5360, film_kg: 6.7 }, { size_g: 500, nos: 3072, film_kg: 7.45 }], N);
  assert.deepEqual(r.errors, []);
  near(r.total_kg, 2179.2, 0.001); near(r.back_kg, 2223.67, 0.005); near(r.back_l, 2132.0, 0.005); near(r.diff_l, -2.0, 0.005); near(r.yield_pct, -0.09, 0.005);
  near(r.lines[0].film_std_kg, 6.57, 0.005); near(r.lines[0].film_loss_pct, 1.92, 0.005);
  near(r.lines[1].film_std_kg, 7.31, 0.005); near(r.lines[1].film_loss_pct, 1.86, 0.005);
  near(r.film_std_kg, 13.88, 0.005); near(r.film_loss_pct, 1.89, 0.005);
});

test('sachets can be packed from Sachet Curd Milk or another curd the dairy makes, not from cup curd', () => {
  const { curdMilkSources } = req('../dist/lib/curdSachet.js');
  const p = (id, code, name, extra = {}) => ({ id, code, name, kind: 'milk_variant', is_active: true, ...extra });
  const list = [p(336, 'CURD', 'CURD'), p(167, 'TONED_MILK', 'Toned Milk (Cup Curd)'), p(228, 'SACHET_CURD', 'Sachet Curd Milk'), p(1, 'FCM', 'FCM'), p(2, 'GOOD_CURD', 'Good Curd', { kind: null }), p(3, 'OLD_CURD', 'Old curd', { is_active: false })];
  assert.deepEqual(curdMilkSources(list).map((x) => x.code), ['SACHET_CURD', 'CURD']);
});

test('typing the rounded stock figure packs all of it, anything more is still asked from stock', () => {
  const r = sachetCalc(958.4, [{ size_g: 100, nos: 9796, film_kg: 11.51 }], { sg: 1.043, loss_pct: 2, film_g: { 100: 1.16 } });
  const ids = { milk: 1, sachet: { 100: 11 }, film: { 100: 21 } };
  const stock = { qty_kg: 999.9416, qty_l: 958.3587, qty_nos: 0, kg_fat: 15.013, kg_snf: 115.0704 };
  const out = sachetRows('PS-4', ids, r, stock)[0];
  assert.deepEqual([out.qty_l, out.qty_kg], [-958.359, -999.942]);
  const more = sachetRows('PS-5', ids, { ...r, issued_l: 971 }, stock)[0];
  assert.equal(more.qty_l, -971);
});
