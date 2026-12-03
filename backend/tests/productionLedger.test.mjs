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

test('day values: blanks and zeros clear, automatic columns are skipped, bad numbers are refused', async () => {
  const { validateDayValues } = await import('../dist/lib/productionLedger.js');
  const ok = validateDayValues(heads, { 1: 999, 2: '40', 3: '' });
  assert.deepEqual(ok.upserts, [{ head_id: 2, qty: 40 }]);
  assert.deepEqual(ok.clears, [3]);
  assert.ok(validateDayValues(heads, { 2: -5 }).error);
  assert.ok(validateDayValues(heads, { 99: 5 }).error);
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

test('production whole-milk receipt counts acknowledged litres from BMC loads only', async () => {
  const { summariseAckReceipts } = await import('../dist/lib/productionLedger.js');
  const row = (o) => ({ date: '2026-12-01', kind: 'BMC', is_total: false, acked: true, tanker: 'T1', ack_qty: 1000, ack_kg_fat: 41, ack_kg_snf: 84, ...o });
  const m = summariseAckReceipts([
    row({}),
    row({ ack_qty: 500, ack_kg_fat: 20, ack_kg_snf: 41 }),            // same tanker: one trip
    row({ tanker: 'T2', acked: false, ack_qty: null }),               // not acknowledged yet: not stock
    row({ kind: 'CC', ack_qty: 9000 }),                               // our dispatch to another dairy
    row({ is_total: true, ack_qty: 1500 }),                           // a TOTAL line
    row({ date: '2026-12-02', tanker: 'T3', ack_qty: 700, ack_kg_fat: 28, ack_kg_snf: 58 }),
  ]);
  assert.deepEqual(m.get('2026-12-01'), { litres: 1500, kg_fat: 61, kg_snf: 125, trips: 1 });
  assert.equal(m.get('2026-12-02').litres, 700);
  assert.equal(m.size, 2);
});
