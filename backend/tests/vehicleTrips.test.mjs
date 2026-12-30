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
    { id: 5, dairy_unit_id: '6', code: 'DEL500', name: 'Delite 500 ml Pouch', unit: 'Nos', kind: 'finished', sort_order: 5, is_active: true },
    { id: 6, dairy_unit_id: '6', code: 'DEL200', name: 'Delite 200 ml Pouch', unit: 'Nos', kind: 'finished', sort_order: 6, is_active: true },
    { id: 7, dairy_unit_id: '6', code: 'CURD', name: 'Sachet Curd Milk', unit: 'L', kind: 'milk_variant', sort_order: 7, is_active: true },
  ],
  mfg_pack_templates: [{ dairy_unit_id: '6', pack_product_id: 5, pouches_per_crate: 24 }, { dairy_unit_id: '6', pack_product_id: 6, pouches_per_crate: 60 }],
  v_mfg_stock: [{ dairy_unit_id: '6', product_id: 5, qty_kg: 0, kg_fat: 0, kg_snf: 0, qty_l: 0, qty_nos: 1000 }, { dairy_unit_id: '6', product_id: 7, qty_kg: 2060, kg_fat: 80, kg_snf: 170, qty_l: 2000, qty_nos: 0 }],
  mfg_unit_norms: [], mfg_vehicle_trips: [], mfg_vehicle_trip_items: [], mfg_stock_ledger: [], mfg_audit_log: [], mfg_day_close: [], mfg_settings: [{ dairy_unit_id: '6', weighment_tolerance_kg: 5, allow_negative_stock: true }],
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
    is: (k, v) => { filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return o; },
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
// the slip number function: running number per unit, kept once given
let gatePassSeq = 100;
const rpc = async (name, a) => {
  if (name === 'next_gate_pass_no') { gatePassSeq += 1; return { data: String(gatePassSeq).padStart(6, '0'), error: null }; }
  if (name !== 'mfg_assign_vehicle_ticket') return { data: null, error: { message: 'unknown function' } };
  const t = db.mfg_vehicle_trips.find((r) => String(r.id) === String(a.p_trip));
  if (!t.ticket_no) t.ticket_no = String(Math.max(0, ...db.mfg_vehicle_trips.filter((r) => String(r.dairy_unit_id) === String(a.p_unit)).map((r) => Number(r.ticket_no) || 0)) + 1);
  return { data: t.ticket_no, error: null };
};
req.cache[sp] = { id: sp, filename: sp, loaded: true, exports: { supabase: { from: builder, rpc } } };
const ackStock = fileURLToPath(new URL('../dist/lib/mfgAckStock.js', import.meta.url)); // Whole Milk from Milk ACK is not part of these tests
req.cache[ackStock] = { id: ackStock, filename: ackStock, loaded: true, exports: { syncWholeMilkStock: async () => undefined } };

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
  assert.deepEqual(rules.nextStep('first_weighed'), { step: 'production', team: 'gate' });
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
  // net 1000 vs loaded 400 kg is far off: allowed, the difference is kept (a reason is optional)
  await store.recordWeight(U, '1', 'Gate', id, { kg: 4000, reason: 'crates and packing' });
  assert.equal(trip(id).net_kg, 1000); assert.equal(trip(id).gross_kg, 4000);
  assert.equal(trip(id).ticket_no, undefined, 'no separate slip number: the trip id (VT-…) is the reference');
  await assert.rejects(store.cancelTrip(U, '1', 'Gate', id), /cannot be cancelled/);
  const shaped = async () => (await store.listTrips(U, {})).find((r) => r.id === id);
  assert.deepEqual((await shaped()).next, { step: 'gate_pass', team: 'gate' });
  await assert.rejects(store.vehicleOut(U, '1', 'Gate', id), /waiting for gate pass|Issue the gate pass/);
  const gp = await store.issueGatePass(U, '1', 'Gate', id);
  assert.equal(gp.gate_pass_no, '000101'); assert.equal(trip(id).gate_pass_no, '000101'); assert.deepEqual((await shaped()).next, { step: 'out', team: 'gate' });
  await assert.rejects(store.issueGatePass(U, '1', 'Gate', id), /already issued/);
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
  // the empty vehicle also leaves with a gate pass
  await assert.rejects(store.vehicleOut(U, '1', 'Gate', id), /Issue the gate pass/);
  assert.ok((await store.issueGatePass(U, '1', 'Gate', id)).gate_pass_no);
  await assert.rejects(store.issueGatePass(U, '1', 'Gate', id), /already issued/);
  await store.vehicleOut(U, '1', 'Gate', id);
  // one that went out before purchases had passes can still be given one, and stays out
  trip(id).gate_pass_no = null;
  assert.ok((await store.issueGatePass(U, '1', 'Gate', id)).gate_pass_no);
  assert.equal(trip(id).stage, 'out');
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

test('crates and who weighed are kept; crates alone are enough for a marketing vehicle', async () => {
  const { id } = await store.enterVehicle(U, '1', 'Gate', { direction: 'dispatch', vehicle_no: 'TN 19 AQ 9160', party: 'NAMAKKAL DAY' });
  await store.recordWeight(U, '1', 'Gate', id, { kg: 3895 });
  await assert.rejects(store.completeProduction(U, '1', 'P', id, { items: [] }), /crates/);
  await assert.rejects(store.completeProduction(U, '1', 'P', id, { items: [], crates: 2.5 }), /whole number/);
  const before = ledger().length;
  await store.completeProduction(U, '1', 'P', id, { items: [], crates: 211 });
  assert.equal(trip(id).crates, 211); assert.equal(ledger().length, before); // no products, so no stock movement
  await store.recordWeight(U, '1', 'Gate', id, { kg: 6835 });
  assert.equal(trip(id).signed_by, 'Gate'); assert.equal(trip(id).net_kg, 2940);
});

test('the report lines follow the marketing sheet: crate weight, nett, milk quantity and difference; shifts split at noon', async () => {
  const rep = req('../dist/lib/vehicleReport.js');
  const m = rep.marketingRow({ shift: 'DAY', vehicle_no: 'TN19AQ9160', route: 'NAMAKKAL DAY', crates: 211, empty_kg: 3895, load_kg: 6835, ticket_no: '6361', signed_by: 'DHIVAKARAN. R' });
  assert.equal(m.crate_kg, 316.5); assert.equal(m.nett_kg, 2940); assert.equal(m.milk_kg, 2926.992); assert.equal(m.diff_kg, 13.008);
  assert.equal(rep.shiftOf('2026-12-14T12:30:00+05:30', 13), 'DAY', 'the day shift end is a norm');
  const own = rep.marketingRow({ shift: 'DAY', vehicle_no: 'X', route: 'R', crates: 10, empty_kg: 100, load_kg: 260, ticket_no: 'VT-1', signed_by: 'S' }, { vehicle_crate_kg: 2, vehicle_tray_kg: 14, vehicle_day_shift_end_hour: 12 });
  assert.deepEqual([own.crate_kg, own.milk_kg, own.diff_kg], [20, 140, 20], 'tray weights come from the dairy norms');
  assert.equal(rep.shiftOf('2026-12-14T05:29:00+05:30'), 'DAY'); assert.equal(rep.shiftOf('2026-12-14T11:59:00+05:30'), 'DAY'); assert.equal(rep.shiftOf('2026-12-14T12:01:00+05:30'), 'NIGHT');
  assert.equal(rep.clock('2026-12-14T14:35:00+05:30'), '02.35PM'); assert.equal(rep.clock('2026-12-14T09:05:00+05:30'), '09.05AM');
  const book = await rep.buildVehicleReportWorkbook({ date: '2026-12-14', title: 'NDCMPU LTD-NAMAKKAL', marketing: [m], tankers: [{ time: '02.35PM', tanker_no: 'TN33BM0642', direction: 'REC', milk_type: 'RAW MILK', bmc: 'THIMMANAIKENPATTY', invoice_no: '12302', invoice_qty: 7081, load_kg: 15835, empty_kg: 8565, nett_kg: 7270, ticket_no: '6368', signed_by: 'NATHIYA' }] });
  const ExcelJS = req('exceljs'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(book);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['MKT SHEETS 14-12-2026', '14-12-2026 TANKER']);
  const mk = wb.worksheets[0]; assert.equal(mk.getCell('C4').value, 'TN19AQ9160'); assert.equal(mk.getCell('J4').value.formula, 'E4*13.872');
  const tk = wb.worksheets[1]; assert.equal(tk.getCell('G5').value, 'THIMMANAIKENPATTY'); assert.equal(tk.getCell('L5').value.formula, 'J5-K5');
});

test('weighment time: the slip date and time (Indian time) are used, never a future time', () => {
  const now = new Date('2026-12-23T10:00:00Z'); // 15:30 IST
  assert.equal(store.weighedAt({}, now), now.toISOString());
  assert.equal(store.weighedAt({ date: '2026-12-23', time: '14:35' }, now), '2026-12-23T09:05:00.000Z');
  assert.throws(() => store.weighedAt({ date: '2026-12-23', time: '16:00' }, now), /future/);
  assert.throws(() => store.weighedAt({ date: '2026-12-23' }, now), /date and time/);
  assert.throws(() => store.weighedAt({ date: '23-12-2026', time: '10:00' }, now), /date and time/);
});

test('marketing vehicle: trays of pouches and milk, stock out per tray, gross checked against tare + tray weight within 10 KG', async () => {
  db.mfg_stock_ledger.length = 0;
  const { id } = await store.enterVehicle(U, '1', 'Gate', { direction: 'dispatch', vehicle_no: 'TN 28 BX 7001', party: 'SALEM' });
  await store.recordWeight(U, '1', 'Gate', id, { kg: 3000 });
  // what can be loaded: pouch products by tray (24 / 60 pouches), milk in litres by tray (12 L), others by quantity
  const list = await store.loadableProducts(U, 'dispatch');
  const by = (n) => list.find((p) => p.name === n);
  assert.deepEqual([by('Delite 500 ml Pouch').mode, by('Delite 500 ml Pouch').per_tray, by('Delite 500 ml Pouch').per_tray_unit], ['tray', 24, 'pouches']);
  assert.equal(by('Delite 200 ml Pouch').per_tray, 60);
  assert.deepEqual([by('Sachet Curd Milk').mode, by('Sachet Curd Milk').per_tray, by('Sachet Curd Milk').per_tray_unit], ['tray', 12, 'L']);
  assert.equal(by('Ghee').mode, 'qty'); assert.equal(by('Whole Milk'), undefined, 'only milk products can be loaded in litres'); assert.equal(by('Off Product'), undefined);
  await assert.rejects(store.completeProduction(U, '1', 'P', id, { items: [{ product_id: 5, trays: 2.5 }] }), /number of trays/);
  await assert.rejects(store.completeProduction(U, '1', 'P', id, { items: [{ product_id: 5 }] }), /number of trays/);
  await store.completeProduction(U, '1', 'P', id, { items: [{ product_id: 5, trays: 12 }, { product_id: 7, trays: 20 }] });
  assert.equal(trip(id).crates, 32, 'the crates are the trays');
  const rows = ledger().map((l) => [l.product_id, l.qty_nos, l.qty_l, l.qty_kg, l.kg_fat, l.kg_snf]);
  assert.deepEqual(rows[0], [5, -288, null, 0, 0, 0], '12 trays x 24 pouches');
  // Curd: 20 trays x 12 L = 240 L, out at the fat and SNF % of what is in stock (80 / 2060 and 170 / 2060 of the kg)
  assert.equal(rows[1][2], -240); assert.ok(rows[1][3] < 0);
  assert.ok(Math.abs(rows[1][4] / rows[1][3] - 80 / 2060) < 0.0005); assert.ok(Math.abs(rows[1][5] / rows[1][3] - 170 / 2060) < 0.0005);
  // expected = 32 trays x 13.872 (milk and tray) = 443.904 kg; gross 3000 + 440 is 3.9 kg under: fine
  await store.recordWeight(U, '1', 'Gate', id, { kg: 3440 });
  assert.equal(trip(id).expected_kg, 443.904); assert.ok(Math.abs(trip(id).diff_kg + 3.904) < 0.001); assert.equal(trip(id).net_kg, 440);
});

test('gross more than 10 KG away from tare + tray weight may carry a reason; it is not required and the difference is kept', async () => {
  const { id } = await store.enterVehicle(U, '1', 'Gate', { direction: 'dispatch', vehicle_no: 'TN 28 BX 7002' });
  await store.recordWeight(U, '1', 'Gate', id, { kg: 3000 });
  await store.completeProduction(U, '1', 'P', id, { items: [{ product_id: 6, trays: 10 }] }); // 138.72 kg
  await store.recordWeight(U, '1', 'Gate', id, { kg: 3200, reason: 'extra empty trays on board' });
  assert.equal(trip(id).reason, 'extra empty trays on board'); assert.ok(Math.abs(trip(id).diff_kg - 61.28) < 0.001);
  const ok = await store.enterVehicle(U, '1', 'Gate', { direction: 'dispatch', vehicle_no: 'TN 28 BX 7003' });
  await store.recordWeight(U, '1', 'Gate', ok.id, { kg: 3000 });
  await store.completeProduction(U, '1', 'P', ok.id, { items: [{ product_id: 6, trays: 10 }] });
  await store.recordWeight(U, '1', 'Gate', ok.id, { kg: 3140 }); // 1.28 kg over: inside 10, no reason needed
  assert.equal(trip(ok.id).stage, 'second_weighed');
});

test('a dairy with its own tray norms: litres per tray, tray weight and tolerance follow Unit Setup', async () => {
  db.mfg_unit_norms.push({ dairy_unit_id: '6', norm_key: 'vehicle_tray_litres', value: 10 }, { dairy_unit_id: '6', norm_key: 'vehicle_tray_kg', value: 11 }, { dairy_unit_id: '6', norm_key: 'vehicle_gross_tolerance_kg', value: 3 });
  try {
    const { id } = await store.enterVehicle(U, '1', 'Gate', { direction: 'dispatch', vehicle_no: 'TN 28 BX 8001' });
    await store.recordWeight(U, '1', 'Gate', id, { kg: 3000 });
    const prods = await store.loadableProducts(U, 'dispatch');
    const curd = prods.find((p) => p.name === 'Sachet Curd Milk');
    assert.deepEqual([curd.per_tray, curd.tray_kg], [10, 11]);
    const before = ledger().length;
    await store.completeProduction(U, '1', 'P', id, { items: [{ product_id: 7, trays: 5 }] });
    assert.equal(ledger().slice(before)[0].qty_l, -50, '5 trays x 10 L');
    await store.recordWeight(U, '1', 'Gate', id, { kg: 3057 });
    assert.equal(trip(id).expected_kg, 55); assert.equal(trip(id).diff_kg, 2);
    const shaped = (await store.listTrips(U, {})).find((r) => r.id === id);
    assert.equal(shaped.tolerance_kg, 3); assert.equal(shaped.loaded_kg, 55);
  } finally { db.mfg_unit_norms.length = 0; }
});

test('packing from the loading: pouches loaded take their milk from the milk stock and count as packets made (Unit Setup on)', async () => {
  db.mfg_stock_ledger.length = 0;
  const tpl = db.mfg_pack_templates[0];
  Object.assign(tpl, { milk_product_id: 7, pack_ml: 500 });
  db.mfg_unit_norms.push({ dairy_unit_id: '6', norm_key: 'vehicle_packs_milk', value: 1 });
  try {
    const { id } = await store.enterVehicle(U, '1', 'Gate', { direction: 'dispatch', vehicle_no: 'TN 28 BX 7099', party: 'SALEM' });
    await store.recordWeight(U, '1', 'Gate', id, { kg: 3000 });
    // 200 trays x 24 x 0.5 L = 2,400 L: more than the 2,000 L of milk in stock (when negative stock is not allowed)
    db.mfg_settings[0].allow_negative_stock = false;
    await assert.rejects(store.completeProduction(U, '1', 'P', id, { items: [{ product_id: 5, trays: 200 }] }), /Not enough .* to pack these pouches/);
    db.mfg_settings[0].allow_negative_stock = true;
    await store.completeProduction(U, '1', 'P', id, { items: [{ product_id: 5, trays: 10 }] }); // 240 pouches of 500 ml = 120 L
    const rows = ledger();
    const out = rows.find((r) => r.movement_type === 'PACKING_MILK_OUT');
    assert.equal(out.product_id, 7); assert.equal(out.qty_l, -120);
    assert.ok(Math.abs(out.kg_fat / out.qty_kg - 80 / 2060) < 0.0005, 'the milk leaves at the stock fat %');
    const made = rows.find((r) => r.movement_type === 'PACKING_OUTPUT');
    const gone = rows.find((r) => r.movement_type === 'DISPATCH');
    assert.equal(made.qty_nos, 240); assert.equal(made.qty_l, 120);
    assert.equal(gone.qty_nos, -240); assert.equal(made.qty_kg + gone.qty_kg, 0, 'the pouch stock itself does not change');
  } finally {
    delete tpl.milk_product_id; delete tpl.pack_ml;
    db.mfg_unit_norms.length = 0;
  }
});

test('crates not returned carry the penalty; a returned crate does not', async () => {
  const { crateAccount } = await import('../dist/lib/vehicleTrip.js');
  const t = { direction: 'dispatch', stage: 'out', crates: 40, returned: null, savedRate: null };
  assert.deepEqual(crateAccount(t, 50), { crates_sent: 40, crates_missing: 40, crate_penalty: 2000, crate_rate: 50 });
  assert.equal(crateAccount({ ...t, returned: 40, savedRate: 50 }, 50).crate_penalty, 0);
  assert.equal(crateAccount({ ...t, returned: 38, savedRate: 50 }, 80).crate_penalty, 100);
  assert.equal(crateAccount({ ...t, direction: 'purchase' }, 50), null);
  assert.equal(crateAccount({ ...t, stage: 'first_weighed' }, 50), null);
});
