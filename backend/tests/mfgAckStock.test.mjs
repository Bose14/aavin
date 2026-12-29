import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

const { specificGravity } = await import('../dist/lib/prepChart.js');
const { receiptsByDate, sentByDate, missingRows, postingDate, sourceNote, wholeMilkStart } = await import('../dist/lib/mfgAckStock.js');

const ack = (over) => ({ date: '2026-12-01', kind: 'BMC', is_total: false, acked: true, tanker: 'TN1', qty: 1000, kg: 1028, kg_fat: 44, kg_snf: 85, ack_qty: 1, ack_kg: 1, ack_kg_fat: 1, ack_kg_snf: 1, ...over });

test('receipts: DMR / invoice figures of the acknowledged BMC loads per day with kg, fat kg and SNF kg; totals, CC rows and unacknowledged loads are skipped', () => {
  const m = receiptsByDate([
    ack({}), ack({ tanker: 'TN2', qty: 500, kg: 514, kg_fat: 22, kg_snf: 42.5 }),
    ack({ is_total: true }), ack({ kind: 'CC' }), ack({ acked: false }), ack({ date: '2026-12-02', qty: 200, kg: 205.6, kg_fat: 8.8, kg_snf: 17 }),
  ]);
  assert.deepEqual(m.get('2026-12-01'), { l: 1500, kg: 1542, kg_fat: 66, kg_snf: 127.5 });
  assert.deepEqual(m.get('2026-12-02'), { l: 200, kg: 205.6, kg_fat: 8.8, kg_snf: 17 });
  assert.equal(m.size, 2);
});

test('transfers: litres sent become kg, fat kg and SNF kg through the SG formula', () => {
  const m = sentByDate([{ transfer_date: '2026-12-03', sent_qty: 1000, sent_fat_pct: 4.4, sent_snf_pct: 8.5 }, { transfer_date: '2026-12-03', sent_qty: 0, sent_fat_pct: 4, sent_snf_pct: 8 }]);
  const d = m.get('2026-12-03');
  assert.equal(d.l, 1000);
  assert.ok(Math.abs(d.kg - 1000 * specificGravity(4.4, 8.5)) < 0.01);
  assert.ok(Math.abs(d.kg_fat - d.kg * 0.044) < 0.01);
  assert.equal(m.size, 1);
});

test('missing rows: only the difference between the source and what is posted is added (receipts in, transfers out)', () => {
  const target = new Map([['2026-12-01', { l: 1500, kg: 1542, kg_fat: 66, kg_snf: 127.5 }]]);
  assert.deepEqual(missingRows(target, new Map(), 1), [{ source_date: '2026-12-01', qty_kg: 1542, kg_fat: 66, kg_snf: 127.5, qty_l: 1500 }]);
  // already posted: nothing to add
  assert.deepEqual(missingRows(target, new Map(target), 1), []);
  // the day's acknowledgement grew by 100 L later: only the 100 L is added
  const grown = new Map([['2026-12-01', { l: 1600, kg: 1644.8, kg_fat: 70.4, kg_snf: 136 }]]);
  assert.deepEqual(missingRows(grown, new Map(target), 1), [{ source_date: '2026-12-01', qty_kg: 102.8, kg_fat: 4.4, kg_snf: 8.5, qty_l: 100 }]);
  // transfers leave the stock (negative), and a cancelled/removed transfer is given back
  const out = new Map([['2026-12-03', { l: 1000, kg: 1028, kg_fat: 45.2, kg_snf: 87.4 }]]);
  assert.deepEqual(missingRows(out, new Map(), -1), [{ source_date: '2026-12-03', qty_kg: -1028, kg_fat: -45.2, kg_snf: -87.4, qty_l: -1000 }]);
  const posted = new Map([['2026-12-03', { l: -1000, kg: -1028, kg_fat: -45.2, kg_snf: -87.4 }]]);
  assert.deepEqual(missingRows(new Map(), posted, -1), [{ source_date: '2026-12-03', qty_kg: 1028, kg_fat: 45.2, kg_snf: 87.4, qty_l: 1000 }]);
});

test('a closed source day is corrected on the first open day', () => {
  assert.equal(postingDate('2026-12-05', null, '2026-12-09'), '2026-12-05');
  assert.equal(postingDate('2026-12-05', '2026-12-04', '2026-12-09'), '2026-12-05');
  assert.equal(postingDate('2026-12-05', '2026-12-05', '2026-12-09'), '2026-12-09');
  assert.equal(postingDate('2026-12-05', '2026-12-09', '2026-12-09'), '2026-12-10');
});

test('source note carries the source day so each day is matched to what was posted for it', () => {
  assert.equal(sourceNote('BMC_RECEIPT', '2026-12-01'), 'ACK 2026-12-01');
  assert.equal(sourceNote('DAIRY_TRANSFER', '2026-12-03'), 'TRANSFER 2026-12-03');
});

test('whole milk counts from the first tanker when there is no opening; an opening, if any, moves the start (earliest wins)', () => {
  assert.equal(wholeMilkStart([undefined, null], '2026-11-23'), '2026-11-23');
  assert.equal(wholeMilkStart(['2026-12-10', '2026-12-01'], '2026-11-23'), '2026-12-01');
  assert.equal(wholeMilkStart([], null), null, 'no tanker and no opening: nothing to count');
});
