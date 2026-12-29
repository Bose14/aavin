import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'x';
const { typedList } = await import('../dist/lib/productRegisterStore.js');

test('typed entries: both pages\' entries are listed, and a reversed one is marked', () => {
  const row = (id, doc_type, date, extra = {}) => ({ id, entry_date: date, product_id: 1, movement_type: 'LOCAL_SALE', doc_type, doc_id: null, qty_kg: -5, qty_l: null, qty_nos: 0, note: null, ...extra });
  const list = typedList([row(1, 'manual', '2026-12-01'), row(2, 'product_ledger', '2026-12-02'), row(3, 'product_ledger_cancel', '2026-12-01', { doc_id: 1, qty_kg: 5 })], [{ id: 1, name: 'Ghee', unit: 'KG' }]);
  assert.deepEqual(list.map((e) => [e.id, e.product, e.qty, e.cancelled]), [[2, 'Ghee', 5, false], [1, 'Ghee', 5, true]]);
});
