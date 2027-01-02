import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/lib/transferStore.ts', import.meta.url), 'utf8');

test('the dashboard milk stock comes from the dairy stock ledger, not the old production ledger', () => {
  assert.match(src, /from\('v_mfg_stock'\)/);
  assert.match(src, /syncWholeMilkStock\(dairyUnitId\)/);
  assert.doesNotMatch(src, /loadLedger|production_stock_lines|production_ledger_openings/);
});
