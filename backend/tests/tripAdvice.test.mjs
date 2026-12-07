import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';
const { buildDispatchAckRows } = createRequire(import.meta.url)('../dist/lib/tripDetails.js');

test('trip details show each BMC\'s advice number next to its DC number', () => {
  const loadings = [
    { bmc_id: 32, dc_number: '10637', advice_no: '016197', cell_key: 'FC', quantity_litres: 2039, fat_pct: 4.3, snf_pct: 8.4 },
    { bmc_id: 32, dc_number: '10637', advice_no: '016197', cell_key: 'BC', quantity_litres: 2785, fat_pct: 4.3, snf_pct: 8.4 },
    { bmc_id: 20, dc_number: '10637', advice_no: '016564', cell_key: 'FC', quantity_litres: 5061, fat_pct: 4.5, snf_pct: 8.4 },
  ];
  const bmcs = new Map([['32', { name: 'VADUGAM', code: '32' }], ['20', { name: 'R.PUDUPATTI', code: '34' }]]);
  const rows = buildDispatchAckRows(loadings, [], bmcs, undefined);
  assert.deepEqual(rows.map((r) => [r.bmc_name, r.dc_number, r.advice_no]), [['VADUGAM', '10637', '016197'], ['R.PUDUPATTI', '10637', '016564']]);
});
