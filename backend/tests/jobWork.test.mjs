import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dispatchLine, entryProblem, jobBalance, kindsFor } from '../dist/lib/jobWork.js';

const line = (kind, qty, cancelled = false) => ({ kind, qty, cancelled });
const both = { owner_unit_id: 6, converter_unit_id: 8 };

test('job work: each side makes only its own entries, and a third dairy none', () => {
  assert.deepEqual(kindsFor(both, 6), ['accepted']); // what is sent comes from the tanker dispatch
  assert.deepEqual(kindsFor(both, 8), ['received', 'used', 'made', 'returned']);
  assert.deepEqual(kindsFor(both, 10), []);
});

test('job work: balance between two dairies, cancelled entries not counted', () => {
  const b = jobBalance(both, [line('sent', 1000), line('received', 990), line('used', 600), line('made', 80), line('returned', 50), line('accepted', 30), line('used', 999, true)]);
  assert.deepEqual([b.material_left, b.made_left, b.on_the_way, b.back_on_the_way], [390, 30, 10, 20]);
});

test('job work: an outside converter records nothing, so what was sent is with them', () => {
  const b = jobBalance({ owner_unit_id: 6, converter_unit_id: null }, [line('sent', 500)]);
  assert.deepEqual([b.material_left, b.on_the_way], [500, 0]);
  assert.equal(entryProblem({ owner_unit_id: 6, converter_unit_id: null }, 6, 'accepted', 40, b), null);
});

test('job work: cannot use, send back or take back more than there is', () => {
  const b = jobBalance(both, [line('sent', 100), line('received', 100), line('used', 100), line('made', 10)]);
  assert.match(entryProblem(both, 8, 'used', 1, b), /material is left/);
  assert.match(entryProblem(both, 8, 'returned', 11, b), /not yet sent back/);
  assert.match(entryProblem(both, 6, 'accepted', 1, b), /sent back to you/);
  assert.match(entryProblem(both, 6, 'used', 1, b), /other side/);
});

test('job work: a conversion tanker dispatch is the material sent', () => {
  const l = dispatchLine({ ref: 'transfer:4', date: '2026-12-29', destination: 'Salem', material: 'Whole Milk', vehicle: 'TN28A1', dc_number: '77', litres: 9000, fat_pct: 4, snf_pct: 8.5 });
  assert.deepEqual([l.kind, l.qty, l.unit, l.remarks, l.mine], ['sent', 9000, 'L', 'TN28A1, DC 77', false]);
  assert.equal(jobBalance({ owner_unit_id: 6, converter_unit_id: null }, [l]).sent, 9000);
});
