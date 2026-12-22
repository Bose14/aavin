import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

// tiny in-memory supabase: select/eq/is/maybeSingle/single/insert/update
const tables = { agent_keys: [], inbox_files: [] };
let seq = 0;
const from = (t) => {
  let op = 'select'; let payload; const f = [];
  const run = () => {
    const match = (r) => f.every(([k, v]) => (v === null ? r[k] == null : String(r[k]) === String(v)));
    if (op === 'insert') { const r = { id: ++seq, ...payload }; tables[t].push(r); return [r]; }
    if (op === 'update') { const hit = tables[t].filter(match); hit.forEach((r) => Object.assign(r, payload)); return hit; }
    return tables[t].filter(match);
  };
  const o = {
    select: () => o, eq: (k, v) => { f.push([k, v]); return o; }, is: (k, v) => { f.push([k, v]); return o; },
    in: () => o, order: () => o, limit: () => o, gte: () => o, lte: () => o,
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
const { receiveFile, cleanFileName } = req('../dist/lib/inboxStore.js');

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
