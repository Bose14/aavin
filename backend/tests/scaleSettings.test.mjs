import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

const rows = [];
const builder = () => {
  let op = 'select'; let payload = null;
  const o = {
    select: () => o, eq: () => o,
    upsert: (p) => { op = 'upsert'; payload = p; return o; },
    maybeSingle: async () => ({ data: rows[0] ? { ...rows[0] } : null, error: null }),
    then: (res) => { if (op === 'upsert') { rows[0] = payload; } return Promise.resolve({ data: null, error: null }).then(res); },
  };
  return o;
};
const req = createRequire(import.meta.url);
const sp = fileURLToPath(new URL('../dist/supabase.js', import.meta.url));
req.cache[sp] = { id: sp, filename: sp, loaded: true, exports: { supabase: { from: builder } } };
const { getScaleSettings, saveScaleSettings, DEFAULT_SCALE } = req('../dist/lib/scaleSettings.js');

test('a unit that never set the indicator gets the defaults, switched off', async () => {
  const s = await getScaleSettings('6');
  assert.deepEqual(s, DEFAULT_SCALE); assert.equal(s.enabled, false);
});

test('saving the indicator settings validates them and stores them for the unit', async () => {
  const saved = await saveScaleSettings('6', 'Admin', { baud_rate: '4800', data_bits: 7, stop_bits: 1, parity: 'even', flow_control: 'none', weight_pick: 2, reverse_digits: true, usb_vendor_id: 1027, usb_product_id: 24577 });
  assert.equal(saved.baud_rate, 4800); assert.equal(saved.parity, 'even'); assert.equal(saved.enabled, true); assert.equal(saved.usb_vendor_id, 1027);
  assert.equal(rows[0].dairy_unit_id, '6'); assert.equal(rows[0].updated_by, 'Admin');
  const back = await getScaleSettings('6');
  assert.equal(back.baud_rate, 4800); assert.equal(back.reverse_digits, true);
  assert.equal(saved.end_char, ''); assert.equal(saved.consistency_count, 5); assert.equal(saved.dtr, true); assert.equal(saved.rts, false);
  const more = await saveScaleSettings('6', 'Admin', { baud_rate: 9600, data_bits: 8, stop_bits: 1, parity: 'none', flow_control: 'none', end_char: '\\r', start_char: '\\x02', consistency_count: 100, receive_timeout_s: 30, dtr: true, rts: true });
  assert.equal(more.end_char, '\\r'); assert.equal(more.consistency_count, 100); assert.equal(more.receive_timeout_s, 30); assert.equal(more.rts, true);
});

test('bad values are refused with a message, nothing is stored', async () => {
  rows.length = 0;
  const base = { baud_rate: 9600, data_bits: 8, stop_bits: 1, parity: 'none', flow_control: 'none' };
  await assert.rejects(saveScaleSettings('6', 'A', { ...base, baud_rate: 12 }), /Baud rate/);
  await assert.rejects(saveScaleSettings('6', 'A', { ...base, data_bits: 6 }), /Data bits/);
  await assert.rejects(saveScaleSettings('6', 'A', { ...base, parity: 'mark' }), /Parity/);
  await assert.rejects(saveScaleSettings('6', 'A', { ...base, weight_pick: 9 }), /Weight number/);
  await assert.rejects(saveScaleSettings('6', 'A', { ...base, consistency_count: 0 }), /Consistency count/);
  await assert.rejects(saveScaleSettings('6', 'A', { ...base, end_char: 'x'.repeat(20) }), /End character/);
  assert.equal(rows.length, 0);
});
