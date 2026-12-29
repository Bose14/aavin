// Keeps every dashboard page built from the shared pieces (see docs/ui-structure.md).
// When one of these fails, use the shared component instead of copying a style or a helper.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? walk(p) : p.endsWith('.tsx') ? [p] : [];
});
const files = [...walk(path.join(src, 'pages')), ...walk(path.join(src, 'components'))]
  .map((p) => ({ rel: path.relative(src, p).split(path.sep).join('/'), text: fs.readFileSync(p, 'utf8') }));
const offenders = (re, allow = []) => files.filter((f) => re.test(f.text) && !allow.some((a) => (a.endsWith('/') ? f.rel.startsWith(a) : f.rel === a))).map((f) => f.rel);

// Large legacy screens that still hand-build their tables. Move one to DataTable / data-grid, then delete it from this list.
const LEGACY_RAW_TABLES = [
  'components/CcToCcForm.tsx', 'components/TankerDetailsModal.tsx',
  'pages/plant/GateOperations.tsx', 'pages/plant/QCLab.tsx', 'pages/plant/UnloadingBay.tsx',
  'pages/plant/gate/', 'pages/plant/qc/', 'pages/plant/unloading/', // the step components split out of those three pages
];

test('tables use DataTable (lists) or className="data-grid" (entry grids), never an inline-styled <table>', () => {
  assert.deepEqual(offenders(/<table style=/, LEGACY_RAW_TABLES), []);
});

// Report and statement screens show their table through DataTable (paginate={false} for a one-page statement, headerGroups for grouped headers).
const DATATABLE_REPORTS = [
  'components/SheetReportPage.tsx', 'pages/admin/AdminMilkAck.tsx', 'pages/admin/AdminQqReport.tsx',
  'pages/production/ProductionReceiptRegister.tsx', 'pages/production/MfgDailyLedger.tsx',
];
test('report and statement screens use DataTable, not a hand-built <table>', () => {
  for (const rel of DATATABLE_REPORTS) {
    const f = files.find((x) => x.rel === rel);
    assert.ok(f, `${rel} exists`);
    assert.ok(/<DataTable/.test(f.text), `${rel} uses DataTable`);
    assert.ok(!/<table/.test(f.text), `${rel} has no hand-built <table>`);
  }
});

test('no per-page copies of table cell style objects (cell / td / th / left / box / inp)', () => {
  assert.deepEqual(offenders(/^\s*const (cell|td|th|tl|left|box|inp) = \{/m), []);
});

test('date and number formatting come from lib/format.ts, not local copies', () => {
  assert.deepEqual(offenders(/^\s*const (ddmmyyyy|ddmm) = /m), []);
});

test('filter rows use the rf-bar / rf-field classes, not a re-typed inline style', () => {
  assert.deepEqual(offenders(/display: 'grid', gap: 2, fontSize: '0\.75rem', color: 'var\(--text-muted\)'/), []);
});

test('every page starts from <Page> and <PageHeader>', () => {
  const pages = files.filter((f) => f.rel.startsWith('pages/') && !['pages/Login.tsx', 'pages/ChangePassword.tsx', 'pages/admin/AdminUsers.tsx'].includes(f.rel));
  const missing = pages.filter((f) => /export default function/.test(f.text) && !/<PageHeader|<SheetReportPage/.test(f.text)).map((f) => f.rel);
  assert.deepEqual(missing, []);
});

test('confirmations are asked inside the application (ConfirmDialog), never with the browser alert box', () => {
  assert.deepEqual(offenders(/window\.confirm\(|\balert\(|window\.prompt\(/), []);
});

test('Separation is the process chart screen: it reads /mfg/process-charts and no longer posts old-style separations', () => {
  const sep = files.find((f) => f.rel === 'pages/production/MfgSeparation.tsx');
  assert.ok(sep && /\/mfg\/process-charts/.test(sep.text) && /ProcessChartEditor/.test(sep.text));
  assert.ok(!/\/mfg\/separations/.test(sep.text));
});
