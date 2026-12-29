import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

// In-memory stand-in for the database, running the real sync code
const req = createRequire(import.meta.url);
const sp = fileURLToPath(new URL('../dist/supabase.js', import.meta.url));
const db = {
  production_products: [{ dairy_unit_id: '6', id: '161', code: 'WHOLE_MILK', name: 'Whole Milk', unit: 'L', kind: 'ingredient', sort_order: 1 }],
  mfg_stock_ledger: [], production_ledger_openings: [], mfg_day_close: [], dairy_transfers: [], v_mfg_stock: [], tanker_trips: [],
};
let seq = 0;
function table(name) {
  const rows = db[name] ?? (db[name] = []);
  const filters = []; let op = 'select'; let payload; let one = false;
  const o = {
    select: () => o, not: () => o, limit: () => o, order: () => o,
    neq: (k, v) => { filters.push((r) => String(r[k]) !== String(v)); return o; },
    eq: (k, v) => { filters.push((r) => String(r[k]) === String(v)); return o; },
    in: (k, vs) => { filters.push((r) => vs.map(String).includes(String(r[k]))); return o; },
    gte: (k, v) => { filters.push((r) => String(r[k]) >= String(v)); return o; },
    lte: (k, v) => { filters.push((r) => String(r[k]) <= String(v)); return o; },
    insert: (p) => { op = 'insert'; payload = p; return o; },
    maybeSingle: () => { one = true; return o; },
    then: (resolve) => {
      let data;
      if (op === 'insert') { const arr = (Array.isArray(payload) ? payload : [payload]).map((p) => ({ id: String(++seq), ...p })); rows.push(...arr); data = arr; }
      else data = rows.filter((r) => filters.every((f) => f(r)));
      if (one) data = data[0] ?? null;
      resolve({ data, error: null });
    },
  };
  return o;
}
req.cache[sp] = { id: sp, filename: sp, loaded: true, exports: { supabase: { from: (t) => table(t) } } };
let ackRows = [];
const ackPath = fileURLToPath(new URL('../dist/lib/milkAckData.js', import.meta.url));
req.cache[ackPath] = { id: ackPath, filename: ackPath, loaded: true, exports: { loadAckDays: async () => [{ date: '2026-12-01', rows: ackRows }] } };
const { syncWholeMilkStock } = req('../dist/lib/mfgAckStock.js');

const ack = (over) => ({ date: '2026-12-01', kind: 'BMC', is_total: false, acked: true, tanker: 'TN1', qty: 1000, kg: 1028, kg_fat: 44, kg_snf: 85, ack_qty: 1, ack_kg: 1, ack_kg_fat: 1, ack_kg_snf: 1, ...over });
const balance = () => db.mfg_stock_ledger.reduce((s, r) => s + Number(r.qty_kg), 0);

test('nothing is added until the dairy has a tanker or an opening', async () => {
  ackRows = [ack({})];
  assert.equal(await syncWholeMilkStock('6', true), 0);
  assert.equal(db.mfg_stock_ledger.length, 0);
});

test('with no opening, acknowledged milk counts from the first tanker', async () => {
  ackRows = [ack({})];
  db.tanker_trips.push({ dairy_unit_id: '6', trip_date: '2026-12-01', status: 'exited' }, { dairy_unit_id: '6', trip_date: '2026-11-20', status: 'cancelled' });
  assert.equal(await syncWholeMilkStock('6', true), 1);
  assert.equal(balance(), 1028);
  db.mfg_stock_ledger.length = 0; db.tanker_trips.length = 0;
});

test('the opening set in Product Ledgers starts the count too', async () => {
  ackRows = [ack({})];
  db.production_ledger_openings.push({ product_id: '161', as_of: '2026-12-01', qty: '0' });
  assert.equal(await syncWholeMilkStock('6', true), 1);
  assert.equal(balance(), 1028);
  db.mfg_stock_ledger.length = 0; db.production_ledger_openings.length = 0;
});

test('with an opening of 0, acknowledged milk becomes Whole Milk stock; running again adds nothing; a later change adds only the difference', async () => {
  db.mfg_stock_ledger.push({ id: 'o', dairy_unit_id: '6', product_id: '161', entry_date: '2026-12-01', movement_type: 'OPENING', qty_kg: 0, kg_fat: 0, kg_snf: 0, qty_l: 0 });
  assert.equal(await syncWholeMilkStock('6', true), 1);
  assert.equal(balance(), 1028);
  const row = db.mfg_stock_ledger.find((r) => r.movement_type === 'BMC_RECEIPT');
  assert.deepEqual([row.entry_date, row.doc_type, row.note, row.qty_l, row.kg_fat, row.kg_snf], ['2026-12-01', 'ack', 'ACK 2026-12-01', 1000, 44, 85]);

  assert.equal(await syncWholeMilkStock('6', true), 0); // nothing new
  assert.equal(db.mfg_stock_ledger.length, 2);

  ackRows = [ack({}), ack({ tanker: 'TN2', qty: 500, kg: 514, kg_fat: 22, kg_snf: 42.5 })];
  assert.equal(await syncWholeMilkStock('6', true), 1);
  assert.equal(Math.round(balance() * 1000) / 1000, 1542);
  assert.equal(db.mfg_stock_ledger.length, 3); // posted rows are never edited: the difference is a new row
});

test('a whole milk transfer to another dairy leaves the stock', async () => {
  db.dairy_transfers.push({ dairy_unit_id: '6', product_id: '161', transfer_date: '2026-12-02', sent_qty: 400, sent_fat_pct: 4.4, sent_snf_pct: 8.5 });
  assert.equal(await syncWholeMilkStock('6', true), 1);
  const t = db.mfg_stock_ledger.find((r) => r.movement_type === 'DAIRY_TRANSFER');
  assert.ok(t.qty_kg < -400 && t.qty_l === -400 && t.doc_type === 'transfer');
  assert.ok(balance() < 1542 - 400);
});

test('a source day that is already closed is corrected on the first open day', async () => {
  db.mfg_day_close.push({ dairy_unit_id: '6', status: 'confirmed', close_date: '2026-12-01' });
  ackRows = [ack({ qty: 1100, kg: 1130.8, kg_fat: 48.4, kg_snf: 93.5 }), ack({ tanker: 'TN2', qty: 500, kg: 514, kg_fat: 22, kg_snf: 42.5 })];
  assert.equal(await syncWholeMilkStock('6', true), 1);
  const last = db.mfg_stock_ledger[db.mfg_stock_ledger.length - 1];
  assert.equal(last.note, 'ACK 2026-12-01');
  assert.ok(last.entry_date > '2026-12-01');
});
