import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';
const req = createRequire(import.meta.url);
const { beyondNorm } = req('../dist/lib/excelRed.js');
const { overNorm } = req('../dist/lib/stg.js');

test('only a loss past the norm counts: gains and losses within it do not', () => {
  assert.equal(beyondNorm(-6, 1000, 0.5), true);
  assert.equal(beyondNorm(-5, 1000, 0.5), false);
  assert.equal(beyondNorm(-4, 1000, 0.5), false);
  assert.equal(beyondNorm(20, 1000, 0.5), false);
  assert.equal(beyondNorm(-0.51, 100, 0.5), true);
  assert.equal(beyondNorm(-1, 0, 0.5), false);
});

test('an STG loss line is judged against its block total and norm', () => {
  const line = (label, kg_fat) => ({ label, kg_fat });
  const block = { receipts: [line('Grand Total', 200)], disposals: [line('CMPDD Norms %', 0.5)] };
  assert.equal(overNorm(block, line('Loss/Gain', -2), 'kg_fat'), true);
  assert.equal(overNorm(block, line('Loss/Gain', -0.5), 'kg_fat'), false);
  assert.equal(overNorm(block, line('Loss/Gain %', -1), 'kg_fat'), true);
  assert.equal(overNorm(block, line('Loss/Gain', -2), 'fat'), false);
});
