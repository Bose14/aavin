import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

// a small in-memory stand-in for the tables used by the product screen
const db = {
  production_products: [
    { id: 1, dairy_unit_id: '6', code: 'WHOLE_MILK', name: 'Whole Milk', unit: 'L', kind: 'ingredient', sort_order: 1, is_active: true },
    { id: 2, dairy_unit_id: '6', code: 'SKIM_MILK', name: 'Skim Milk', unit: 'L', kind: 'ingredient', sort_order: 2, is_active: true },
    { id: 3, dairy_unit_id: '7', code: 'WHOLE_MILK', name: 'Whole Milk', unit: 'L', kind: 'ingredient', sort_order: 1, is_active: true },
    { id: 4, dairy_unit_id: '6', code: 'CRATE', name: 'Crates', unit: 'Nos', kind: 'consumable', sort_order: 3, is_active: true },
  ],
  dairy_units: [{ id: '6' }, { id: '7' }, { id: '10' }],
  product_templates: [], product_template_ingredients: [], mfg_stock_ledger: [{ id: 1, dairy_unit_id: '6', product_id: 4 }], mfg_audit_log: [],
};
let seq = 100;
const builder = (table) => {
  db[table] ??= [];
  let rows = db[table]; let op = 'select'; let payload = null; let head = false; let sort = null; let upsertKey = null;
  const filters = [];
  const o = {
    select: (_c, opts) => { if (opts?.head) head = true; return o; },
    insert: (p) => { op = 'insert'; payload = p; return o; },
    update: (p) => { op = 'update'; payload = p; return o; },
    delete: () => { op = 'delete'; return o; },
    upsert: (p, opts) => { op = 'upsert'; payload = p; upsertKey = opts?.onConflict; return o; },
    not: (k, _op, v) => { filters.push((r) => (v === null ? r[k] != null : true)); return o; },
    eq: (k, v) => { filters.push((r) => String(r[k]) === String(v)); return o; },
    neq: (k, v) => { filters.push((r) => String(r[k]) !== String(v)); return o; },
    in: (k, v) => { filters.push((r) => v.map(String).includes(String(r[k]))); return o; },
    ilike: (k, v) => { filters.push((r) => String(r[k]).toLowerCase() === String(v).replace(/\\/g, '').toLowerCase()); return o; },
    order: (k, opts) => { sort = { k, desc: opts?.ascending === false }; return o; }, limit: () => o,
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    single: async () => ({ data: run()[0] ?? null, error: null }),
    then: (res) => res(head ? { count: run().length, error: null } : { data: run(), error: null }),
  };
  function run() {
    if (op === 'insert') {
      const list = (Array.isArray(payload) ? payload : [payload]).map((p) => ({ id: ++seq, ...p }));
      db[table].push(...list); return list;
    }
    if (op === 'upsert') {
      const keys = upsertKey.split(',');
      const fresh = (Array.isArray(payload) ? payload : [payload]).filter((p) => !db[table].some((r) => keys.every((k) => String(r[k]) === String(p[k])))).map((p) => ({ id: ++seq, ...p }));
      db[table].push(...fresh); return fresh;
    }
    const hit = rows.filter((r) => filters.every((f) => f(r)));
    if (op === 'update') { hit.forEach((r) => Object.assign(r, payload)); return hit; }
    if (op === 'delete') { db[table] = db[table].filter((r) => !hit.includes(r)); return hit; }
    return sort ? [...hit].sort((a, b) => (Number(a[sort.k]) - Number(b[sort.k])) * (sort.desc ? -1 : 1)) : hit;
  }
  return o;
};
const req = createRequire(import.meta.url);
const sp = fileURLToPath(new URL('../dist/supabase.js', import.meta.url));
req.cache[sp] = { id: sp, filename: sp, loaded: true, exports: { supabase: { from: builder } } };
const store = req('../dist/lib/mfgProductStore.js');

test('codes are made from the name; kind and unit must fit together', () => {
  assert.equal(store.codeFromName('Cup Curd Plus (500 g)'), 'CUP_CURD_PLUS_500_G');
  assert.throws(() => store.assertKindUnit('consumable', 'L'), /not in litres/);
  assert.throws(() => store.assertKindUnit('milk_variant', 'Nos'), /not counted/);
  assert.doesNotThrow(() => store.assertKindUnit('consumable', 'Nos'));
  assert.doesNotThrow(() => store.assertKindUnit('finished', 'Nos'));
});

test('a product is added to the caller\'s own dairy unit only; duplicate names and codes are refused per unit', async () => {
  const r = await store.createProduct('6', '1', 'Bose', { name: 'Paneer', kind: 'finished', unit: 'Nos' });
  const row = db.production_products.find((p) => p.id === r.id);
  assert.equal(row.dairy_unit_id, '6'); assert.equal(row.code, 'PANEER'); assert.equal(row.sort_order, 4);
  await assert.rejects(store.createProduct('6', '1', 'Bose', { name: 'paneer', kind: 'finished', unit: 'Nos' }), /already has a product/);
  await assert.rejects(store.createProduct('6', '1', 'Bose', { name: 'Another', code: 'Whole Milk', kind: 'ingredient', unit: 'L' }), /code WHOLE_MILK/);
  // the product is common: unit 7 already lists it (off), so it is turned on there instead of being added again
  await assert.rejects(store.createProduct('7', '1', 'Bose', { name: 'Paneer', kind: 'finished', unit: 'Nos' }), /turn it on/);
  assert.equal(db.production_products.find((p) => p.dairy_unit_id === '7' && p.code === 'PANEER').is_active, false);
  assert.ok((await store.listProducts('6')).every((p) => p.id !== 3));
});

test('products are common: a new product is on for the adding unit and listed OFF for the others, which can turn it on', async () => {
  const r = await store.createProduct('6', '1', 'Bose', { name: 'Sachet Curd Plus', kind: 'milk_variant', unit: 'L' });
  const mine = db.production_products.find((p) => p.id === r.id);
  assert.equal(mine.is_active, true);
  const copies = db.production_products.filter((p) => p.code === 'SACHET_CURD_PLUS' && p.dairy_unit_id !== '6');
  assert.deepEqual(copies.map((c) => c.dairy_unit_id).sort(), ['10', '7']);
  assert.ok(copies.every((c) => c.is_active === false && c.name === 'Sachet Curd Plus' && c.kind === 'milk_variant'));
  // the other unit sees it in its list, off, and can turn it on for itself only
  const seen = (await store.listProducts('7')).find((p) => p.code === 'SACHET_CURD_PLUS');
  assert.equal(seen.is_active, false);
  await store.updateProduct('7', '1', 'Bose', seen.id, { is_active: true });
  assert.equal(db.production_products.find((p) => p.id === seen.id).is_active, true);
  assert.equal(db.production_products.find((p) => p.dairy_unit_id === '10' && p.code === 'SACHET_CURD_PLUS').is_active, false);
});

test('turning on a milk product in another unit copies the recipe of the unit that has it, matched by code', async () => {
  const w = db.production_products.find((p) => p.dairy_unit_id === '6' && p.code === 'WHOLE_MILK') ?? await (async () => { const r = await store.createProduct('6', '1', 'Bose', { name: 'Whole Milk', kind: 'ingredient', unit: 'L' }); return db.production_products.find((p) => p.id === r.id); })();
  const m = await store.createProduct('6', '1', 'Bose', { name: 'Recipe Curd', kind: 'milk_variant', unit: 'L' });
  await store.saveProductTemplate('6', '1', 'Bose', m.id, { batch_sg: 1.03, target_fat_pct: 3, target_snf_pct: 8.5, allowance_factor: 100.2, ingredients: [{ product_id: w.id, role: 'balancing', qty_uom: 'L', sg_mode: 'formula', snf_mode: 'entered' }] });
  const theirs = (await store.listProducts('7')).find((p) => p.code === 'RECIPE_CURD');
  assert.equal(theirs.has_template, false);
  const r = await store.updateProduct('7', '1', 'Bose', theirs.id, { is_active: true });
  assert.equal(r.template_copied, true);
  const t = await store.getProductTemplate('7', theirs.id);
  assert.equal(t.batch_sg, 1.03);
  const own = db.production_products.find((p) => p.dairy_unit_id === '7' && p.code === 'WHOLE_MILK');
  assert.deepEqual(t.ingredients.map((i) => i.product_id), [own.id]);
});

test('a unit that has never had a product still lists it (off) from the common list', async () => {
  const list = await store.listProducts('10');
  assert.ok(list.length >= 3 && list.every((p) => p.kind));
  assert.ok(list.find((p) => p.code === 'CRATE' && p.is_active === false));
  assert.ok(db.production_products.filter((p) => p.dairy_unit_id === '10').every((p) => p.is_active === false || p.code === 'X'));
});

test('a product of another unit cannot be changed; kind and unit lock once stock is posted', async () => {
  await assert.rejects(store.updateProduct('6', '1', 'Bose', 3, { name: 'Hacked' }), /not found/);
  assert.equal(db.production_products.find((p) => p.id === 3).name, 'Whole Milk');
  await assert.rejects(store.updateProduct('6', '1', 'Bose', 4, { unit: 'Kg' }), /already been posted/);
  await store.updateProduct('6', '1', 'Bose', 1, { kind: 'ingredient', unit: 'Kg' }); // nothing posted yet
  assert.equal(db.production_products.find((p) => p.id === 1).unit, 'Kg');
  await store.updateProduct('6', '1', 'Bose', 1, { unit: 'L' });
  await store.updateProduct('6', '1', 'Bose', 2, { is_active: false });
  assert.equal(db.production_products.find((p) => p.id === 2).is_active, false);
});

test('a milk product template needs one balancing ingredient, from this unit, and its own targets', async () => {
  const milk = await store.createProduct('6', '1', 'Bose', { name: 'Cup Curd Milk', kind: 'milk_variant', unit: 'L' });
  const good = { batch_sg: 1.0298, target_fat_pct: 3.2, target_snf_pct: 8.6, allowance_factor: 100.2, ingredients: [
    { product_id: 1, role: 'balancing', qty_uom: 'L', sg_mode: 'formula', snf_mode: 'entered' },
    { product_id: 2, role: 'free', qty_uom: 'L', sg_mode: 'formula', snf_mode: 'entered' },
  ] };
  await assert.rejects(store.saveProductTemplate('6', '1', 'Bose', milk.id, { ...good, ingredients: [good.ingredients[1]] }), /exactly one balancing/);
  await assert.rejects(store.saveProductTemplate('6', '1', 'Bose', milk.id, { ...good, ingredients: [{ ...good.ingredients[0], product_id: 3 }, good.ingredients[1]] }), /does not belong/);
  await assert.rejects(store.saveProductTemplate('6', '1', 'Bose', milk.id, { ...good, batch_sg: 5 }), /batch SG/);
  await assert.rejects(store.saveProductTemplate('6', '1', 'Bose', 4, good), /Only a milk product/);
  await store.saveProductTemplate('6', '1', 'Bose', milk.id, good);
  const t = await store.getProductTemplate('6', milk.id);
  assert.equal(t.ingredients.length, 2); assert.equal(t.target_fat_pct, 3.2);
  // saving again replaces the ingredients, it does not add to them
  await store.saveProductTemplate('6', '1', 'Bose', milk.id, { ...good, ingredients: [good.ingredients[0]] });
  assert.equal((await store.getProductTemplate('6', milk.id)).ingredients.length, 1);
});

test('an unused product is deleted (with its off copies in other units); a used one, or one that is on elsewhere, is refused', async () => {
  const r = await store.createProduct('6', '1', 'Bose', { name: 'Test Delete Me', kind: 'finished', unit: 'Nos' });
  assert.ok(db.production_products.filter((p) => p.code === 'TEST_DELETE_ME').length >= 2); // here + off copies in the other units
  // another unit has it switched on: refused
  const other = db.production_products.find((p) => p.code === 'TEST_DELETE_ME' && p.dairy_unit_id !== '6');
  other.is_active = true;
  await assert.rejects(store.deleteProduct('6', '1', 'Bose', r.id), /switched on/);
  other.is_active = false;
  // used (stock posted): refused, and nothing is removed
  db.mfg_stock_ledger.push({ id: 99, dairy_unit_id: '6', product_id: r.id });
  await assert.rejects(store.deleteProduct('6', '1', 'Bose', r.id), /has been used/);
  assert.ok(db.production_products.some((p) => p.id === r.id));
  db.mfg_stock_ledger = db.mfg_stock_ledger.filter((l) => l.id !== 99);
  const out = await store.deleteProduct('6', '1', 'Bose', r.id);
  assert.equal(out.deleted, true);
  assert.equal(db.production_products.filter((p) => p.code === 'TEST_DELETE_ME').length, 0);
  // a product of another unit cannot be deleted from this one
  await assert.rejects(store.deleteProduct('6', '1', 'Bose', 3), /not found/i);
});

test('the capacity of a switched-off product can be saved (it used to fail with "Choose the product.")', async () => {
  const cap = req('../dist/lib/capacityPartyStore.js');
  const off = db.production_products.find((p) => p.id === 2); off.is_active = false;
  await cap.saveCapacity('6', '1', 'Bose', 2, { per_day: 5000 });
  assert.equal(db.mfg_capacities.find((c) => c.product_id === 2).per_day, 5000);
  await assert.rejects(cap.saveCapacity('6', '1', 'Bose', 3, { per_day: 1 }), /Choose the product/); // another unit's product
  off.is_active = true;
});
