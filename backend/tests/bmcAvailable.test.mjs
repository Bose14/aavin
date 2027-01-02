import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL ||= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.abc';
const { bmcAvailable } = await import('../dist/lib/tripStore.js');

const shift = (bmc_id, collection_date, s, litres) => ({ bmc_id, collection_date, shift: s, litres });

test('milk at a BMC is last evening plus today, less what was loaded today', () => {
  const shifts = [shift(1, '2027-01-01', 'M', 900), shift(1, '2027-01-01', 'E', 400), shift(1, '2027-01-02', 'M', 500)];
  assert.deepEqual(bmcAvailable(shifts, [{ bmc_id: '1', quantity_litres: 300 }], '2027-01-02'), { collected: 900, dispatched: 300, available: 600 });
});

test('one BMC loading more than it holds does not eat into another BMC', () => {
  const shifts = [shift(1, '2027-01-02', 'M', 100), shift(2, '2027-01-02', 'M', 200)];
  assert.equal(bmcAvailable(shifts, [{ bmc_id: 1, quantity_litres: 500 }], '2027-01-02').available, 200);
});
