import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(__dirname, '../src');
const require = createRequire(import.meta.url);
const ts = require('../../backend/node_modules/typescript');

// Transpile & execute local TS/TSX modules in-memory using frontend's installed TypeScript compiler
function createTsLoader() {
  const cache = new Map();
  const mockApi = {
    get: async () => ({ data: {}, headers: {} }),
    post: async () => ({ data: {}, headers: {} }),
    patch: async () => ({ data: {}, headers: {} }),
    put: async () => ({ data: {}, headers: {} }),
    delete: async () => ({ data: {}, headers: {} }),
  };

  function resolveFile(baseDir, spec) {
    const raw = path.resolve(baseDir, spec);
    const candidates = [
      raw,
      `${raw}.ts`,
      `${raw}.tsx`,
      path.join(raw, 'index.ts'),
      path.join(raw, 'index.tsx'),
    ];
    return candidates.find(c => fs.existsSync(c) && fs.statSync(c).isFile()) ?? null;
  }

  function loadFile(absPath) {
    if (cache.has(absPath)) return cache.get(absPath).exports;

    // Stub axios client / supabase to avoid import.meta.env during pure unit & SSR tests
    if (absPath.endsWith(`${path.sep}lib${path.sep}api.ts`)) {
      return { default: mockApi, __esModule: true };
    }
    if (absPath.endsWith(`${path.sep}supabase.ts`)) {
      const mockChain = () => ({
        select: () => mockChain(),
        order: () => Promise.resolve({ data: [], error: null }),
        eq: () => mockChain(),
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
        single: () => Promise.resolve({ data: null, error: null }),
      });
      return {
        supabase: {
          from: () => mockChain(),
          auth: { getUser: () => Promise.resolve({ data: { user: null }, error: null }) },
        },
        __esModule: true,
      };
    }

    const source = fs.readFileSync(absPath, 'utf8').replaceAll('import.meta.env', '({})');
    const transpiled = ts.transpileModule(source, {
      fileName: absPath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText;

    const mod = new Module(absPath);
    cache.set(absPath, mod);

    const localRequire = (spec) => {
      if (spec.startsWith('.')) {
        const target = resolveFile(path.dirname(absPath), spec);
        if (target) return loadFile(target);
      }
      return require(spec);
    };

    const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled);
    fn(mod.exports, localRequire, mod, absPath, path.dirname(absPath));
    return mod.exports;
  }

  return (relPath) => loadFile(path.join(srcDir, relPath));
}

const loadTsModule = createTsLoader();

test('frontend formatters enforce dd-mm-yyyy, 2-dec fat/snf, Indian ₹ grouping & phone validation', () => {
  const fmt = loadTsModule('lib/format.ts');
  assert.equal(fmt.formatDateDDMMYYYY('2026-11-12'), '12-11-2026');
  assert.equal(fmt.formatFatSnf(4.5), '4.50');
  assert.equal(fmt.formatFatSnf(8, true), '8.00%');
  assert.equal(fmt.formatINR(125000), '₹1,25,000');
  assert.equal(fmt.formatINR(-1930), '-₹1,930');
  assert.equal(fmt.formatCompactINR(2000), '₹2k');
  assert.equal(fmt.formatLitres(250, 1), '250.0 Lit');
  assert.equal(fmt.normalizeIndianPhone('9876543210'), '+91 98765 43210');
  assert.equal(fmt.calcRateFromChart(4.2, 8.5), 30);
});

test('escapeHtml turns markup in stored values into plain text for print windows', () => {
  const fmt = loadTsModule('lib/format.ts');
  assert.equal(fmt.escapeHtml('<b>EMPTY</b> & "tanker" \'1\''), '&lt;b&gt;EMPTY&lt;/b&gt; &amp; &quot;tanker&quot; &#39;1&#39;');
  assert.equal(fmt.escapeHtml(null), '');
  assert.equal(fmt.escapeHtml(12), '12');
});

test('English and Tamil translation dictionaries share identical keys and non-empty strings', () => {
  const tr = loadTsModule('i18n/translations.ts');
  const enKeys = Object.keys(tr.TRANSLATIONS.en);
  const taKeys = Object.keys(tr.TRANSLATIONS.ta);
  assert.deepEqual(enKeys, taKeys);
  for (const k of enKeys) {
    assert.ok(tr.TRANSLATIONS.en[k].length > 0, `Missing EN text for ${k}`);
    assert.ok(tr.TRANSLATIONS.ta[k].length > 0, `Missing TA text for ${k}`);
  }
});

test('UI primitives & DataTable render empty state CTA, sticky table & totals row via SSR', () => {
  const { StatCard } = loadTsModule('components/StatCard.tsx');
  const { ConfirmDialog, InfoTooltip, StatusBadge } = loadTsModule('components/UiPrimitives.tsx');
  const { DataTable } = loadTsModule('components/DataTable.tsx');

  const cardHtml = renderToStaticMarkup(
    React.createElement(StatCard, {
      label: 'Net Profit',
      value: '₹12,500',
      valueTone: 'positive',
      tooltip: 'Revenue minus cost',
      onClick: () => {},
    }),
  );
  assert.ok(cardHtml.includes('₹12,500'));
  assert.ok(cardHtml.includes('stat-card-clickable'));

  const modalHtml = renderToStaticMarkup(
    React.createElement(ConfirmDialog, {
      open: true,
      title: 'Deactivate Rasipuram?',
      message: 'Deactivate Rasipuram? Its 2 users will not be able to log in.',
      danger: true,
      onConfirm: () => {},
      onCancel: () => {},
    }),
  );
  assert.ok(modalHtml.includes('Deactivate Rasipuram?'));

  const tableHtml = renderToStaticMarkup(
    React.createElement(DataTable, {
      rows: [],
      columns: [{ key: 'date', header: 'Date', render: r => r.date }],
      getRowKey: r => r.id,
      emptyMessage: 'No data for this period. Add first entry',
      emptyActionLabel: 'Add First Entry',
      onEmptyAction: () => {},
    }),
  );
  assert.ok(tableHtml.includes('No data for this period. Add first entry'));
  assert.ok(tableHtml.includes('Add First Entry'));
  assert.ok(tableHtml.includes('desktop-table-wrap'));
  assert.ok(tableHtml.includes('mobile-cards-list'));

  const populatedTableHtml = renderToStaticMarkup(
    React.createElement(DataTable, {
      rows: [{ id: 'row-1', date: '12-11-2026', qty: '100.0 L' }],
      columns: [
        { key: 'date', header: 'Date', render: r => r.date, footerCell: React.createElement('strong', null, 'Totals (1)') },
        { key: 'qty', header: 'Qty', render: r => r.qty, footerCell: React.createElement('strong', null, '100.0 L') },
        { key: 'actions', header: 'Actions', render: () => React.createElement('button', { type: 'button' }, 'Edit') },
      ],
      getRowKey: r => r.id,
      showTotalsRow: true,
      onRowClick: () => {},
    }),
  );
  assert.ok(populatedTableHtml.includes('mobile-record-card'));
  assert.ok(populatedTableHtml.includes('mobile-totals-card'));
  assert.ok(populatedTableHtml.includes('mobile-record-actions'));
  assert.ok(populatedTableHtml.includes('cursor:pointer'), 'Row must have pointer cursor when onRowClick is passed');

  const tooltipHtml = renderToStaticMarkup(
    React.createElement(InfoTooltip, { text: 'Net Quantity equals Gross minus Rejection', label: 'Net Qty' }),
  );
  assert.ok(tooltipHtml.includes('info-tooltip-btn'));

  const badgeHtml = renderToStaticMarkup(
    React.createElement(StatusBadge, { tone: 'green' }, 'Verified'),
  );
  assert.ok(badgeHtml.includes('status-pill green'));

  // Aavin x Azhizen collaboration LoadingSpinner (no visible loading text)
  const { LoadingSpinner, LoadingScreen } = loadTsModule('components/LoadingSpinner.tsx');
  const spinnerHtml = renderToStaticMarkup(
    React.createElement(LoadingSpinner, { size: 'lg', color: 'primary', label: 'Loading…' }),
  );
  assert.ok(spinnerHtml.includes('aavin-collab-loader'), 'Must render Aavin x Azhizen loader');
  assert.ok(spinnerHtml.includes('/aavin-loader-logo.webp'), 'Must render Aavin logo');
  assert.ok(spinnerHtml.includes('/azhizen-logo.png'), 'Must render Azhizen logo');
  assert.ok(!spinnerHtml.includes('aavin-spinner-label'), 'Must not render visible loading text');

  const screenHtml = renderToStaticMarkup(
    React.createElement(LoadingScreen, { message: 'Loading operational data…', color: 'accent' }),
  );
  assert.ok(screenHtml.includes('aavin-loading-screen'), 'Must render loading screen');
  assert.ok(!screenHtml.includes('aavin-spinner-label'), 'Must not render visible loading text on screen');
});

test('Admin and Unit UI components render without SSR errors and expose responsive buttons', () => {
  const { LanguageProvider } = loadTsModule('context/LanguageContext.tsx');
  const { ConfirmDialog } = loadTsModule('components/UiPrimitives.tsx');

  const confirmHtml = renderToStaticMarkup(
    React.createElement(
      LanguageProvider,
      null,
      React.createElement(ConfirmDialog, {
        open: true,
        title: 'Deactivate Rasipuram?',
        message: 'Deactivate Rasipuram? Its 2 users will not be able to log in.',
        confirmLabel: 'Deactivate Unit',
        danger: true,
        onConfirm: () => {},
        onCancel: () => {},
      })
    )
  );
  assert.ok(confirmHtml.includes('modal-actions'));
  assert.ok(confirmHtml.includes('Deactivate Unit'));
  assert.ok(confirmHtml.includes('btn-danger'));
});

test('analytics periods: weeks start on Monday, months run to today, and days line up for comparison', () => {
  const p = loadTsModule('lib/analyticsPeriods.ts');
  // 2026-12-05 is a Saturday
  assert.deepEqual(p.periodRange('this_week', '2026-12-05'), { from: '2026-11-30', to: '2026-12-05' });
  assert.deepEqual(p.periodRange('last_week', '2026-12-05'), { from: '2026-11-23', to: '2026-11-29' });
  assert.deepEqual(p.periodRange('this_month', '2026-12-05'), { from: '2026-12-01', to: '2026-12-05' });
  assert.deepEqual(p.periodRange('last_month', '2026-12-05'), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(p.periodRange('this_week', '2026-11-30'), { from: '2026-11-30', to: '2026-11-30' });
  assert.equal(p.defaultCompare('this_month'), 'last_month');
  assert.equal(p.defaultCompare('this_week'), 'last_week');
  const pt = (date, litres) => ({ date, litres, cans: 0, avg_fat: 0, avg_snf: 0 });
  const rows = p.alignPeriods(
    { from: '2026-12-01', to: '2026-12-03', days: [pt('2026-12-01', 10), pt('2026-12-03', 30)] },
    { from: '2026-11-01', to: '2026-11-30', days: [pt('2026-11-01', 5), pt('2026-11-02', 6)] },
    'litres',
  );
  assert.equal(rows.length, 30);
  assert.deepEqual([rows[0].a, rows[0].b], [10, 5]);
  assert.deepEqual([rows[1].a, rows[1].b], [null, 6]);
  assert.equal(rows[2].a, 30);
  assert.equal(rows[5].a, null); // past the end of this period
  assert.equal(p.changeLabel(110, 100, 'Last month'), '↑ 10.0% vs Last month');
  assert.equal(p.changeLabel(4, 4.5, 'Last week', true), '↓ 0.50 pts vs Last week');
  assert.equal(p.changeLabel(5, 0, 'x'), null);
});

test('report filters offer a date range, a month or a year, with no preset periods', () => {
  const p = loadTsModule('lib/reportPeriods.ts');
  assert.deepEqual({ ...p.monthRange('2028-02') }, { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual({ ...p.yearRange('2026') }, { from: '2026-01-01', to: '2026-12-31' });
  const read = (f) => fs.readFileSync(path.resolve(__dirname, `../src/${f}.tsx`), 'utf8');
  // the DMR, BMC DMR Loss and procurement reports share SheetReportPage, which holds the filter
  for (const f of ['pages/admin/AdminDmrReport', 'pages/admin/AdminBmcDmr', 'pages/admin/AdminProcurementReport']) {
    assert.ok(read(f).includes('<SheetReportPage'), `${f} uses the shared report page`);
  }
  for (const f of ['pages/admin/AdminMilkAck', 'pages/admin/AdminTankerRecords', 'components/SheetReportPage']) {
    assert.ok(read(f).includes('useDateRange('), `${f} uses the shared date filter`);
    assert.doesNotMatch(read(f), /PERIODS|currentPeriod|Full month|Yesterday|Last Week|Last Month/, `${f} has no preset periods`);
  }
});

test('production login has Production Requests and Preparation Charts, calculated by the server', () => {
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const nav = fs.readFileSync(new URL('../src/components/Layout.tsx', import.meta.url), 'utf8');
  const ed = fs.readFileSync(new URL('../src/pages/production/PrepChartEditor.tsx', import.meta.url), 'utf8');
  assert.match(app, /\/production\/requests/);
  assert.match(app, /\/production\/charts\/:id/);
  // every Delite step is reached from one Delite Operations list, and each step is its own route
  assert.match(nav, /\/production\/delite/);
  for (const r of ['requests', 'charts', 'batches', 'dispatch', 'stock', 'delite-ledger', 'day-close']) assert.match(app, new RegExp(`/production/${r}`));
  // the chart numbers come from the server calculation, not from client formulas
  assert.match(ed, /\/mfg\/charts\/calc/);
  assert.doesNotMatch(ed, /\/ 250|0\.36/);
});

test('production: one dialog carries a product from preparation chart to lab test (no request step); the chart keeps the requested product', () => {
  const read = (f) => fs.readFileSync(new URL(`../src/pages/production/${f}`, import.meta.url), 'utf8');
  const flow = fs.readFileSync(new URL('../src/components/ProductionFlowDialog.tsx', import.meta.url), 'utf8');
  assert.match(flow, /PrepChartEditor[\s\S]*embedded/);
  assert.match(flow, /<ProductionBatch embedded/);
  assert.match(read('ProductionChain.tsx'), /<ProductionFlowDialog/);
  assert.doesNotMatch(read('ProductionChain.tsx'), /<PrepChartEditor|<ProductionBatch\b/);
  assert.doesNotMatch(flow, /createRequest|1\. Request/); assert.match(flow, /1\. Preparation chart/); assert.match(flow, /2\. Production batch and stock/);
  // one button takes a chart to a running batch; the batch adds to stock
  assert.doesNotMatch(flow, /Acknowledge and prepare|act\('acknowledge'\)/);
  assert.match(read('PrepChartEditor.tsx'), /Submit, approve and start batch/);
  assert.match(read('ProductionBatch.tsx'), /Confirm and add to stock/);
  // menu: one Production Chain entry (no separate requests/charts/batches/dispatch); old addresses redirect
  const layout = fs.readFileSync(new URL('../src/components/Layout.tsx', import.meta.url), 'utf8');
  const prodNav = layout.slice(layout.indexOf('const productionNav'), layout.indexOf('const unloadingNav'));
  assert.match(prodNav, /\/production\/chain/);
  assert.doesNotMatch(prodNav, /production\/(requests|charts|batches|dispatch)/);
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /path="\/production\/dispatch" element=\{<Navigate to="\/production\/vehicles"/);
  assert.match(app, /path="\/production\/requests" element=\{<Navigate to="\/production\/chain"/);
  // the product on a chart made from a request (or a saved chart) cannot be switched
  const ed = read('PrepChartEditor.tsx');
  assert.match(ed, /const productLocked = !isNew \|\| requestId != null/);
  assert.match(ed, /productLocked \? templates\.filter/);
});

test('production Products page: add and edit a product of your own unit, never sending a dairy unit id', () => {
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const nav = fs.readFileSync(new URL('../src/components/Layout.tsx', import.meta.url), 'utf8');
  const dlg = fs.readFileSync(new URL('../src/components/ProductDialog.tsx', import.meta.url), 'utf8');
  const page = fs.readFileSync(new URL('../src/pages/production/ProductionProducts.tsx', import.meta.url), 'utf8');
  assert.match(app, /\/production\/products/);
  assert.match(nav, /\/production\/products/);
  assert.doesNotMatch(dlg + page, /dairy_unit/i); // the unit comes from the login on the server
  assert.match(dlg, /\/mfg\/products\/\$\{id\}\/template/);
  const { default: ProductDialog } = loadTsModule('components/ProductDialog.tsx');
  const html = renderToStaticMarkup(React.createElement(ProductDialog, { product: null, products: [], onClose() {}, onSaved() {} }));
  assert.match(html, /Add product/);
  assert.match(html, /Preparation template/); // a new product starts as a milk product
  const kinds = renderToStaticMarkup(React.createElement(ProductDialog, { product: { id: 4, code: 'CRATE', name: 'Crates', unit: 'Nos', kind: 'consumable', is_active: true, sort_order: 3, has_template: false, in_use: true }, products: [], onClose() {}, onSaved() {} }));
  assert.doesNotMatch(kinds, /Preparation template/);
  assert.match(kinds, /cannot change/); // stock posted: kind and unit are locked
  assert.match(page, /Turn on/);
  assert.match(page, /common to all dairy units/);
});

test('stock entry units follow the product: Nos, weighed consumables, Kg products and litre milks', () => {
  const { stockInputMode } = loadTsModule('lib/stockUnits.ts');
  assert.deepEqual(stockInputMode({ unit: 'Nos', kind: 'consumable' }), { uoms: ['nos'], defaultUom: 'nos', fatSnf: false }); // counted consumables
  assert.deepEqual(stockInputMode({ unit: 'Nos', kind: 'finished' }), { uoms: ['nos'], defaultUom: 'nos', fatSnf: false }); // pouches
  assert.deepEqual(stockInputMode({ unit: 'Kg', kind: 'consumable' }), { uoms: ['kg'], defaultUom: 'kg', fatSnf: false }); // film
  assert.deepEqual(stockInputMode({ unit: 'Kg', kind: 'ingredient' }), { uoms: ['kg', 'L'], defaultUom: 'kg', fatSnf: true }); // SMP
  assert.deepEqual(stockInputMode({ unit: 'L', kind: 'ingredient' }), { uoms: ['L', 'kg'], defaultUom: 'L', fatSnf: true }); // whole milk
  assert.deepEqual(stockInputMode({ unit: 'L', kind: 'milk_variant' }), { uoms: ['L', 'kg'], defaultUom: 'L', fatSnf: true });
});

test('shared form kit and sheet report page render with the standard classes', () => {
  const { FormBar, Field, GridCard } = loadTsModule('components/FormKit.tsx');
  const html = renderToStaticMarkup(
    React.createElement(FormBar, { onSubmit: () => {} },
      React.createElement(Field, { label: 'Date', size: 'sm' }, React.createElement('input', { className: 'field-input' })),
      React.createElement(Field, { label: 'Remarks', size: 'grow' }, React.createElement('input', { className: 'field-input' })),
    ),
  );
  assert.ok(html.includes('form-bar') && html.includes('field--sm') && html.includes('field--grow'));
  const grid = renderToStaticMarkup(React.createElement(GridCard, { title: 'Lines' }, React.createElement('table', { className: 'data-grid' })));
  assert.ok(grid.includes('table-scroll') && grid.includes('Lines'));

  const { LanguageProvider } = loadTsModule('context/LanguageContext.tsx');
  const { SheetReportPage } = loadTsModule('components/SheetReportPage.tsx');
  const cfg = {
    title: { en: 'Sample Report', ta: 'மாதிரி' }, subtitle: { en: 'sub', ta: 'sub' },
    endpoint: '/x', xlsxEndpoint: '/x/xlsx', xlsxFilename: () => 'x.xlsx',
    pdf: { title: 'x', filename: () => 'x.pdf', headers: [], row: () => [] },
    labelColumns: [{ header: 'BMC', value: (r) => r.name }], groups: [['G', 1]], head: ['H'], keys: [['qty', 0]],
    rowKey: (r) => r.name, isDiffKey: () => false, footnote: 'note', noRows: { en: () => 'none', ta: () => 'none' },
  };
  const page = renderToStaticMarkup(React.createElement(LanguageProvider, null, React.createElement(SheetReportPage, { cfg })));
  assert.ok(page.includes('Sample Report') && page.includes('rf-bar') && page.includes('Download Excel') && page.includes('Download PDF'));
});

test('Forms: Enter moves to the next field, submit asks for confirmation, decimals stop at 2', () => {
  const read = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const fb = read('components/FormBehavior.tsx');
  assert.ok(fb.includes("e.key !== 'Enter'") && fb.includes('nextField'), 'Enter must move to the next field');
  assert.ok(fb.includes("addEventListener('submit'") && fb.includes('ConfirmDialog'), 'submit must go through a confirmation');
  assert.ok(fb.includes('Math.max(2, fromStep)'), 'decimals default to 2');
  assert.ok(fb.includes('zIndex={100000}'), 'the confirmation must open above the page modals (they use z-index up to 10050)');
  assert.ok(read('App.tsx').includes('<FormBehavior />'), 'App must mount FormBehavior');
  assert.ok(read('pages/Login.tsx').includes('data-no-confirm'), 'login must not ask to confirm');
});

test('Dispatch forms offer only the cells of the chosen tanker', () => {
  const read = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  for (const f of ['components/ReceiptEntryModal.tsx', 'components/CcToCcForm.tsx']) {
    const src = read(f);
    assert.ok(src.includes('tankerCellKeys') && src.includes('cellKeys.map'), `${f} must list the tanker's own cells`);
    assert.ok(!src.includes('ALL_CELLS'), `${f} must not offer all three cells`);
  }
  assert.ok(read('components/ReceiptEntryModal.tsx').includes('tankerCellKeys(onStoredTanker ? note : tanker)'), 'editing a trip must use the cells it travelled with');
  assert.ok(read('pages/plant/gate/EntryModal.tsx').includes('editTripId='), 'Edit / Modify must open the full despatch note');
});

test('Popup title bars stay in view on phones and the dispatch form lets Enter move to the next field', () => {
  const read = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  assert.ok(read('index.css').includes('position: sticky; top: 0; z-index: 20; border-radius: 8px 8px 0 0;'), 'popup title bars must be sticky on phones');
  assert.ok(!read('components/ReceiptEntryModal.tsx').includes("e.key === 'Enter' && (e.target as HTMLElement)?.tagName !== 'BUTTON'"), 'the dispatch form must not block Enter (FormBehavior moves to the next field)');
});

test('vehicle trips live in the Production and Gate dashboards only, not Admin', () => {
  const layout = fs.readFileSync(new URL('../src/components/Layout.tsx', import.meta.url), 'utf8');
  const admin = layout.slice(layout.indexOf('const adminNav'), layout.indexOf('const unitNav'));
  assert.ok(!admin.includes('/vehicles'));
  assert.match(layout, /\/production\/vehicles/);
  assert.match(layout, /\/gate\/vehicles/);
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /path="\/production\/vehicles" element=\{<ProtectedRoute role="production">/);
  assert.match(app, /path="\/gate\/vehicles" element=\{<ProtectedRoute role="gate">/);
  assert.ok(!/\/admin\/vehicles/.test(app));
  const dlg = fs.readFileSync(new URL('../src/components/VehicleStepDialog.tsx', import.meta.url), 'utf8');
  assert.match(dlg, /tare first/); assert.match(dlg, /gross first/);
});

test('vehicle trips have their own section with a page for every step, in the Production and Gate menus', () => {
  const layout = fs.readFileSync(new URL('../src/components/Layout.tsx', import.meta.url), 'utf8');
  for (const step of ['entry', 'weighment', 'out']) { assert.match(layout, new RegExp(`/production/vehicles/${step}`)); assert.match(layout, new RegExp(`/gate/vehicles/${step}`)); }
  // loading / receiving is in both the Gate and the Production menus
  assert.match(layout, /\/gate\/vehicles\/loading/);
  assert.match(layout, /\/production\/vehicles\/loading/);
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /path="\/gate\/vehicles\/loading" element=\{<ProtectedRoute role="gate"><Layout><VehicleTrips view="loading"/);
  assert.match(app, /path="\/production\/vehicles\/loading" element=\{<ProtectedRoute role="production"><Layout><VehicleTrips view="loading"/);
  assert.match(app, /path="\/gate\/vehicles\/entry" element=\{<ProtectedRoute role="gate">/);
});

test('vehicle trip records filter with the DataTable filter bar (dates and status), not a checkbox', () => {
  const page = fs.readFileSync(new URL('../src/pages/production/VehicleTrips.tsx', import.meta.url), 'utf8');
  assert.match(page, /filters=\{view === 'records'/);
  assert.doesNotMatch(page, /type="checkbox"/);
  const chain = fs.readFileSync(new URL('../src/pages/production/ProductionChain.tsx', import.meta.url), 'utf8');
  assert.match(chain, /filters=\{\[/);
  assert.doesNotMatch(chain, /type="checkbox"/);
});

test('vehicle weighment report: a Production page with an Excel download; the report shows the trip id', () => {
  const page = fs.readFileSync(new URL('../src/pages/production/VehicleReport.tsx', import.meta.url), 'utf8');
  assert.match(page, /\/vehicle-trips\/report/); assert.match(page, /Download Excel/);
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /path="\/production\/vehicles\/report" element=\{<ProtectedRoute role="production">/);
  assert.ok(!/\/gate\/vehicles\/report|\/admin\/vehicles\/report/.test(app));
  const dlg = fs.readFileSync(new URL('../src/components/VehicleStepDialog.tsx', import.meta.url), 'utf8');
  assert.match(dlg, /Trip ID/); assert.doesNotMatch(dlg, /Slip No/); assert.match(dlg, /vehicle-routes/);
});

test('RS232 Connect: an admin page using the browser Web Serial API (no backend), with port settings and a response log', () => {
  const page = fs.readFileSync(new URL('../src/pages/admin/AdminRs232.tsx', import.meta.url), 'utf8');
  assert.match(page, /requestPort/); assert.match(page, /Find settings/); assert.match(page, /scale\.connect/); assert.match(page, /Weight read from the device/); assert.match(page, /Baud rate/); assert.match(page, /Response/);
  assert.ok(!/api\.(get|post|put)\(/.test(page)); // the serial port is read in the browser; only the saved settings go through lib/scale
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /path="\/admin\/rs232" element=\{<ProtectedRoute role="admin">/);
});

test('stock is shown in the product\'s own unit: the chart stock check and the daily ledger use Lit for litre products', () => {
  const ed = fs.readFileSync(new URL('../src/pages/production/PrepChartEditor.tsx', import.meta.url), 'utf8');
  assert.match(ed, /\$\{a\.unit\}/);
  assert.doesNotMatch(ed, /required_kg|available_kg/);
  const led = fs.readFileSync(new URL('../src/pages/production/MfgDailyLedger.tsx', import.meta.url), 'utf8');
  assert.match(led, /own\(p, p\.opening\)/);
  assert.doesNotMatch(led, /'Opening KG'|'In KG'|'Out KG'/);
});

test('Take weight: the vehicle weighment step reads the shared scale connection and fills the weight once it is stable', () => {
  const dlg = fs.readFileSync(new URL('../src/components/VehicleStepDialog.tsx', import.meta.url), 'utf8');
  assert.match(dlg, /<GetWeight onTake=/); assert.match(dlg, /readOnly=\{readOnlyWeight\}/); assert.match(dlg, /Difference/); // like the tanker forms: the weight is read-only, Get weight fills it, and the gross shows its difference from tare + products
  assert.ok(!/ScaleTake/.test(dlg));
  const lib = fs.readFileSync(new URL('../src/lib/scale.ts', import.meta.url), 'utf8');
  assert.match(lib, /STABLE_HOLD_MS/); assert.match(lib, /consistency/);
});

test('Get weight: the gross and tare forms and the vehicle step read the indicator; settings are saved once per unit and connect automatically', () => {
  for (const f of ['GrossModal', 'TareModal']) {
    const m = fs.readFileSync(new URL(`../src/pages/plant/gate/${f}.tsx`, import.meta.url), 'utf8');
    assert.match(m, /<GetWeight onTake=/);
  }
  const get = fs.readFileSync(new URL('../src/components/GetWeight.tsx', import.meta.url), 'utf8');
  assert.match(get, /Get weight/); assert.match(get, /scale\.capture\(\)/);
  const lay = fs.readFileSync(new URL('../src/components/Layout.tsx', import.meta.url), 'utf8');
  assert.match(lay, /scale\.start\(\)/);
  const lib = fs.readFileSync(new URL('../src/lib/scale.ts', import.meta.url), 'utf8');
  assert.match(lib, /\/scale-settings/); assert.match(lib, /getPorts/); assert.ok(!/scale\.settings/.test(lib)); // settings live on the server; only the port choice of this PC is kept in the browser
  const page = fs.readFileSync(new URL('../src/pages/admin/AdminRs232.tsx', import.meta.url), 'utf8');
  assert.match(page, /Enable WeighBridge 1/); assert.match(page, /Consistency count/); assert.match(page, /End character/);
});

test('the scale keeps the last reading when the indicator is quiet (it may send only when the weight changes); a receive timeout is optional', () => {
  const lib = fs.readFileSync(new URL('../src/lib/scale.ts', import.meta.url), 'utf8');
  assert.match(lib, /timeoutS > 0/); assert.ok(!/NO_DATA_MS/.test(lib));
  assert.match(lib, /setSignals/); assert.match(lib, /endChar/);
});

test('RS232 page: form changes apply to the live reading, the numbers in the last line can be picked, and automatic connection is explained with a policy file', () => {
  const page = fs.readFileSync(new URL('../src/pages/admin/AdminRs232.tsx', import.meta.url), 'utf8');
  assert.match(page, /scale\.preview\(/); assert.match(page, /click the one that is the weight/); assert.match(page, /allow-serial-port\.reg/);
  const lib = fs.readFileSync(new URL('../src/lib/serialPort.ts', import.meta.url), 'utf8');
  assert.match(lib, /SerialAllowAllPortsForUrls/);
  const sc = fs.readFileSync(new URL('../src/lib/scale.ts', import.meta.url), 'utf8');
  assert.match(sc, /let saved/); assert.match(sc, /needsPick/);
});

test('scale: the weighbridge port is remembered per PC (no guessing among several ports, no connect/disconnect loop), and Get weight reads the weight at the click', () => {
  const lib = fs.readFileSync(new URL('../src/lib/scale.ts', import.meta.url), 'utf8');
  assert.match(lib, /scale\.port/); assert.match(lib, /needsPick/); assert.match(lib, /autoBusy/); assert.match(lib, /async capture\(\)/);
  assert.match(lib, /if \(!probed\)/); // the several-ports search runs once, never in a loop
  assert.match(lib, /steady && silent > 2500/);
});

test('WeighBridge page: one simple settings form (Apply saves it for the unit, the port is chosen once from Apply); everything else is folded away', () => {
  const page = fs.readFileSync(new URL('../src/pages/admin/AdminRs232.tsx', import.meta.url), 'utf8');
  assert.match(page, /<details/); assert.match(page, /Test and troubleshooting/);
  assert.ok(page.indexOf('Enable WeighBridge 1') < page.indexOf('<details'));  // the form comes first, the tools are inside the folded part
  assert.match(page, /api\.requestPort\(\)[\s\S]*saveForUnit/);
  const lib = fs.readFileSync(new URL('../src/lib/serialPort.ts', import.meta.url), 'utf8');
  assert.match(lib, /SerialAllowUsbDevicesForUrls/);
  const sc = fs.readFileSync(new URL('../src/lib/scale.ts', import.meta.url), 'utf8');
  assert.match(sc, /probed/);
});

test('vehicle trips: Marketing Vehicle Entry and the weighment form follow the tanker gross / tare layout', () => {
  const rd = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  const d = rd('../src/components/VehicleStepDialog.tsx');
  assert.match(d, /Marketing Vehicle Entry/); assert.match(d, /Weight Date/); assert.match(d, /Time\(HHMM\)\[12 hour format\]/); assert.match(d, /Net Weight\(Kgs\)/);
  assert.match(d, /clock24\(/); assert.match(d, /date: wDate, time/);
  assert.match(rd('../src/components/Layout.tsx'), /fallbackLabel: 'Marketing Vehicle Entry',\n    children/);
});

test('vehicle weighment: the trip id is the reference (no slip number) and the Entry page lists the day\'s entries', () => {
  const rd = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  const d = rd('../src/components/VehicleStepDialog.tsx');
  assert.doesNotMatch(d, /ticket_no: ticket/); assert.match(d, /readOnly/);
  assert.match(rd('../src/pages/production/VehicleTrips.tsx'), /view === 'entry' \? getLocalTodayIso\(\)/);
});

test('The QC analyzer COM-port page is gone: samples come from the Plant Agent', () => {
  const rd = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.doesNotMatch(rd('../src/App.tsx'), /qc-analyzer/); assert.doesNotMatch(rd('../src/components/Layout.tsx'), /analyzer\.start|qc-analyzer/);
  assert.ok(!fs.existsSync(new URL('../src/lib/analyzer.ts', import.meta.url)));
});
test('Plant Agent page: keys, a downloadable setup file that installs the scheduled task, analyzer samples, and the agent leaves the machine software\'s files in place', () => {
  const rd = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  const page = rd('../src/pages/admin/AdminPlantAgent.tsx');
  assert.match(page, /\/plant-agent\/agents/); assert.match(page, /\/plant-agent\/files/); assert.match(page, /\/plant-agent\/results/);
  assert.match(page, /install-aavin-agent\.ps1/); assert.match(page, /AavinAgent-Setup\.bat/); assert.match(page, /-Verb RunAs/);
  // .ps1 is served as a binary type, so Invoke-WebRequest .Content is a byte array and scriptblock::Create turns it into '35 32 73 ...' – read it as text instead.
  assert.doesNotMatch(page, /Invoke-WebRequest[^`]*\.Content/); assert.match(page, /DownloadString/);
  assert.match(page, /ConfirmDialog/);
  const agent = rd('../public/agent/aavin-agent.ps1');
  assert.match(agent, /\/agent\/files/); assert.match(agent, /sent\.json/);
  assert.doesNotMatch(agent, /Move-Item -LiteralPath/, 'the machine software\'s files are never moved or deleted');
  assert.match(agent, /will retry/, 'a failed upload is tried again next round');
  const inst = rd('../public/agent/install-aavin-agent.ps1');
  // tanker samples ("<DC>-FC") fill the QC Received Quality rows, only into empty fields unless the lab asks again
  const qcHook = rd('../src/pages/plant/qc/useQCLab.tsx'); const qcModal = rd('../src/pages/plant/qc/QcModal.tsx');
  assert.match(qcHook, /\/analyzer-quality\/trip\//); assert.match(qcHook, /replace \|\| row\.fat === ''/); assert.match(qcHook, /if \(!isEdit\) void fillFromAnalyzer/);
  assert.match(qcModal, /Get from analyzer/);
  assert.match(qcHook, /!c\.rejected/); assert.match(qcHook, /\.\.\.c\.tests/); const panel = rd('../src/pages/plant/qc/QcTestsPanel.tsx');
  // tests are text boxes: only those with a value (from the analyzer file or typed) are shown, no dropdown values, no defaults
  assert.match(panel, /type="text"/); assert.doesNotMatch(panel, /<option value="(Negative|Positive|Satisfied)"/); assert.match(panel, /\+ Add test/);
  assert.match(qcHook, /analyzer_readings: Object\.keys\(analyzerReadings\)/); assert.match(qcHook, /qc\.analyzer_readings/); assert.match(panel, /All analyzer values/); // everything the file holds is kept with the QC entry and shown
  assert.match(rd('../src/pages/admin/AdminPlantAgent.tsx'), />File deleted</); assert.match(rd('../src/pages/admin/AdminPlantAgent.tsx'), /api\.delete\(`\/plant-agent\/files\//);
  assert.doesNotMatch(qcModal, /Test Type For/); assert.match(qcHook, /qc\.test_categories/); // the saved tests come back when the QC is opened for edit
  assert.match(qcHook, /freshnessTemp: ''/); assert.match(qcHook, /sugarTest: ''/); assert.doesNotMatch(qcHook, /sugarTest: 'Negative'/); // the form starts empty
  // a laptop on battery must still run the task (the Windows default is not to start it)
  assert.match(inst, /-AllowStartIfOnBatteries/); assert.match(inst, /-DontStopIfGoingOnBatteries/);
  assert.match(inst, /Register-ScheduledTask/); assert.match(inst, /AtStartup/);
});

test('vehicle trips: a dispatch vehicle gets a gate pass (the tanker voucher, one row per product) before it goes out', () => {
  const page = fs.readFileSync(new URL('../src/pages/production/VehicleTrips.tsx', import.meta.url), 'utf8');
  assert.match(page, /Issue gate pass/); assert.match(page, /\/gate-pass/); assert.match(page, /printVehicleGatePass/);
  const print = fs.readFileSync(new URL('../src/lib/vehicleGatePass.ts', import.meta.url), 'utf8');
  assert.match(print, /gatePassHtml\(/); assert.match(print, /rows:/);
  const voucher = fs.readFileSync(new URL('../src/lib/gatePassPrint.ts', import.meta.url), 'utf8');
  assert.match(voucher, /passData\.rows/);
});

test('Unit Setup: a dairy switches production reports on or off; a report that is off leaves the menu and its page is closed', () => {
  const rd = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  const app = rd('../src/App.tsx');
  assert.match(app, /path="\/production\/unit-setup" element=\{<ProtectedRoute role=\{\['production', 'admin'\]\}>/);
  for (const p of ['stmt', 'stg', 'ts', 'vehicles/report']) assert.ok(app.includes(`<ReportGate path="/production/${p}">`), p);
  const lay = rd('../src/components/Layout.tsx');
  assert.match(lay, /useReportConfig\(/); assert.match(lay, /offReports\.has\(c\.to\)/);
  assert.match(rd('../src/pages/production/UnitSetup.tsx'), /\/mfg\/config\/reports/);
});

test('Unit Setup norms: built from the server list, saved per dairy; the vehicle form shows tray weights from them (no fixed 12 L / 13.872)', () => {
  const rd = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  const page = rd('../src/pages/production/UnitSetup.tsx');
  assert.match(page, /\/mfg\/config\/norms/); assert.match(page, /Use standard/);
  const dlg = rd('../src/components/VehicleStepDialog.tsx');
  assert.doesNotMatch(dlg, /13\.872|12 L a tray/);
});

test('production flow: after the one-click start, "1. Preparation chart" opens the saved chart, not a blank new one', () => {
  const dialog = fs.readFileSync(new URL('../src/components/ProductionFlowDialog.tsx', import.meta.url), 'utf8');
  const editor = fs.readFileSync(new URL('../src/pages/production/PrepChartEditor.tsx', import.meta.url), 'utf8');
  assert.match(dialog, /onBatchStarted=\{\(bid, cid\) => \{[^}]*setChartId\(cid\)/);
  assert.match(editor, /onBatchStarted\(r\.id, cid\)/);
  assert.match(editor, /onBatchStarted\(r\.id, loaded\.id\)/);
});

test('production chain: a job in production opens on step 2 (actuals, lab test, add to stock) and step 1 points to it', () => {
  const chain = fs.readFileSync(new URL('../src/pages/production/ProductionChain.tsx', import.meta.url), 'utf8');
  const dialog = fs.readFileSync(new URL('../src/components/ProductionFlowDialog.tsx', import.meta.url), 'utf8');
  assert.match(chain, /startStep=\{[^}]*'in_production'[^}]*'batch'/);
  assert.match(chain, /chartStatusHint=/);
  assert.match(dialog, /Go to step 2/);
});

test('curd film is entered in KG with its film count, packed curd is not offered for opening or receipt', () => {
  const { filmCount, offeredForEntry, stockInputMode } = loadTsModule('lib/stockUnits.ts');
  assert.deepEqual(stockInputMode({ unit: 'Kg', kind: 'consumable' }).uoms, ['kg']);
  assert.equal(filmCount(11.6, 1.16), 10000);
  assert.equal(filmCount(5, null), null);
  assert.equal(offeredForEntry('CURD_SACHET_100', 'OPENING'), false);
  assert.equal(offeredForEntry('CURD_SACHET_100', 'DESPATCH_SALEM'), true);
  assert.equal(offeredForEntry('CURD_FILM_100', 'OPENING'), true);
});
