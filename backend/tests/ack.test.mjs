import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

const { allocateAcknowledgements, cellQualityFromQc, litresFromNetWeight, scaleToReceived, specificGravity, tankerAverage } = await import('../dist/lib/ack.js');
const { buildMilkAckRows, ackTitle, ACK_COLUMNS } = await import('../dist/lib/milkAckReport.js');

const q = { fat: 4.2, snf: 8.4 };

test('received litres are shared in proportion to what each BMC sent (A 4000, B 3000, C 3000 -> 9900)', () => {
  const rows = [
    { bmc_id: '1', dc_number: 'A', cell_litres: { FC: 4000 } },
    { bmc_id: '2', dc_number: 'B', cell_litres: { FC: 3000 } },
    { bmc_id: '3', dc_number: 'C', cell_litres: { FC: 3000 } },
  ];
  const out = allocateAcknowledgements(rows, 9900, q);
  assert.deepEqual(out.map((r) => r.ack_litres), [3960, 2970, 2970]);
  assert.equal(out.reduce((s, r) => s + r.ack_litres, 0), 9900);
});

test('rounding leftover goes to the last BMC so the total is exact', () => {
  const rows = [
    { bmc_id: '1', dc_number: 'A', cell_litres: { FC: 1000 } },
    { bmc_id: '2', dc_number: 'B', cell_litres: { FC: 1000 } },
    { bmc_id: '3', dc_number: 'C', cell_litres: { FC: 1000 } },
  ];
  const out = allocateAcknowledgements(rows, 2999.99, q);
  assert.equal(Math.round(out.reduce((s, r) => s + r.ack_litres, 0) * 100) / 100, 2999.99);
});

const r2 = (v) => Math.round(v * 100) / 100;
const wavg = (out, key) => out.reduce((s, r) => s + r.ack_litres * r[key], 0) / out.reduce((s, r) => s + r.ack_litres, 0);

test('fat/SNF: each BMC keeps its own sent value scaled by received / sent average (litres-weighted)', () => {
  const rows = [
    { bmc_id: '1', dc_number: 'A', cell_litres: { FC: 3000 }, sent_fat: 4.0, sent_snf: 8.0 },
    { bmc_id: '2', dc_number: 'B', cell_litres: { BC: 1000 }, sent_fat: 5.0, sent_snf: 9.0 },
  ];
  // sent average 4.25 / 8.25; received 4.5 / 8.0
  const out = allocateAcknowledgements(rows, 3900, { fat: 4.5, snf: 8.0 });
  assert.equal(out[0].ack_fat_pct, r4(4.0 * 4.5 / 4.25));
  assert.equal(out[1].ack_fat_pct, r4(5.0 * 4.5 / 4.25));
  assert.ok(Math.abs(wavg(out, 'ack_fat_pct') - 4.5) < 0.001);
  assert.ok(Math.abs(wavg(out, 'ack_snf_pct') - 8.0) < 0.001);
});

function r4(v) { return Math.round(v * 10000) / 10000; }

test('a BMC with no sent fat/SNF, or a tanker with none at all, is acknowledged at the received value', () => {
  assert.deepEqual(scaleToReceived([1000, 1000], [4, null], 4.4), [4.4, 4.4]);
  assert.deepEqual(scaleToReceived([1000, 1000], [null, 0], 4.4), [4.4, 4.4]);
  assert.deepEqual(scaleToReceived([1000, 1000], [4, 4], 4.4), [4.4, 4.4]);
});

test('workings check, tanker TN88V8888 DC 10637: received 12387 L at 4.44 / 8.47 (stored), BMC sent values scaled', () => {
  const rows = [
    { bmc_id: '20', dc_number: '10637', cell_litres: { FC: 5061 }, sent_fat: 4.5, sent_snf: 8.4 },
    { bmc_id: '32', dc_number: '10637', cell_litres: { FC: 2039, BC: 2785 }, sent_fat: 4.3, sent_snf: 8.4 },
    { bmc_id: '35', dc_number: '10637', cell_litres: { BC: 875 }, sent_fat: 4.4, sent_snf: 8.4 },
    { bmc_id: '13', dc_number: '10637', cell_litres: { BC: 1616 }, sent_fat: 4.2, sent_snf: 8.3 },
  ];
  const out = allocateAcknowledgements(rows, 12387, { fat: 4.44, snf: 8.47 });
  assert.deepEqual(out.map((r) => r.ack_litres), [5065.5, 4828.29, 875.78, 1617.43]);
  assert.deepEqual(out.map((r) => r2(r.ack_fat_pct)), [4.57, 4.36, 4.46, 4.26]);
  assert.deepEqual(out.map((r) => r2(r.ack_snf_pct)), [8.48, 8.48, 8.48, 8.38]);
  assert.ok(Math.abs(wavg(out, 'ack_fat_pct') - 4.44) < 0.001);
  assert.ok(Math.abs(wavg(out, 'ack_snf_pct') - 8.47) < 0.001);
});

test('workings check, tanker TN30BB0840: received 14454 L at 4.20 / 8.06', () => {
  const rows = [
    { bmc_id: '1', dc_number: 'K', cell_litres: { FC: 5316 }, sent_fat: 4.2, sent_snf: 8.2 },
    { bmc_id: '2', dc_number: 'T', cell_litres: { FC: 1584, BC: 1764 }, sent_fat: 4.1, sent_snf: 8.0 },
    { bmc_id: '3', dc_number: 'P', cell_litres: { BC: 2798 }, sent_fat: 4.3, sent_snf: 8.1 },
    { bmc_id: '4', dc_number: 'S', cell_litres: { BC: 3040 }, sent_fat: 4.2, sent_snf: 8.0 },
  ];
  const out = allocateAcknowledgements(rows, 14454, { fat: 4.2, snf: 8.06 });
  assert.deepEqual(out.map((r) => r.ack_litres), [5298.4, 3336.92, 2788.74, 3029.94]);
  assert.deepEqual(out.map((r) => r2(r.ack_fat_pct)), [4.2, 4.1, 4.3, 4.2]);
  assert.deepEqual(out.map((r) => r2(r.ack_snf_pct)), [8.17, 7.97, 8.07, 7.97]);
});

test('tankerAverage ignores cells with no litres and uses the fallback for an untested cell', () => {
  assert.deepEqual(tankerAverage({ FC: 1000, BC: 0 }, { FC: { fat: 4, snf: 8 } }, q), { fat: 4, snf: 8 });
  assert.deepEqual(tankerAverage({ FC: 1000, BC: 1000 }, { FC: { fat: 4, snf: 8 } }, { fat: 5, snf: 9 }), { fat: 4.5, snf: 8.5 });
});

test('QC received_quality list becomes per-cell results (several entries per cell are averaged)', () => {
  const m = cellQualityFromQc([
    { cell: 'fc', fat: '4.0', snf: '8.0', qty: '1000' },
    { cell: 'FC', fat: '5.0', snf: '9.0', qty: '1000' },
    { cell: 'BC', fat: '0', snf: '8', qty: '500' },
  ]);
  assert.deepEqual(m, { FC: { fat: 4.5, snf: 8.5 } });
});

const view = (trip, bmc, dc, extra) => ({
  trip_id: trip, trip_date: '2026-11-21', dispatch_at: `2026-11-21T0${trip}:00:00Z`, shift: 'MOR', kind: 'BMC',
  route_name: null, milk_type: 'RCM', team_name: null, code_no: null, bmc_code: bmc, bmc_name: bmc, dest: 'Namakkal',
  vehicle_number: 'TN1', dc_number: dc, inv_l: 4000, inv_fat: 4.2, inv_snf: 8.4, inv_lit_fat: 168, inv_lit_snf: 336,
  inv_kg: 4115.2, inv_sp: 1.0288, inv_kg_fat: 172.838, inv_kg_snf: 345.677, ack_litres: 3960, ack_fat: 4.2, ack_snf: 8.4,
  ack_lit_fat: 166.32, ack_lit_snf: 332.64, ack_kg: 4074, ack_sp: 1.0288, ack_kg_fat: 171.11, ack_kg_snf: 342.22,
  qty_diff_lit: -40, diff_fat_kg: -1.7, diff_snf_kg: -3.4, fat_lit_diff: -1.68, snf_lit_diff: -3.36, milk30_kg: 12,
  milk30_lit: 11.66, milk30_lit_fat: 0.49, milk30_lit_snf: 0.98, norm_fat_032: 1.28, norm_snf_032: 1.28,
  allowed_fat: 1.77, allowed_snf: 2.26, above_fat: 0.09, above_snf: -1.1, net_loss_fat: 0, net_loss_snf: -1.1, ...extra,
});

test('statement: one row per BMC then a TOTAL row per tanker, in the statement column order', () => {
  const rows = buildMilkAckRows([view(1, 'A', 'D1'), view(1, 'B', 'D2'), view(2, 'C', 'D3')], (d) => d);
  assert.equal(rows.length, 5);
  assert.deepEqual(Object.keys(rows[0]), [...ACK_COLUMNS, 'Excess/Short Fat', 'Excess/Short Snf']);
  assert.equal(rows[2]['NAME OF THE BMC/CC'], 'TOTAL');
  assert.equal(rows[2]['Dmr/Inv.Qty (In Lts.)'], 8000);
  assert.equal(rows[2]['Ack. Qty ( In Lts.)'], 7920);
  assert.equal(rows[2]['Inv. Fat%'], 4.2); // litre-weighted from the totals
  assert.equal(rows[2]['Net Loss Snf'], -2.2);
  assert.equal(rows[4]['NAME OF THE BMC/CC'], 'TOTAL');
  assert.equal(rows[3]['NAME OF THE BMC/CC'], 'C');
});

test('ackTitle: month, single day and period headings', () => {
  assert.equal(ackTitle('Namakkal Dairy', '2026-09-01', '2026-09-30'), 'NAMAKKAL UNION-MILK DISPOSAL AND ACKNOWLEDGEMENT- STATEMENT FOR THE MONTH OF SEP-2026');
  assert.match(ackTitle('Namakkal Dairy', '2026-11-23', '2026-11-23'), /FOR THE DATE 23-11-2026$/);
  assert.match(ackTitle('Namakkal Dairy', '2026-11-01', '2026-11-23'), /FOR THE PERIOD 01-11-2026 TO 23-11-2026$/);
});

test('litresFromNetWeight: net kg / specific gravity of the QC fat and SNF', () => {
  assert.equal(specificGravity(4.23, 8.36), 1.0286);
  assert.equal(litresFromNetWeight(743, 4.23, 8.36), 722);
  assert.equal(litresFromNetWeight(744, 4.23, 8.36), 723);
  // no QC quality yet: plant density
  assert.equal(litresFromNetWeight(1030, null, null), 1000);
});

test('grouped statement: rows per team with a TOTAL per team and a GRAND TOTAL', async () => {
  const { buildGroupedAckRows, buildAckSummary } = await import('../dist/lib/milkAckReport.js');
  const rows = [
    view(1, 'A', 'D1', { team_name: 'RPM' }),
    view(1, 'B', 'D2', { team_name: 'NKL', vehicle_number: 'TN1' }),
    view(2, 'C', 'D3', { team_name: 'RPM', vehicle_number: 'TN2' }),
    view(3, 'D', 'D4', { team_name: null, vehicle_number: 'TN2' }),
  ];
  const out = buildGroupedAckRows(rows, 'team', (d) => d);
  const names = out.map((r) => r['NAME OF THE BMC/CC']);
  assert.deepEqual(names, ['B', 'TOTAL - NKL', 'A', 'C', 'TOTAL - RPM', 'D', 'TOTAL - NO TEAM', 'GRAND TOTAL']);
  assert.equal(out[4]['Dmr/Inv.Qty (In Lts.)'], 8000);
  assert.equal(out[7]['Ack. Qty ( In Lts.)'], 15840);

  const s = buildAckSummary(rows, 'team');
  assert.equal(s.columns[0], 'TEAM');
  assert.deepEqual(s.rows.map((r) => r.TEAM), ['NKL', 'RPM', 'NO TEAM', 'GRAND TOTAL']);
  assert.equal(s.rows[1].Trips, 2);
  assert.equal(s.rows[3]['QTY -DIFF (LIT)'], -160);
});

test('grouped statement by tanker keeps each vehicle together', async () => {
  const { buildGroupedAckRows } = await import('../dist/lib/milkAckReport.js');
  const out = buildGroupedAckRows([view(1, 'A', 'D1', { vehicle_number: 'TN2' }), view(2, 'B', 'D2', { vehicle_number: 'TN1' }), view(3, 'C', 'D3', { vehicle_number: 'TN2' })], 'tanker', (d) => d);
  assert.deepEqual(out.map((r) => r['NAME OF THE BMC/CC']), ['B', 'TOTAL - TN1', 'A', 'C', 'TOTAL - TN2', 'GRAND TOTAL']);
});

test('the view shows Net Loss and Excess (+) / Short (-); downloads only Excess / Short', async () => {
  const { buildGroupedAckRows, buildAckSummary, ackColumns } = await import('../dist/lib/milkAckReport.js');
  const rows = [view(1, 'A', 'D1', { above_fat: 2.5, above_snf: -1.1, net_loss_fat: 0, net_loss_snf: -1.1 })];
  const seen = buildMilkAckRows(rows, (d) => d);
  assert.deepEqual([seen[0]['Net Loss Fat'], seen[0]['Excess/Short Fat']], [0, 2.5]);
  assert.deepEqual(buildAckSummary(rows, 'bmc').columns.slice(-4), ['Net Loss Fat', 'Net Loss Snf', 'Excess/Short Fat', 'Excess/Short Snf']);
  const file = buildMilkAckRows(rows, (d) => d, true);
  assert.deepEqual(Object.keys(file[0]), ackColumns(true));
  assert.deepEqual([file[0]['Excess/Short Fat'], file[0]['Excess/Short Snf'], 'Net Loss Fat' in file[0]], [2.5, -1.1, false]);
  assert.equal(buildGroupedAckRows(rows, 'bmc', (d) => d, true).at(-1)['Excess/Short Fat'], 2.5);
  assert.equal(buildAckSummary(rows, 'bmc', true).rows.at(-1)['Excess/Short Snf'], -1.1);
  const { ackSheetTable } = await import('../dist/lib/milkAckData.js');
  const day = { date: '2026-12-01', rows: [{ date: '2026-12-01', above_fat: 2.54, above_snf: -1.1, loss_fat: 0, loss_snf: -1.1 }] };
  assert.deepEqual(ackSheetTable([day], true).rows[0].slice(-2), ['+2.5', '-1.1']);
  assert.deepEqual(ackSheetTable([day]).columns.slice(-4), ['Net Loss Fat', 'Net Loss Snf', 'Excess/Short Fat', 'Excess/Short Snf']);
});
