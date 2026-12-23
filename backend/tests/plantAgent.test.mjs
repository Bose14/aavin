import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

// tiny in-memory supabase: select/eq/is/maybeSingle/single/insert/update
const tables = { agent_keys: [], inbox_files: [], qc_analyzer_results: [] };
let seq = 0;
const from = (t) => {
  let op = 'select'; let payload; let keys = []; const f = [];
  const run = () => {
    const match = (r) => f.every(([k, v]) => (v === null ? r[k] == null : String(r[k]) === String(v)));
    if (op === 'insert') { const r = { id: ++seq, ...payload }; tables[t].push(r); return [r]; }
    if (op === 'upsert') { const hit = tables[t].find((r) => keys.every((k) => String(r[k]) === String(payload[k]))); if (hit) { Object.assign(hit, payload); return [hit]; } const r = { id: ++seq, ...payload }; tables[t].push(r); return [r]; }
    if (op === 'update') { const hit = tables[t].filter(match); hit.forEach((r) => Object.assign(r, payload)); return hit; }
    return tables[t].filter(match);
  };
  const o = {
    select: () => o, eq: (k, v) => { f.push([k, v]); return o; }, is: (k, v) => { f.push([k, v]); return o; },
    in: () => o, order: () => o, limit: () => o, gte: () => o, lte: () => o,
    ilike: () => o,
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
const sampleXml = (over = {}) => `<?xml version="1.0" encoding="utf-16"?><Samples><Sample><Id>${over.id ?? 'guid-1'}</Id><ClientName>ResultsPlus</ClientName><SampleNumber>${over.no ?? 'HMST2'}</SampleNumber><LongDate>2026-12-22T08:02:57+05:30</LongDate><AnalysisEnd>2026-12-22T08:02:57.15+05:30</AnalysisEnd><InstrumentSerialNumber>FRA92300</InstrumentSerialNumber><InstrumentModel>LactoScope FT-A</InstrumentModel><AnalysisProfileName>STD Milk</AnalysisProfileName><IsControlSample>false</IsControlSample><IsIgnored>false</IsIgnored><IsRejected>false</IsRejected><SampleParameters>${param('Fat', '% m/m', over.fat ?? '4.46', over.fatWarn ?? '')}${param('Solid non fat', '% m/m', '8.41')}${param('Protein', '% m/m', '3.5')}${param('pH', '-', '6.53')}${param('FFA', 'meq/100g fat', '0', 'Out of range')}${param('Total solids', '% m/m', null)}</SampleParameters></Sample></Samples>`;
const utf16 = (t) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(t, 'utf16le')]);

test('a ResultsPlus UTF-16 file is read: sample number, time, the parameter values (not their replicates); a flagged or empty value is left out', () => {
  const s = parseAnalyzerSample(decodeXml(utf16(sampleXml())));
  assert.equal(s.sample_number, 'HMST2');
  assert.equal(s.analysed_at, '2026-12-22T02:32:57.150Z');
  assert.equal(s.instrument_model, 'LactoScope FT-A');
  assert.deepEqual(s.values.map((v) => v.name), ['Fat', 'Solid non fat', 'Protein', 'pH', 'FFA', 'Total solids']);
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
