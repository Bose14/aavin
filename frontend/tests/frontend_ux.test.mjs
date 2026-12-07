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

test('frontend procurement computes NET/GROSS rules & quantity-weighted summary averages', () => {
  const proc = loadTsModule('lib/procurement.ts');
  const net = proc.computeEntryValuation({
    quantityLitres: 100,
    rejectionQty: 10,
    ratePerLitre: 30,
    sellingRate: 52,
    rejectionPaymentRule: 'net',
  });
  assert.equal(net.netQty, 90);
  assert.equal(net.procurementCost, 2700);
  assert.equal(net.rejectionLoss, 0);

  const gross = proc.computeEntryValuation({
    quantityLitres: 100,
    rejectionQty: 10,
    ratePerLitre: 30,
    sellingRate: 52,
    rejectionPaymentRule: 'gross',
  });
  assert.equal(gross.procurementCost, 3000);
  assert.equal(gross.rejectionLoss, 300);

  const summary = proc.summarizeMilkEntries([
    { quantity_litres: 100, rejection_qty: 0, rate_per_litre: 30, fat_pct: 4.0, snf_pct: 8.0 },
    { quantity_litres: 300, rejection_qty: 0, rate_per_litre: 32, fat_pct: 5.2, snf_pct: 8.8 },
  ]);
  assert.equal(summary.avgFat, 4.9); // (100*4 + 300*5.2)/400
  assert.equal(summary.avgSnf, 8.6); // (100*8 + 300*8.8)/400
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
  const { DailyProfitLossChart, UnitProfitLossChart, computeCleanCurrencyTicks } = loadTsModule('components/ProfitLossChart.tsx');
  const { MilkCollectionTrendChart, QualityTrendChart } = loadTsModule('components/CollectionCharts.tsx');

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

  const profitChartHtml = renderToStaticMarkup(
    React.createElement(DailyProfitLossChart, {
      data: [{ date: '2026-11-12', revenue: 10000, cost: 6500, profit: 3500 }],
      sellingRate: 52,
    }),
  );
  assert.ok(profitChartHtml.includes('Net Profit / Loss'));
  assert.ok(profitChartHtml.includes('Revenue vs Cost'));

  const emptyCollHtml = renderToStaticMarkup(
    React.createElement(MilkCollectionTrendChart, {
      data: [],
      emptyActionLabel: 'Add First Entry',
      onEmptyAction: () => {},
    }),
  );
  assert.ok(emptyCollHtml.includes('Add First Entry'));

  const qualChartHtml = renderToStaticMarkup(
    React.createElement(QualityTrendChart, {
      data: [{ date: '2026-11-12', quantity: 200, net_quantity: 195, avg_fat: 4.5, avg_snf: 8.4 }],
      fatBenchmark: 4.0,
      snfBenchmark: 8.2,
    }),
  );
  assert.ok(qualChartHtml.includes('4.50%'));
  assert.ok(qualChartHtml.includes('8.40%'));

  // Test UnitProfitLossChart with negative profit (handles negative losses without axis tick repetition)
  const ticksResult = computeCleanCurrencyTicks([-1385]);
  assert.ok(ticksResult.domain[0] <= -1385, 'Domain min must encompass negative loss');
  assert.ok(ticksResult.domain[1] >= 0, 'Domain max must encompass zero');
  assert.ok(ticksResult.ticks.includes(0), 'Ticks must include 0 reference point');
  assert.ok(ticksResult.ticks.length >= 3, 'Must have at least 3 distinct ticks');
  const uniqueTicks = new Set(ticksResult.ticks);
  assert.equal(uniqueTicks.size, ticksResult.ticks.length, 'Ticks must be strictly unique');

  const unitChartHtml = renderToStaticMarkup(
    React.createElement(UnitProfitLossChart, {
      data: [{ bmc_id: 'u1', name: 'Rasipuram', bmc_code: 'RNK-001', revenue: 13026, cost: 14411, profit: -1385 }],
      sellingRate: 52,
    }),
  );
  assert.ok(unitChartHtml.includes('Unit-wise Net Profit / Loss'));
  assert.ok(unitChartHtml.includes('Dairy Unit Revenue'));
  assert.ok(unitChartHtml.includes('Dairy Unit Cost'));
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

test('report pages open on the current month and the 10-day period that holds today', () => {
  const p = loadTsModule('lib/reportPeriods.ts');
  assert.equal(p.currentPeriod('2026-12-07'), '1-10');
  assert.equal(p.currentPeriod('2026-12-10'), '1-10');
  assert.equal(p.currentPeriod('2026-12-11'), '11-20');
  assert.equal(p.currentPeriod('2026-12-31'), '21-end');
  for (const f of ['AdminMilkAck', 'AdminDmrReport', 'AdminBmcDmr']) {
    const src = fs.readFileSync(path.resolve(__dirname, `../src/pages/admin/${f}.tsx`), 'utf8');
    assert.ok(!src.includes('previousMonth'), `${f} no longer opens on the previous month`);
    assert.ok(src.includes('currentPeriod(today)'), `${f} opens on the current period`);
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
  for (const r of ['requests', 'charts', 'batches', 'packing', 'dispatch', 'stock', 'delite-ledger', 'day-close']) assert.match(app, new RegExp(`/production/${r}`));
  // the chart numbers come from the server calculation, not from client formulas
  assert.match(ed, /\/mfg\/charts\/calc/);
  assert.doesNotMatch(ed, /\/ 250|0\.36/);
});
