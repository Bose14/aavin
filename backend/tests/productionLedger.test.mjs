import test from 'node:test';
import assert from 'node:assert/strict';

const heads = [
  { id: 1, kind: 'receipt', name: 'RECEIPT', source: 'bmc_receipts', sort_order: 1 },
  { id: 2, kind: 'receipt', name: 'Cream', source: null, sort_order: 2 },
  { id: 3, kind: 'disposal', name: 'FCM', source: null, sort_order: 3 },
];

test('closing balance carries into the next day as opening balance', async () => {
  const { buildLedger } = await import('../dist/lib/productionLedger.js');
  const days = buildLedger({
    heads,
    opening: { as_of: '2026-12-01', qty: 1000 },
    entries: [
      { head_id: 1, entry_date: '2026-12-01', qty: 500 },
      { head_id: 3, entry_date: '2026-12-01', qty: 300 },
      { head_id: 2, entry_date: '2026-12-02', qty: 50 },
      { head_id: 3, entry_date: '2026-12-02', qty: 100 },
    ],
    from: '2026-12-01', to: '2026-12-03',
  });
  assert.deepEqual(days.map((d) => [d.ob, d.total_receipts, d.total_disposals, d.cb]), [
    [1000, 500, 300, 1200],
    [1200, 50, 100, 1150],
    [1150, 0, 0, 1150],
  ]);
});

test('a later month starts from the balance carried over from earlier months', async () => {
  const { buildLedger } = await import('../dist/lib/productionLedger.js');
  const days = buildLedger({
    heads,
    opening: { as_of: '2026-11-30', qty: 100 },
    entries: [{ head_id: 2, entry_date: '2026-11-30', qty: 20 }, { head_id: 3, entry_date: '2026-12-01', qty: 5 }],
    from: '2026-12-01', to: '2026-12-01',
  });
  assert.equal(days.length, 1);
  assert.equal(days[0].ob, 120);
  assert.equal(days[0].cb, 115);
});

const types = [
  { code: 'SALE', direction: 'out', label: 'Sale', needs_party: true, needs_remark: false, is_auto: false, sort_order: 20 },
  { code: 'WASTAGE', direction: 'out', label: 'Wastage', needs_party: false, needs_remark: true, is_auto: false, sort_order: 26 },
  { code: 'BMC_RECEIPT', direction: 'in', label: 'BMC', needs_party: false, needs_remark: false, is_auto: true, sort_order: 1 },
  { code: 'PRODUCTION_IN', direction: 'in', label: 'Production output', needs_party: false, needs_remark: false, is_auto: false, sort_order: 2 },
];

test('stock line: a sale needs a party, wastage needs a reason, automatic types and bad numbers are refused', async () => {
  const { validateLine } = await import('../dist/lib/productionLedger.js');
  assert.ok(validateLine(types, { type_code: 'SALE', qty: 10 }).error, 'sale without party');
  const ok = validateLine(types, { type_code: 'SALE', qty: '12.3456', party_id: 4, account: 'SALEM', reference: ' DC-1 ' });
  assert.deepEqual(ok.line, { type_code: 'SALE', qty: 12.346, party_id: 4, account: 'SALEM', reference: 'DC-1', remark: null });
  assert.ok(validateLine(types, { type_code: 'WASTAGE', qty: 5 }).error, 'wastage without reason');
  assert.equal(validateLine(types, { type_code: 'WASTAGE', qty: 5, remark: 'spilled' }).error, undefined);
  assert.ok(validateLine(types, { type_code: 'BMC_RECEIPT', qty: 5 }).error, 'automatic type');
  assert.ok(validateLine(types, { type_code: 'PRODUCTION_IN', qty: 0 }).error);
  assert.ok(validateLine(types, { type_code: 'PRODUCTION_IN', qty: -2 }).error);
  assert.ok(validateLine(types, { type_code: 'NOPE', qty: 2 }).error);
  assert.ok(validateLine(types, { type_code: 'PRODUCTION_IN', qty: 2, account: 'XYZ' }).error);
});

test('ledger columns are one per movement type; BMC receipts only for whole milk', async () => {
  const { typeHeads } = await import('../dist/lib/productionLedger.js');
  const whole = typeHeads(types, { wholeMilk: true });
  const other = typeHeads(types, { wholeMilk: false });
  assert.equal(whole[0].code, 'BMC_RECEIPT');
  assert.equal(whole[0].source, 'bmc_receipts');
  assert.ok(!other.some((h) => h.code === 'BMC_RECEIPT'));
  assert.deepEqual(other.map((h) => h.id), [1, 2, 3]);
});

test('milk received from BMCs is summed per day with its solids', async () => {
  const { summariseReceipts } = await import('../dist/lib/productionLedger.js');
  const m = summariseReceipts([
    { date: '2026-12-01', litres: 10000, fat_pct: 4, snf_pct: 8 },
    { date: '2026-12-01', litres: 5000, fat_pct: 4.2, snf_pct: 8.2 },
    { date: '2026-12-02', litres: 0, fat_pct: 4, snf_pct: 8 },
  ]);
  assert.equal(m.size, 1);
  const d = m.get('2026-12-01');
  assert.equal(d.litres, 15000);
  assert.equal(d.kg_fat, 610);
  assert.equal(d.kg_snf, 1210);
  assert.equal(d.trips, 2);
});

test('production whole-milk receipt counts the DMR / invoice litres of acknowledged BMC loads only (not the acknowledged litres)', async () => {
  const { summariseAckReceipts } = await import('../dist/lib/productionLedger.js');
  const row = (o) => ({ date: '2026-12-01', kind: 'BMC', is_total: false, acked: true, tanker: 'T1', qty: 1000, kg_fat: 41, kg_snf: 84, ack_qty: 1, ack_kg_fat: 1, ack_kg_snf: 1, ...o });
  const m = summariseAckReceipts([
    row({}),
    row({ qty: 500, kg_fat: 20, kg_snf: 41 }),            // same tanker: one trip
    row({ tanker: 'T2', acked: false, qty: null }),               // not acknowledged yet: not stock
    row({ kind: 'CC', qty: 9000 }),                               // our dispatch to another dairy
    row({ is_total: true, qty: 1500 }),                           // a TOTAL line
    row({ date: '2026-12-02', tanker: 'T3', qty: 700, kg_fat: 28, kg_snf: 58 }),
  ]);
  assert.deepEqual(m.get('2026-12-01'), { litres: 1500, kg_fat: 61, kg_snf: 125, trips: 1 });
  assert.equal(m.get('2026-12-02').litres, 700);
  assert.equal(m.size, 2);
});
