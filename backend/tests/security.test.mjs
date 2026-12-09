import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { bmcFilter } = require('../dist/middleware/scope.js');
const { rateLimit } = require('../dist/middleware/rateLimit.js');
const { numericParams } = require('../dist/middleware/idParams.js');
const { fail } = require('../dist/lib/http.js');

const reqOf = (role, bmc_id = null) => ({ profile: { role, bmc_id } });
const fakeRes = () => {
  const r = { code: 200, body: null, headers: {} };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  return r;
};

test('a BMC login is always limited to its own BMC, whatever it asks for', () => {
  assert.equal(bmcFilter(reqOf('bmc', '7'), '9'), '7');
  assert.equal(bmcFilter(reqOf('bmc', 7), null), '7');
});

test('a BMC login with no BMC linked matches nothing (never everything)', () => {
  assert.equal(bmcFilter(reqOf('bmc', null), '9'), '0');
});

test('other roles see every BMC unless they narrow it', () => {
  assert.equal(bmcFilter(reqOf('admin'), undefined), null);
  assert.equal(bmcFilter(reqOf('admin'), '12'), '12');
  assert.equal(bmcFilter(reqOf('qc'), ''), null);
});

test('rate limit answers 429 with Retry-After once a client goes over', () => {
  const limit = rateLimit({ max: 2 });
  const req = { ip: '1.1.1.1', path: '/x', method: 'GET' };
  let passed = 0;
  const next = () => { passed += 1; };
  limit(req, fakeRes(), next); limit(req, fakeRes(), next);
  const res = fakeRes();
  limit(req, res, next);
  assert.equal(passed, 2);
  assert.equal(res.code, 429);
  assert.ok(res.headers['Retry-After']);
  const other = fakeRes();
  limit({ ip: '2.2.2.2', path: '/x', method: 'GET' }, other, next);
  assert.equal(passed, 3, 'another client is not affected');
});

test('rate limit skips requests the skip function allows', () => {
  const limit = rateLimit({ max: 1, skip: (r) => r.method === 'GET' });
  let passed = 0;
  for (let i = 0; i < 5; i++) limit({ ip: '3.3.3.3', path: '/x', method: 'GET' }, fakeRes(), () => { passed += 1; });
  assert.equal(passed, 5);
});

test('numeric id params: digits pass, everything else is a 400', () => {
  let handler;
  numericParams({ param: (_n, h) => { handler = h; } }, 'id');
  const ok = []; const call = (v) => { const res = fakeRes(); handler({}, res, () => ok.push(v), v); return res; };
  call('123');
  assert.deepEqual(ok, ['123']);
  for (const bad of ['abc', '1;drop', '-1', '1.5', '', '9'.repeat(30)]) assert.equal(call(bad).code, 400, bad);
});

test('fail() passes known errors through and hides everything else', () => {
  class Known extends Error { constructor(m) { super(m); this.status = 409; } }
  const noisy = console.error; const warn = console.warn; console.error = () => {}; console.warn = () => {};
  try {
    const a = fakeRes(); fail(a, { method: 'GET', originalUrl: '/x' }, new Known('Day is closed'), Known);
    assert.equal(a.code, 409); assert.equal(a.body.error, 'Day is closed');
    const b = fakeRes(); fail(b, { method: 'GET', originalUrl: '/x' }, new Error('relation "secret_table" does not exist'), Known);
    assert.equal(b.code, 500); assert.ok(!JSON.stringify(b.body).includes('secret_table'));
  } finally { console.error = noisy; console.warn = warn; }
});

test('the cron secret must match exactly, and nothing passes when none is set', () => {
  const { cronSecretMatches } = require('../dist/lib/cronAuth.js');
  assert.equal(cronSecretMatches('anything', undefined), false);
  assert.equal(cronSecretMatches('anything', ''), false);
  assert.equal(cronSecretMatches(undefined, 'right-secret'), false);
  assert.equal(cronSecretMatches('wrong-secret', 'right-secret'), false);
  assert.equal(cronSecretMatches('right-secret', 'right-secret'), true);
});
