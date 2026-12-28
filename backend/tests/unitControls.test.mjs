import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { normalizeUnitFeatures, unitControlPatch, pausedMessage } = require('../dist/lib/unitFeatures');
const { requireFeature } = require('../dist/middleware/requireFeature');

test('a feature is on unless switched off, and unknown keys are dropped', () => {
  const f = normalizeUnitFeatures({ production: false, hack: true });
  assert.equal(f.production, false);
  assert.equal(f.analytics, true);
  assert.equal('hack' in f, false);
});

test('pause, resume, features and announcement make only their own change', () => {
  const now = new Date('2026-12-28T10:00:00Z');
  assert.deepEqual(unitControlPatch({ is_active: false, paused_reason: ' Due ' }, {}, now).patch, { is_active: false, paused_at: now.toISOString(), paused_reason: 'Due', paused_until: null });
  assert.deepEqual(unitControlPatch({ is_active: true, paused_reason: 'old' }, {}).patch, { is_active: true, paused_at: null, paused_reason: null, paused_until: null });
  const features = unitControlPatch({ features: { analytics: false } }, { production: false });
  assert.equal(features.action, 'features');
  assert.equal(features.patch.features.production, false, 'earlier switches are kept');
  assert.equal(features.patch.features.analytics, false);
  assert.deepEqual(unitControlPatch({ announcement: '  ' }, {}).patch, { announcement: null, announcement_until: null });
  assert.equal(unitControlPatch({ name: 'x', role: 'admin' }, {}), null);
  assert.match(pausedMessage(null), /paused/);
});

test('a switched-off module is refused, except to the super admin', () => {
  const run = (profile) => {
    let status = 200;
    requireFeature('production')({ profile }, { status: (s) => { status = s; return { json: () => {} }; } }, () => {});
    return status;
  };
  assert.equal(run({ unit_features: { production: false } }), 403);
  assert.equal(run({ unit_features: { production: false }, is_super_admin: true }), 200);
  assert.equal(run({ unit_features: { production: true } }), 200);
});
