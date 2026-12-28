import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

// tiny in-memory supabase: select/eq/is/maybeSingle/single/insert/update
const tables = { agent_keys: [], inbox_files: [], qc_analyzer_results: [], tanker_trips: [], trip_loadings: [], trip_stages: [] };
let seq = 0;
const from = (t) => {
  let op = 'select'; let payload; let keys = []; let sortBy = null; let win = null; const f = [];
  const run = () => {
    const match = (r) => f.every(([k, v]) => (typeof v === 'function' ? v(r[k]) : Array.isArray(v) ? v.map(String).includes(String(r[k])) : v === null ? r[k] == null : String(r[k]) === String(v)));
    if (op === 'insert') { const r = { id: ++seq, ...payload }; tables[t].push(r); return [r]; }
    if (op === 'upsert') { const hit = tables[t].find((r) => keys.every((k) => String(r[k]) === String(payload[k]))); if (hit) { Object.assign(hit, payload); return [hit]; } const r = { id: ++seq, ...payload }; tables[t].push(r); return [r]; }
    if (op === 'update') { const hit = tables[t].filter(match); hit.forEach((r) => Object.assign(r, payload)); return hit; }
    const out = tables[t].filter(match);
    if (sortBy) out.sort((a, b) => (String(a[sortBy[0]]) < String(b[sortBy[0]]) ? 1 : -1) * (sortBy[1] ? 1 : -1));
    return win ? out.slice(win[0], win[1] + 1) : out;
  };
  const o = {
    select: () => o, eq: (k, v) => { f.push([k, v]); return o; }, is: (k, v) => { f.push([k, v]); return o; },
    in: (k, v) => { f.push([k, v]); return o; }, order: (k, opt) => { sortBy = [k, opt?.ascending === false]; return o; }, limit: () => o, range: (a, b) => { win = [a, b]; return o; }, gte: () => o, lte: () => o,
    ilike: () => o, not: (k) => { f.push([k, (x) => x != null]); return o; },
    upsert: (p, opt) => { op = 'upsert'; payload = p; keys = String(opt?.onConflict ?? '').split(','); return o; },
    insert: (p) => { op = 'insert'; payload = p; return o; }, update: (p) => { op = 'update'; payload = p; return o; },
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    single: async () => ({ data: run()[0] ?? null, error: null }),
    then: (res) => Promise.resolve({ data: run(), error: null }).then(res),
  };
  return o;
};
const req = createRequire(import.meta.url);
const sp = fileURLToPath(new URL('../dist/supabase.js', import.meta.url));
req.cache[sp] = { id: sp, filename: sp, loaded: true, exports: { supabase: { from } } };
const { createAgentKey, verifyAgentKey, revokeAgentKey } = req('../dist/lib/agentKeys.js');
const { receiveFile, cleanFileName, remapFile } = req('../dist/lib/inboxStore.js');
const { decodeXml, parseAnalyzerSample, keyValues } = req('../dist/lib/analyzerXml.js');

test('an agent key works once made, is stored only as a hash, and stops working when revoked', async () => {
  const { id, key } = await createAgentKey('6', 'QC PC', 'Admin');
  assert.match(key, /^avk_/);
  assert.ok(!JSON.stringify(tables.agent_keys).includes(key), 'the key itself is never stored');
  assert.deepEqual(await verifyAgentKey(`Bearer ${key}`), { id, unit: '6' });
  assert.equal(await verifyAgentKey(`Bearer ${key}x`), null);
  assert.equal(await verifyAgentKey(undefined), null);
  assert.equal(await verifyAgentKey('Bearer nothing'), null);
  await revokeAgentKey('6', id);
  assert.equal(await verifyAgentKey(`Bearer ${key}`), null);
  await assert.rejects(createAgentKey('6', '  ', 'Admin'), /name/);
});

test('a received file is stored once; the same content again is a duplicate', async () => {
  const agent = { id: 1, unit: '6' };
  const a = await receiveFile(agent, 'report%201.csv', Buffer.from('fat,snf\n4.1,8.5\n'), '2026-12-22T10:00:00+05:30');
  assert.equal(a.status, 'received');
  assert.equal(tables.inbox_files[0].file_name, 'report 1.csv');
  assert.equal(Buffer.from(tables.inbox_files[0].content_base64, 'base64').toString(), 'fat,snf\n4.1,8.5\n');
  const b = await receiveFile(agent, 'copy.csv', Buffer.from('fat,snf\n4.1,8.5\n'));
  assert.equal(b.status, 'duplicate'); assert.equal(b.id, a.id);
  assert.equal(tables.inbox_files.length, 1);
});

test('empty, oversized and nameless files are refused', async () => {
  const agent = { id: 1, unit: '6' };
  await assert.rejects(receiveFile(agent, 'a.csv', Buffer.alloc(0)), /empty/);
  await assert.rejects(receiveFile(agent, 'a.csv', Buffer.alloc(6 * 1024 * 1024, 1)), /larger/);
  await assert.rejects(receiveFile(agent, '', Buffer.from('x')), /name/);
});

test('file names lose any folder part', () => {
  assert.equal(cleanFileName('..%5C..%5Cetc%5Cpasswd.txt'), 'passwd.txt');
  assert.equal(cleanFileName('C:\\QC\\r.csv'), 'r.csv');
});

// A ResultsPlus sample file as the machine software writes it: UTF-16 with a byte order mark.
const param = (name, unit, shown, warn = '') => `<SampleParameter xsi:type="PredictedSampleParameter"><ParameterName>${name}</ParameterName><ParameterUnit>${unit}</ParameterUnit>${shown === null ? '<DisplayedResult xsi:nil="true" />' : `<DisplayedResult>${shown}</DisplayedResult>`}<Outliers><SampleParameterOutlier><Actual>63.6</Actual></SampleParameterOutlier></Outliers><WarningMessage${warn ? `>${warn}</WarningMessage>` : ' />'}<Replicates><Replicate><DisplayedResult>9.99</DisplayedResult></Replicate></Replicates></SampleParameter>`;
const sampleXml = (over = {}) => `<?xml version="1.0" encoding="utf-16"?><Samples><Sample><Id>${over.id ?? 'guid-1'}</Id><ClientName>ResultsPlus</ClientName><SampleNumber>${over.no ?? 'HMST2'}</SampleNumber><LongDate>2026-12-22T08:02:57+05:30</LongDate><AnalysisEnd>${over.end ?? '2026-12-22T08:02:57.15+05:30'}</AnalysisEnd><InstrumentSerialNumber>FRA92300</InstrumentSerialNumber><InstrumentModel>LactoScope FT-A</InstrumentModel><AnalysisProfileName>${over.profile ?? 'STD Milk'}</AnalysisProfileName><ProductName>${over.product ?? 'Milk'}</ProductName><IsControlSample>false</IsControlSample><IsIgnored>false</IsIgnored><IsRejected>${over.rejected ? 'true' : 'false'}</IsRejected><SampleParameters>${param('Fat', '% m/m', over.fat ?? '4.46', over.fatWarn ?? '')}${param('Solid non fat', '% m/m', '8.41')}${param('Protein', '% m/m', '3.5')}${param('Acidity', '% lactic acid', over.acidity ?? '0.133')}${param('pH', '-', '6.53')}${param('FFA', 'meq/100g fat', '0', 'Out of range')}${param('Total solids', '% m/m', null)}${over.extra ?? ''}</SampleParameters></Sample></Samples>`;
const utf16 = (t) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(t, 'utf16le')]);

test('a ResultsPlus UTF-16 file is read: sample number, time, the parameter values (not their replicates); a flagged or empty value is left out', () => {
  const s = parseAnalyzerSample(decodeXml(utf16(sampleXml())));
  assert.equal(s.sample_number, 'HMST2');
  assert.equal(s.analysed_at, '2026-12-22T02:32:57.150Z');
  assert.equal(s.instrument_model, 'LactoScope FT-A');
  assert.deepEqual(s.values.map((v) => v.name), ['Fat', 'Solid non fat', 'Protein', 'Acidity', 'pH', 'FFA', 'Total solids']);
  const k = keyValues(s);
  assert.equal(k.fat_pct, 4.46); assert.equal(k.snf_pct, 8.41); assert.equal(k.protein_pct, 3.5); assert.equal(k.ph, 6.53);
  assert.equal(k.lactose_pct, null, 'not in the file');
  assert.equal(s.values.find((v) => v.name === 'FFA').warning, 'Out of range');
  assert.equal(s.values.find((v) => v.name === 'Total solids').value, null);
  assert.equal(parseAnalyzerSample('<html></html>'), null);
  assert.equal(decodeXml(Buffer.from(sampleXml(), 'utf8')).includes('<SampleNumber>'), true, 'a UTF-8 copy reads too');
});

test('a sample file received from the agent becomes one analyzer result; reading it again updates the same row', async () => {
  const agent = { id: 1, unit: '6' };
  const a = await receiveFile(agent, 'HMST2_22_12_2026_08-03.xml', utf16(sampleXml()));
  assert.equal(a.status, 'mapped');
  assert.match(a.message, /Sample HMST2: fat 4.46, SNF 8.41, protein 3.5/);
  assert.equal(tables.qc_analyzer_results.length, 1);
  const r = tables.qc_analyzer_results[0];
  assert.equal(r.sample_number, 'HMST2'); assert.equal(r.fat_pct, 4.46); assert.equal(r.dairy_unit_id, '6');
  assert.equal(r.inbox_file_id, a.id);
  await remapFile('6', a.id);
  assert.equal(tables.qc_analyzer_results.length, 1);
  const b = await receiveFile(agent, 'PKT_22_12_2026_08-20.xml', utf16(sampleXml({ id: 'guid-2', no: 'PKT', fat: '4.45' })));
  assert.equal(b.status, 'mapped');
  assert.equal(tables.qc_analyzer_results.length, 2);
});

test('a real reading flagged "Out of range" is kept (the flag stays in the values); a flagged zero is not a reading', () => {
  const hi = parseAnalyzerSample(decodeXml(utf16(sampleXml({ fat: '5.9', fatWarn: 'Out of range' }))));
  assert.equal(keyValues(hi).fat_pct, 5.9);
  assert.equal(hi.values.find((v) => v.name === 'Fat').warning, 'Out of range');
  const zero = parseAnalyzerSample(decodeXml(utf16(sampleXml({ fat: '0', fatWarn: 'Out of range' }))));
  assert.equal(keyValues(zero).fat_pct, null);
});

test('an XML file that is not a ResultsPlus sample is only kept', async () => {
  const r = await receiveFile({ id: 1, unit: '6' }, 'other.xml', Buffer.from('<root><a>1</a></root>'));
  assert.equal(r.status, 'received');
  assert.equal(tables.qc_analyzer_results.length, 2);
});

// ---- tanker samples: "<DC>-<cell>" ----
const { tankerSampleRef, dcKey } = req('../dist/lib/analyzerXml.js');
const tk = (sample_number, profile_name = 'TANKER', product_name = 'TANKER') => tankerSampleRef({ sample_number, profile_name, product_name });

test('a TANKER sample "<DC>-<cell>" gives the DC and the cell', () => {
  assert.deepEqual(tk('13251-FC'), { dc_number: '13251', dc_key: '13251', cell: 'FC' });
  assert.equal(tk('13251-BC').cell, 'BC');
  assert.equal(tk('13251-MC').cell, 'MC');
  assert.equal(tk('13251-RC').cell, 'BC', 'rear cell is the back cell');
});

test('the name is read leniently: case, spaces, underscores, no separator, leading zeros', () => {
  assert.equal(tk('1829 RC').dc_key, '1829');
  assert.equal(tk('1829_FC').cell, 'FC');
  assert.equal(tk('0642 rc').dc_key, '642');
  assert.equal(tk('0642 rc').dc_number, '0642');
  assert.equal(tk(' 13251fc ').dc_number, '13251');
  assert.equal(dcKey('0642'), '642');
  assert.equal(dcKey('0'), '0');
});

test('only TANKER samples are read as a DC; plant samples and odd names are not', () => {
  assert.equal(tk('PKT1', 'STD Milk', 'STD Milk'), null);
  assert.equal(tk('13251-FC', 'STD Milk', 'Milk'), null, 'not a tanker profile');
  assert.equal(tk('13251-FC', 'ALL IN ONE', 'TANKER').cell, 'FC', 'product name TANKER is enough');
  assert.equal(tk('FC'), null);
  assert.equal(tk('TANKER-FC'), null, 'a DC has digits');
  assert.equal(tk('13251'), null, 'no cell');
  assert.equal(tk('13251-XX'), null);
});

const { analyzerQualityForTrip } = req('../dist/lib/analyzerQuality.js');
const tankerXml = (no, fat, id, end, extra = {}) => utf16(sampleXml({ no, fat, id, end, profile: 'TANKER', product: 'TANKER', ...extra }));

test('a tanker sample file stores its DC and cell; a plant sample does not', async () => {
  const agent = { id: 1, unit: '6' };
  const r = await receiveFile(agent, '13251-FC.xml', tankerXml('13251-FC', '4.30', 't1', '2026-12-22T08:00:00+05:30'));
  assert.match(r.message, /Sample 13251-FC \(DC 13251, FC\): fat 4.3/);
  const row = tables.qc_analyzer_results.find((x) => x.sample_number === '13251-FC');
  assert.equal(row.dc_number, '13251'); assert.equal(row.dc_key, '13251'); assert.equal(row.cell, 'FC');
  const plant = tables.qc_analyzer_results.find((x) => x.sample_number === 'PKT');
  assert.equal(plant.dc_key, null); assert.equal(plant.cell, null);
});

test('a trip gets the newest reading of each cell from samples named with its DCs, nothing from other trips or units', async () => {
  const agent = { id: 1, unit: '6' };
  tables.tanker_trips.push({ id: 501, dairy_unit_id: '6' }, { id: 502, dairy_unit_id: '9' });
  tables.trip_loadings.push({ trip_id: 501, dc_number: '13251', cell_key: 'FC', quantity_litres: 3000 }, { trip_id: 501, dc_number: '0642', cell_key: 'BC', quantity_litres: 2000 }, { trip_id: 502, dc_number: '999', cell_key: 'FC', quantity_litres: 1000 });
  await receiveFile(agent, 'a.xml', tankerXml('13251-RC', '4.10', 't2', '2026-12-22T08:10:00+05:30'));
  await receiveFile(agent, 'b.xml', tankerXml('13251-RC', '4.20', 't3', '2026-12-22T08:20:00+05:30')); // measured again: newer wins
  await receiveFile(agent, 'c.xml', tankerXml('642 fc', '3.90', 't4', '2026-12-22T08:30:00+05:30')); // 0642 and 642 are one DC
  await receiveFile(agent, 'd.xml', tankerXml('999-FC', '5.00', 't5', '2026-12-22T08:40:00+05:30')); // another trip's DC
  const q = await analyzerQualityForTrip('6', 501);
  assert.equal(q.cells.length, 3, 'FC of 13251, BC of 13251 (newest of the two), FC of 642');
  const byCell = Object.fromEntries(q.cells.map((c) => [`${c.dc_number}-${c.cell}`, c]));
  assert.equal(byCell['13251-BC'].fat_pct, 4.2);
  assert.equal(byCell['13251-BC'].acidity_pct, 0.133);
  assert.equal(byCell['642-FC'].fat_pct, 3.9);
  assert.equal(byCell['13251-FC'].fat_pct, 4.3);
  assert.ok(!q.cells.some((c) => c.sample_number === '999-FC'));
  await assert.rejects(analyzerQualityForTrip('6', 502), /not found/, 'a trip of another unit is not readable');
});

const { setQcRecorder } = req('../dist/lib/autoQc.js');

test('QC completes by itself once the trip is weighed and every cell has a reading; flags do not stop it; it never repeats', async () => {
  const agent = { id: 1, unit: '6' };
  const calls = [];
  setQcRecorder(async (unit, tripId, payload) => { calls.push({ unit, tripId, payload }); tables.trip_stages.push({ trip_id: tripId, stage_key: 'qc_completed', status: 'done', data: {} }); return { ok: true, message: 'recorded' }; });
  tables.tanker_trips.push({ id: 503, dairy_unit_id: '6', status: 'weighed' });
  tables.trip_loadings.push({ trip_id: 503, dc_number: '7777', cell_key: 'FC', quantity_litres: 1000 }, { trip_id: 503, dc_number: '7777', cell_key: 'BC', quantity_litres: 3000 });

  const a = await receiveFile(agent, 'f.xml', tankerXml('7777-FC', '4.00', 'u1', '2026-12-22T09:00:00+05:30'));
  assert.equal(calls.length, 0, 'not weighed yet: waits');
  assert.doesNotMatch(a.message, /automatically/);
  tables.trip_stages.push({ trip_id: 503, stage_key: 'gross_weight', status: 'done', data: { seal_number: 'S-55' } });
  await receiveFile(agent, 'f2.xml', tankerXml('7777-FC', '4.04', 'u2', '2026-12-22T09:01:00+05:30', { extra: param('Sucrose adulteration', '% m/m', '0') + param('Glucose adulteration', '% m/m', '0.03') + param('Salt adulteration', '% m/m', '0.9') + param('FFA', 'meq/100g fat', '0.4') }));
  assert.equal(calls.length, 0, 'weighed, but the back cell has no reading yet: waits');
  const b = await receiveFile(agent, 'b.xml', utf16(sampleXml({ no: '7777-RC', fat: '5.90', fatWarn: 'Out of range', id: 'u3', end: '2026-12-22T09:02:00+05:30', profile: 'TANKER', product: 'TANKER' })));
  assert.equal(calls.length, 1);
  assert.match(b.message, /QC completed automatically for trip 503/);
  const p = calls[0].payload;
  assert.equal(calls[0].unit, '6'); assert.equal(calls[0].tripId, 503);
  assert.equal(p.qc_status, 'accepted'); assert.equal(p.accepted, true);
  assert.deepEqual(p.received_quality.map((r) => [r.cell, r.fat, r.snf, r.qty, r.seal, r.analyzerSample]), [['FC', '4.04', '8.41', '1000', 'S-55', '7777-FC'], ['BC', '5.9', '8.41', '3000', 'S-55', '7777-RC']]);
  assert.equal(p.received_fat_pct, 5.44, 'weighted by the litres of each cell: (4.04*1000 + 5.9*3000) / 4000');
  assert.match(p.remarks, /Fat: Out of range/);
  const t = p.test_categories;
  assert.equal(t.FC.sugarTest, '0 / 0.03', 'Sucrose / Glucose as the file shows them, also the 0');
  assert.equal(t.FC.saltTest, '0.9'); assert.equal(t.FC.freeFattyAcid, '0.4');
  assert.equal(t.FC.starchTest, '', 'not in this file: stays empty');
  assert.equal(t.FC.freshnessChemist, 'QC Analyzer (automatic)'); assert.equal(t.BC.freshnessOrganoleptic, ''); assert.equal(t.BC.freshnessTemp, ''); assert.equal(t.BC.antibioticTest, ''); assert.equal(t.BC.brReading, '');
  assert.equal(p.temperature, undefined); assert.equal(p.received_quality[0].temp, '');
  // everything the file holds is kept with the QC entry
  const fcAll = p.analyzer_readings.FC;
  assert.equal(fcAll.sample_number, '7777-FC'); assert.ok(fcAll.analysed_at);
  const get = (cell, name) => p.analyzer_readings[cell].readings.find((x) => x.name === name);
  assert.equal(get('FC', 'Protein').shown, '3.5'); assert.equal(get('FC', 'pH').shown, '6.53'); assert.equal(get('FC', 'Acidity').unit, '% lactic acid');
  assert.equal(get('FC', 'Salt adulteration').shown, '0.9'); assert.equal(get('FC', 'FFA').warning, 'Out of range', 'a flagged value is kept with its flag'); assert.equal(get('FC', 'Total solids'), undefined, 'a parameter without a value is left out');
  assert.equal(get('BC', 'Fat').shown, '5.90'); assert.equal(get('BC', 'Fat').warning, 'Out of range', 'the machine flag is kept');
  assert.equal(p.snf_adulteration_test, t); assert.deepEqual(p.test_types, { FC: 'ALL', BC: 'ALL' }); assert.equal(p.tests_completed, 'FC: ALL, BC: ALL');
  await receiveFile(agent, 'again.xml', tankerXml('7777-FC', '4.10', 'u4', '2026-12-22T09:10:00+05:30'));
  assert.equal(calls.length, 1, 'QC is already recorded: a new sample does not record it again');
});

test('a plant sample or a DC with no trip completes nothing, and a failed QC record is reported, not lost', async () => {
  const agent = { id: 1, unit: '6' };
  let n = 0;
  setQcRecorder(async () => { n += 1; return { ok: false, message: 'Cannot record QC before Gross Weight' }; });
  await receiveFile(agent, 'p.xml', utf16(sampleXml({ no: 'PKT9', id: 'p9' })));
  const none = await receiveFile(agent, 'n.xml', tankerXml('55555-FC', '4.0', 'n1', '2026-12-22T10:00:00+05:30'));
  assert.equal(n, 0); assert.equal(none.status, 'mapped');
  tables.tanker_trips.push({ id: 504, dairy_unit_id: '6', status: 'weighed' });
  tables.trip_loadings.push({ trip_id: 504, dc_number: '8888', cell_key: 'FC', quantity_litres: 500 });
  tables.trip_stages.push({ trip_id: 504, stage_key: 'gross_weight', status: 'done', data: {} });
  const r = await receiveFile(agent, 'x.xml', tankerXml('8888-FC', '4.0', 'x1', '2026-12-22T10:05:00+05:30'));
  assert.equal(n, 1); assert.equal(r.status, 'mapped'); assert.match(r.message, /could not be completed automatically for trip 504: Cannot record QC/);
  assert.ok(tables.qc_analyzer_results.some((x) => x.sample_number === '8888-FC'), 'the sample itself is kept');
});

const { testsFromValues } = req('../dist/lib/analyzerTests.js');
test('test fields take the numbers as shown; FFA only when the machine does not flag it', () => {
  const v = (name, shown, warning = '') => ({ name, shown, value: Number(shown), warning });
  assert.deepEqual(testsFromValues([v('Urea adulteration', '0'), v('FFA', '0', 'Out of range'), v('Freezing point depression', '533.85'), v('Ammonium adulteration', '0.01'), v('Sulphate adulteration', '0.01')]), { ureaTest: '0', waterTest: '533.85', ammoniumSulphateTest: '0.01 / 0.01' });
  assert.equal(testsFromValues([v('FFA', '0.6')]).freeFattyAcid, '0.6');
  assert.deepEqual(testsFromValues([v('Fat', '4.2')]), {});
});

test('a sample marked rejected in ResultsPlus rejects the trip with the sample as the reason; the weighing is still needed', async () => {
  const agent = { id: 1, unit: '6' };
  const calls = [];
  setQcRecorder(async (unit, tripId, payload) => { calls.push({ tripId, payload }); tables.trip_stages.push({ trip_id: tripId, stage_key: 'qc_completed', status: 'rejected', data: {} }); return { ok: true, message: 'recorded' }; });
  tables.tanker_trips.push({ id: 505, dairy_unit_id: '6', status: 'weighed' });
  tables.trip_loadings.push({ trip_id: 505, dc_number: '9999', cell_key: 'FC', quantity_litres: 1000 }, { trip_id: 505, dc_number: '9999', cell_key: 'BC', quantity_litres: 1000 });
  await receiveFile(agent, 'r1.xml', tankerXml('9999-FC', '4.00', 'rj1', '2026-12-22T11:00:00+05:30', { rejected: true }));
  assert.equal(calls.length, 0, 'not weighed yet: waits');
  tables.trip_stages.push({ trip_id: 505, stage_key: 'gross_weight', status: 'done', data: {} });
  const r = await receiveFile(agent, 'r2.xml', tankerXml('9999-FC', '4.01', 'rj2', '2026-12-22T11:05:00+05:30', { rejected: true }));
  assert.equal(calls.length, 1);
  assert.match(r.message, /QC rejected automatically for trip 505/);
  assert.equal(calls[0].payload.qc_status, 'rejected'); assert.equal(calls[0].payload.accepted, false);
  assert.equal(calls[0].payload.rejection_reason, 'Rejected in the QC analyzer (ResultsPlus): sample 9999-FC');
  assert.deepEqual(calls[0].payload.received_quality.map((x) => x.cell), ['FC'], 'only the cell that has a sample');
});

test('a rejected sample that was measured again (newest not rejected) does not reject the trip; weighing triggers QC too', async () => {
  const agent = { id: 1, unit: '6' };
  const calls = [];
  setQcRecorder(async (unit, tripId, payload) => { calls.push(payload); tables.trip_stages.push({ trip_id: tripId, stage_key: 'qc_completed', status: 'done', data: {} }); return { ok: true, message: 'recorded' }; });
  tables.tanker_trips.push({ id: 506, dairy_unit_id: '6', status: 'entered' });
  tables.trip_loadings.push({ trip_id: 506, dc_number: '4444', cell_key: 'FC', quantity_litres: 1000 });
  await receiveFile(agent, 'q0.xml', tankerXml('4444-FC', '4.00', 'rq0', '2026-12-22T12:00:00+05:30', { rejected: true }));
  await receiveFile(agent, 'q1.xml', tankerXml('4444-FC', '4.10', 'rq1', '2026-12-22T12:05:00+05:30'));
  assert.equal(calls.length, 0, 'not weighed yet');
  tables.trip_stages.push({ trip_id: 506, stage_key: 'gross_weight', status: 'done', data: {} });
  const { autoCompleteQcForTrip } = req('../dist/lib/autoQc.js');
  assert.match(await autoCompleteQcForTrip('6', 506), /QC completed automatically for trip 506/); // what the gross weight stage calls
  assert.equal(calls.length, 1); assert.equal(calls[0].qc_status, 'accepted'); assert.equal(calls[0].received_quality[0].fat, '4.1');
  assert.equal(await autoCompleteQcForTrip('6', 506), null, 'recorded once only');
});

const { deleteFilesOfDepartedTankers } = req('../dist/lib/inboxCleanup.js');
const { getFile, deleteFileContent } = req('../dist/lib/inboxStore.js');
test('the raw file of a tanker that has left is deleted, only the content; plant files and trips on the way are kept', async () => {
  const file = (id, name) => tables.inbox_files.push({ id, dairy_unit_id: '6', file_name: name, sha256: `sha-${id}`, size_bytes: 2048, content_base64: 'eA==', status: 'mapped' });
  file(9001, 'gone.xml'); file(9002, 'ontheway.xml'); file(9003, 'PKT.xml'); file(9004, 'nodc.xml'); file(9005, 'two.xml');
  tables.tanker_trips.push({ id: 601, dairy_unit_id: '6', status: 'exited' }, { id: 602, dairy_unit_id: '6', status: 'weighed' }, { id: 603, dairy_unit_id: '6', status: 'exited' }, { id: 604, dairy_unit_id: '6', status: 'exited' });
  tables.trip_loadings.push({ trip_id: 601, dc_number: '0701', cell_key: 'FC', quantity_litres: 1 }, { trip_id: 602, dc_number: '702', cell_key: 'FC', quantity_litres: 1 }, { trip_id: 603, dc_number: '705', cell_key: 'FC', quantity_litres: 1 }, { trip_id: 604, dc_number: '705', cell_key: 'BC', quantity_litres: 1 });
  const res = (file_id, dc, key) => tables.qc_analyzer_results.push({ dairy_unit_id: '6', sample_number: `s${file_id}`, dc_number: dc, dc_key: key, inbox_file_id: file_id, results: [] });
  res(9001, '701', '701'); res(9002, '702', '702'); res(9003, null, null); res(9004, '7999', '7999'); res(9005, '705', '705');
  const out = await deleteFilesOfDepartedTankers();
  const by = (id) => tables.inbox_files.find((x) => x.id === id);
  assert.deepEqual(out, { files: 2, kb: 4 }, 'gone.xml (0701 = 701) and two.xml (both trips of DC 705 have left)');
  assert.equal(by(9001).content_base64, null); assert.ok(by(9001).content_deleted_at);
  assert.equal(by(9005).content_base64, null);
  for (const id of [9002, 9003, 9004]) assert.equal(by(id).content_base64, 'eA==', `file ${id} stays`);
  assert.equal(by(9001).sha256, 'sha-9001', 'the row stays, so the same file again is still a duplicate');
  assert.deepEqual(await deleteFilesOfDepartedTankers(), { files: 0, kb: 0 }, 'nothing more the second time');
  await assert.rejects(getFile('6', 9001), /has been deleted/);
  tables.tanker_trips.find((t) => t.id === 602).status = 'exited';
  assert.equal((await deleteFilesOfDepartedTankers()).files, 1, 'the trip left: its file goes now');
});

test('a file of no tanker is kept for 7 days, then deleted; a tanker on the way keeps its file however old', async () => {
  tables.inbox_files.length = 0; tables.qc_analyzer_results.length = 0;
  const now = Date.parse('2026-12-28T00:00:00Z');
  const file = (id, days) => tables.inbox_files.push({ id, dairy_unit_id: '6', size_bytes: 1024, content_base64: 'eA==', received_at: new Date(now - days * 86_400_000).toISOString() });
  file(9201, 8); file(9202, 8); file(9203, 8); file(9204, 6); file(9205, 30); file(9206, 8);
  tables.tanker_trips.push({ id: 701, dairy_unit_id: '6', status: 'weighed' });
  tables.trip_loadings.push({ trip_id: 701, dc_number: '8801', cell_key: 'FC', quantity_litres: 1 });
  const res = (file_id, key) => tables.qc_analyzer_results.push({ dairy_unit_id: '6', dc_number: key, dc_key: key, inbox_file_id: file_id });
  res(9201, null); res(9202, '8899'); res(9204, null); res(9205, '8801'); res(9206, null); res(9206, '8801'); // 9203 has no sample at all
  assert.deepEqual(await deleteFilesOfDepartedTankers(now), { files: 3, kb: 3 }, 'plant sample, unknown DC and unreadable file');
  assert.deepEqual(tables.inbox_files.filter((x) => x.content_base64).map((x) => x.id), [9204, 9205, 9206]);
});

test('a file can be deleted by hand: only its content, only in its own unit', async () => {
  tables.inbox_files.push({ id: 9100, dairy_unit_id: '6', file_name: 'hand.xml', sha256: 'sha-9100', size_bytes: 10, content_base64: 'eA==', status: 'mapped' });
  await assert.rejects(deleteFileContent('9', 9100), /not found/, 'another unit cannot delete it');
  assert.equal(tables.inbox_files.find((x) => x.id === 9100).content_base64, 'eA==');
  assert.deepEqual(await deleteFileContent('6', 9100), { ok: true });
  const r = tables.inbox_files.find((x) => x.id === 9100);
  assert.equal(r.content_base64, null); assert.ok(r.content_deleted_at); assert.equal(r.sha256, 'sha-9100');
  await assert.rejects(getFile('6', 9100), /deleted/);
});

test('a newer test updates a recorded QC (that cell only, decision unchanged); an older or re-read one does not', async () => {
  const { setQcUpdater, autoCompleteQcForTrip } = req('../dist/lib/autoQc.js');
  for (const k of ['qc_analyzer_results', 'tanker_trips', 'trip_loadings', 'trip_stages']) tables[k].length = 0;
  const calls = [];
  setQcUpdater(async (unit, tripId, changes, reason) => { calls.push({ tripId, changes, reason }); return { ok: true, message: 'corrected' }; });
  tables.tanker_trips.push({ id: 7, dairy_unit_id: '6', status: 'exited' });
  tables.trip_loadings.push({ trip_id: 7, dc_number: '900', cell_key: 'FC', quantity_litres: 1000 }, { trip_id: 7, dc_number: '900', cell_key: 'BC', quantity_litres: 3000 });
  tables.trip_stages.push({ trip_id: 7, stage_key: 'qc_completed', status: 'done', data: { received_quality: [{ cell: 'FC', fat: '4', snf: '8', qty: '1000', temp: '4' }, { cell: 'BC', fat: '4', snf: '8', qty: '3000' }] } });
  const add = (n, at, fat) => tables.qc_analyzer_results.push({ dairy_unit_id: '6', sample_number: n, dc_number: '900', dc_key: '900', cell: 'BC', analysed_at: at, fat_pct: fat, snf_pct: 8.4, is_ignored: false, is_control: false, is_rejected: false, results: [] });
  add('900-BC', '2026-12-20T05:00:00.000Z', 5);
  const sample = { sample_number: '900-BC', analysed_at: '2026-12-20T05:00:00.000Z', cell: 'BC' };
  assert.equal(await autoCompleteQcForTrip('6', 7), null, 'no new sample: left alone');
  assert.match(await autoCompleteQcForTrip('6', 7, sample), /QC updated/);
  const c = calls[0].changes;
  assert.deepEqual(c.received_quality.map((r) => [r.cell, r.fat, r.temp]), [['FC', '4', '4'], ['BC', '5', undefined]]);
  assert.equal(c.received_fat_pct, 4.75);
  assert.equal(c.qc_status, undefined);
  assert.equal(c.analyzer_readings.BC.sample_number, '900-BC');
  add('900-BC', '2026-12-20T06:00:00.000Z', 6);
  assert.equal(await autoCompleteQcForTrip('6', 7, sample), null, 'an older test arriving late changes nothing');
  assert.equal(calls.length, 1);
});
