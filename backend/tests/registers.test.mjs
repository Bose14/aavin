import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRows, summarise } from '../dist/lib/registers.js';

test('register lines are checked; blank lines are skipped', () => {
  const ok = readRows('consumables', [{ name: 'Curd film', unit: 'Kg', qty: '12.5' }, { name: '', qty: '3' }]);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.rows, [{ name: 'Curd film', data: { unit: 'Kg', qty: 12.5 } }]);
  assert.match(readRows('consumables', [{ name: 'Acid', unit: 'L' }]).errors[0], /used today/);
  assert.match(readRows('attendance', [{ name: 'Ravi', status: 'Here' }]).errors[0], /status/);
  assert.match(readRows('attendance', [{ name: 'Ravi', status: 'Present' }, { name: 'ravi', status: 'Leave' }]).errors[0], /twice/);
  assert.equal(readRows('crates', [{ name: 'TN28', sent: 10, returned: 9 }, { name: 'TN28', sent: 5, returned: 5 }]).rows.length, 2);
});

test('period summary adds crates and penalty and leaves cancelled lines out', () => {
  const e = { entry_date: '2026-12-01', name: 'TN28', cancelled: false, data: { sent: 100, returned: 90, penalty: 50 } };
  const [r] = summarise('crates', [e, { ...e, entry_date: '2026-12-02' }, { ...e, cancelled: true }]);
  assert.deepEqual([r.sent, r.returned, r.pending, r.penalty, r.days], [200, 180, 20, 100, 2]);
  const [a] = summarise('attendance', [{ ...e, name: 'Ravi', data: { status: 'Leave' } }]);
  assert.deepEqual([a.Leave, a.Present], [1, 0]);
});
