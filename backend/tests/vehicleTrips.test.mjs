import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

// a small in-memory stand-in for the tables used by the product screen
const db = {
  production_products: [
    { id: 1, dairy_unit_id: '6', code: 'CRATE', name: 'Crates', unit: 'Nos', kind: 'consumable', sort_order: 1, is_active: true },
    { id: 2, dairy_unit_id: '6', code: 'GHEE', name: 'Ghee', unit: 'Kg', kind: 'finished', sort_order: 2, is_active: true },
    { id: 3, dairy_unit_id: '6', code: 'WHOLE_MILK', name: 'Whole Milk', unit: 'L', kind: 'ingredient', sort_order: 3, is_active: true },
    { id: 4, dairy_unit_id: '6', code: 'OFF', name: 'Off Product', unit: 'Nos', kind: 'finished', sort_order: 4, is_active: false },
  ],
  mfg_vehicle_trips: [], mfg_vehicle_trip_items: [], mfg_stock_ledger: [], mfg_audit_log: [], mfg_day_close: [], mfg_settings: [{ dairy_unit_id: '6', weighment_tolerance_kg: 5, allow_negative_stock: true }],
};
let seq = 100;
const builder = (table) => {
  let rows = db[table]; let op = 'select'; let payload = null; let head = false; let sort = null; let upsertKey = null;
  const filters = [];
  const o = {
    select: (_c, opts) => { if (opts?.head) head = true; return o; },
    insert: (p) => { op = 'insert'; payload = p; return o; },
    update: (p) => { op = 'update'; payload = p; return o; },
    delete: () => { op = 'delete'; return o; },
    upsert: (p, opts) => { op = 'upsert'; payload = p; upsertKey = opts?.onConflict; return o; },
    not: (k, op2, v) => { filters.push((r) => (v === null ? r[k] != null : op2 === 'in' ? !String(v).replace(/[()]/g, '').split(',').includes(String(r[k])) : true)); return o; },
    gte: (k, v) => { filters.push((r) => String(r[k]) >= String(v)); return o; }, lte: (k, v) => { filters.push((r) => String(r[k]) <= String(v)); return o; },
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
      const list = (Array.isArray(payload) ? payload : [payload]).map((p) => ({ id: ++seq, ...(table === 'mfg_vehicle_trips' ? { stage: 'at_gate', trip_no: `VT-${seq}` } : {}), ...p }));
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

const store = req('../dist/lib/vehicleTripStore.js');
const rules = req('../dist/lib/vehicleTrip.js');
const U = '6';
const trip = (id) => db.mfg_vehicle_trips.find((t) => t.id === id);
const ledger = () => db.mfg_stock_ledger;

test('the first weighment follows the direction: tare first for goods out, gross first for goods bought in', () => {
  assert.equal(rules.firstWeight('dispatch'), 'tare');
  assert.equal(rules.secondWeight('dispatch'), 'gross');
  assert.equal(rules.firstWeight('purchase'), 'gross');
  assert.equal(rules.secondWeight('purchase'), 'tare');
  assert.deepEqual(rules.nextStep('at_gate'), { step: 'first_weight', team: 'gate' });
  assert.deepEqual(rules.nextStep('first_weighed'), { step: 'production', team: 'production' });
  assert.equal(rules.nextStep('out'), null);
  assert.throws(() => rules.netWeight(1000, 1200), /more than the tare/);
});

test('dispatch: entry, tare, loading posts stock out, gross, out; steps cannot be skipped', async () => {
  const { id } = await store.enterVehicle(U, '1', 'Gate', { direction: 'dispatch', vehicle_no: 'tn 52 ab 1234', driver: 'Ravi', driver_phone: '9876543210', party: 'Salem agent' });
  assert.equal(trip(id).vehicle_no, 'TN 52 AB 1234');
  await assert.rejects(store.enterVehicle(U, '1', 'Gate', { direction: 'dispatch', vehicle_no: 'TN 52 AB 1234' }), /already inside/);
  await assert.rejects(store.completeProduction(U, '1', 'P', id, { items: [{ product_id: 2, qty: 10 }] }), /waiting for first weight/);
  await store.recordWeight(U, '1', 'Gate', id, { kg: 3000 });
  assert.equal(trip(id).tare_kg, 3000); assert.equal(trip(id).stage, 'first_weighed');
  await assert.rejects(store.recordWeight(U, '1', 'Gate', id, { kg: 5000 }), /waiting for production/);
  await assert.rejects(store.completeProduction(U, '1', 'P', id, { items: [{ product_id: 3, qty: 10 }] }), /litres/);
  await assert.rejects(store.completeProduction(U, '1', 'P', id, { items: [{ product_id: 4, qty: 10 }] }), /switched off/);
  await assert.rejects(store.completeProduction(U, '1', 'P', id, { items: [{ product_id: 1, qty: 2.5 }] }), /whole Nos/);
  await store.completeProduction(U, '1', 'P', id, { items: [{ product_id: 2, qty: 400 }] });
  assert.equal(trip(id).stage, 'production_done');
  assert.deepEqual(ledger().map((l) => [l.product_id, l.qty_kg, l.qty_nos, l.movement_type]), [[2, -400, 0, 'DISPATCH']]);
  await assert.rejects(store.vehicleOut(U, '1', 'Gate', id), /waiting for second weight/);
  await assert.rejects(store.recordWeight(U, '1', 'Gate', id, { kg: 2900 }), /more than the tare/);
  // net 1000 vs loaded 400 kg is far outside the 5 kg tolerance: a reason is needed
  await assert.rejects(store.recordWeight(U, '1', 'Gate', id, { kg: 4000 }), /Give the reason/);
  await store.recordWeight(U, '1', 'Gate', id, { kg: 4000, reason: 'crates and packing' });
  assert.equal(trip(id).net_kg, 1000); assert.equal(trip(id).gross_kg, 4000);
  await assert.rejects(store.cancelTrip(U, '1', 'Gate', id), /cannot be cancelled/);
  await store.vehicleOut(U, '1', 'Gate', id);
  assert.equal(trip(id).stage, 'out');
  // the vehicle may come again once it is out
  await store.enterVehicle(U, '1', 'Gate', { direction: 'dispatch', vehicle_no: 'TN 52 AB 1234' });
});

test('purchase: gross is weighed first, production receives (stock in), tare second', async () => {
  const { id } = await store.enterVehicle(U, '1', 'Gate', { direction: 'purchase', vehicle_no: 'TN 30 CD 9999', party: 'Supplier' });
  await store.recordWeight(U, '1', 'Gate', id, { kg: 4500 });
  assert.equal(trip(id).gross_kg, 4500); assert.equal(trip(id).tare_kg, undefined);
  const before = ledger().length;
  await store.completeProduction(U, '1', 'P', id, { items: [{ product_id: 2, qty: 1500 }] });
  assert.deepEqual(ledger().slice(before).map((l) => [l.qty_kg, l.movement_type]), [[1500, 'RECEIPT']]);
  await store.recordWeight(U, '1', 'Gate', id, { kg: 3000 });
  assert.equal(trip(id).net_kg, 1500); assert.equal(trip(id).diff_kg, 0);
  await store.vehicleOut(U, '1', 'Gate', id);
  const list = await store.listTrips(U, {});
  assert.equal(list.find((t) => t.id === id).items[0].product, 'Ghee');
  assert.equal((await store.listTrips(U, { open: true })).some((t) => t.id === id), false);
});

test('a vehicle that has not been loaded yet can be cancelled and a bad mobile number is refused', async () => {
  await assert.rejects(store.enterVehicle(U, '1', 'Gate', { direction: 'dispatch', vehicle_no: 'TN 11 XY 1', driver_phone: '12345' }), /10 digits/);
  const { id } = await store.enterVehicle(U, '1', 'Gate', { direction: 'dispatch', vehicle_no: 'TN 11 XY 0001' });
  await store.cancelTrip(U, '1', 'Gate', id);
  assert.equal(trip(id).stage, 'cancelled');
  assert.equal((await store.listTrips('7', {})).length, 0);
});
