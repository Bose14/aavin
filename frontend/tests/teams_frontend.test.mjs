import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const ts = require('../../backend/node_modules/typescript');

function loadTsModule(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const compiled = ts.transpileModule(content, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const m = { exports: {} };
  const customRequire = (id) => {
    if (id === 'react/jsx-runtime') {
      return require('react/jsx-runtime');
    }
    if (id === './format' || id.endsWith('/format') || id.includes('format')) {
      return {
        formatDateDDMMYYYY: (d) => d,
        formatLitres: (l) => `${l} L`,
        formatFatSnf: (v, withPct) => (withPct ? `${v}%` : `${v}`),
        normalizeIndianPhone: (p) => (p && p.length === 10 ? `+91 ${p}` : null),
      };
    }
    if (id.includes('LanguageContext')) {
      return {
        useTranslation: () => ({
          lang: 'en',
          t: (k) => k,
        }),
      };
    }
    if (id.includes('AuthContext')) {
      return {
        useAuth: () => ({
          profile: { role: 'admin', dairy_unit_id: 'unit-1' },
          signOut: () => {},
        }),
      };
    }
    if (id.includes('LoadingSpinner')) {
      return {
        LoadingSpinner: () => null,
        LoadingScreen: () => null,
      };
    }
    return require(id);
  };
  const fn = new Function('require', 'module', 'exports', compiled.outputText);
  fn(customRequire, m, m.exports);
  return m.exports;
}

test('1. Role-based redirect routing in frontend ProtectedRoute', () => {
  const protectedRoutePath = path.resolve(__dirname, '../src/components/ProtectedRoute.tsx');
  const { roleHome } = loadTsModule(protectedRoutePath);

  assert.equal(roleHome('bmc'), '/bmc/milk-entry');
  assert.equal(roleHome('admin'), '/admin/tanker');
  assert.equal(roleHome('gate'), '/gate');
  assert.equal(roleHome('GATE'), '/gate');
  assert.equal(roleHome('qc'), '/qc');
  assert.equal(roleHome('QC'), '/qc');
  assert.equal(roleHome('unloading'), '/unloading');
  assert.equal(roleHome('UNLOADING'), '/unloading');
  assert.equal(roleHome('bmc'), '/bmc/milk-entry');
});

test('2. StagePipeline renders team names & active user counts in stage chip tooltips', () => {
  const stagePipelinePath = path.resolve(__dirname, '../src/components/StagePipeline.tsx');
  const { StagePipeline } = loadTsModule(stagePipelinePath);

  const chips = {
    on_the_way: { count: 3, delayedCount: 0, label: 'On the way' },
    vehicle_entered: { count: 2, delayedCount: 1, label: 'Vehicle Entered' },
    gross_done: { count: 1, delayedCount: 0, label: 'Gross Done' },
    qc_done: { count: 1, delayedCount: 0, label: 'QC Done' },
    unloaded: { count: 4, delayedCount: 0, label: 'Unloaded' },
    tare_done: { count: 0, delayedCount: 0, label: 'Tare Done' },
    cip_done: { count: 0, delayedCount: 0, label: 'CIP Done' },
    exited: { count: 5, delayedCount: 0, label: 'Vehicle Exit' },
  };

  const teamUserCounts = {
    GATE: 3,
    QC: 2,
    UNLOADING: 4,
  };

  const html = renderToStaticMarkup(
    React.createElement(StagePipeline, {
      chips,
      selectedStage: '',
      onSelectStage: () => {},
      inPlantCount: 8,
      waitingTooLongCount: 1,
      qcRejectedCount: 0,
      totalTankersCount: 16,
      teamUserCounts,
    })
  );

  // Verify Gate stages mention Gate Team and active operator count in title/tooltip
  assert.ok(html.includes('Gate Team (3 active operators)'), 'Tooltips must contain Gate Team and active operator count');
  assert.ok(html.includes('QC Team (2 active operators)'), 'Tooltips must contain QC Team and active operator count');
  assert.ok(html.includes('Unloading Team (4 active operators)'), 'Tooltips must contain Unloading Team and active operator count');
});

test('3. English and Tamil translations symmetry for plant teams and navigation', () => {
  const transPath = path.resolve(__dirname, '../src/i18n/translations.ts');
  const { TRANSLATIONS } = loadTsModule(transPath);

  assert.ok(TRANSLATIONS.en.navTeams);
  assert.ok(TRANSLATIONS.ta.navTeams);
  assert.equal(TRANSLATIONS.en.navTeams, 'Teams');
  assert.equal(TRANSLATIONS.ta.navTeams, 'குழுக்கள்');

  assert.equal(TRANSLATIONS.en.navUnits, 'BMCs');
  assert.equal(TRANSLATIONS.ta.navUnits, 'பி.எம்.சி (BMC)');

  assert.ok(TRANSLATIONS.en.navGateQueue);
  assert.ok(TRANSLATIONS.ta.navGateQueue);
  assert.ok(TRANSLATIONS.en.navQCQueue);
  assert.ok(TRANSLATIONS.ta.navQCQueue);
  assert.ok(TRANSLATIONS.en.navUnloadingQueue);
  assert.ok(TRANSLATIONS.ta.navUnloadingQueue);

  assert.ok(TRANSLATIONS.en.teamGate);
  assert.ok(TRANSLATIONS.ta.teamGate);
  assert.ok(TRANSLATIONS.en.teamQC);
  assert.ok(TRANSLATIONS.ta.teamQC);
  assert.ok(TRANSLATIONS.en.teamUnloading);
  assert.ok(TRANSLATIONS.ta.teamUnloading);
});

test('4. AdminTeams page structure: top Add User button, entire team list table, single user form with team dropdown and id_token', () => {
  const teamsPageSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/admin/AdminTeams.tsx'), 'utf8');

  // 1. Top header has "Add User" button
  assert.ok(teamsPageSrc.includes('Add User'), 'Top header must have Add User button');
  assert.ok(teamsPageSrc.includes('openAddUserModal()'), 'Top Add User button must trigger openAddUserModal()');

  // 2. Entire team list section and table
  assert.ok(teamsPageSrc.includes('Internal Team Users Management'), 'Must show internal team users management list');
  assert.ok(teamsPageSrc.includes('userColumns'), 'Must define userColumns for DataTable');
  assert.ok(teamsPageSrc.includes("header: 'User ID'"), 'Table must display the id_token as User ID');

  // 3. ONE create form: team dropdown, BMC dropdown only for the BMC team, posting to POST /users
  assert.ok(teamsPageSrc.includes("api.post<{") && teamsPageSrc.includes("'/users'"), 'Single create form must post to /users');
  assert.ok(!teamsPageSrc.includes('/users/create') && !teamsPageSrc.includes('/teams/users'), 'Old create endpoints must be gone');
  assert.ok(teamsPageSrc.includes("addTeam === 'BMC'"), 'BMC dropdown must depend on the selected team');
  assert.ok(teamsPageSrc.includes('TEAM_OPTIONS'), 'Team dropdown is driven by one TEAM_OPTIONS list');
  assert.ok(!teamsPageSrc.includes('setAddUserType'), 'No separate plant/BMC form toggle');
});

test('5. Daily Milk Entry in Admin & BMC: available in navigation, constant template download, bulk import and BMC selection', () => {
  const layoutSrc = fs.readFileSync(path.resolve(__dirname, '../src/components/Layout.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.resolve(__dirname, '../src/App.tsx'), 'utf8');
  const milkEntrySrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/unit/MilkEntry.tsx'), 'utf8');

  // 1. Navigation and Routing for Admin and BMC
  assert.ok(layoutSrc.includes("to: '/admin/milk-entry'"), 'Layout adminNav must include /admin/milk-entry');
  assert.ok(appSrc.includes('path="/admin/milk-entry"'), 'App.tsx must register route for /admin/milk-entry');
  assert.ok(appSrc.includes('path="/bmc/milk-entry"'), 'App.tsx must register route for /bmc/milk-entry');

  // 2. Constant Template File download (.xlsx and .csv)
  assert.ok(milkEntrySrc.includes('handleDownloadTemplate'), 'MilkEntry must have template download handler');
  assert.ok(milkEntrySrc.includes('/export/milk/template'), 'MilkEntry must fetch constant template from /export/milk/template');
  assert.ok(milkEntrySrc.includes('Download Template (.xlsx)'), 'MilkEntry must provide .xlsx template download button');
  assert.ok(milkEntrySrc.includes('Download Template (.csv)'), 'MilkEntry must provide .csv template download button');

  // 3. Import and Process File
  assert.ok(milkEntrySrc.includes('handleImportFile'), 'MilkEntry must have file import handler');
  assert.ok(milkEntrySrc.includes('/milk/bulk'), 'MilkEntry must submit imported file to /milk/bulk');
  assert.ok(milkEntrySrc.includes('Import & Process File'), 'MilkEntry must provide Import & Process File button');

  // 4. Source BMC selection and BMC column for Admin
  assert.ok(milkEntrySrc.includes('Source BMC'), 'Modal must have Source BMC dropdown for admin');
  assert.ok(milkEntrySrc.includes('Filter by BMC:'), 'Register header must have BMC filter for admin');
  assert.ok(milkEntrySrc.includes('BMC / UNIT'), 'Register table must show BMC column for admin');
});

test('6. Admin Plant Operations: Gross weight entry, tare weight entry, QC inspection, CIP sanitization, gate pass and tanker out in the working flow', () => {
  const layoutSrc = fs.readFileSync(path.resolve(__dirname, '../src/components/Layout.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.resolve(__dirname, '../src/App.tsx'), 'utf8');

  // Verify all 9 steps are present in the adminNav Plant Operations working flow
  assert.ok(!layoutSrc.includes("to: '/gate/dispatch'"), 'Tanker Dispatch is merged into Milk Receipt Entry');
  assert.ok(layoutSrc.includes("to: '/gate'"), 'Must include Milk Receipt Entry');
  assert.ok(layoutSrc.includes("to: '/gate/gross-weight'"), 'Must include Gross Weight Entry');
  assert.ok(layoutSrc.includes("to: '/qc'"), 'Must include QC Inspection');
  assert.ok(layoutSrc.includes("to: '/unloading'"), 'Must include Unloading Queue');
  assert.ok(layoutSrc.includes("to: '/gate/tare-weight'"), 'Must include Tare Weight Entry');
  assert.ok(layoutSrc.includes("to: '/qc/cip'"), 'Must include CIP Sanitization');
  assert.ok(layoutSrc.includes("to: '/qc/gate-pass'"), 'Must include Gate Pass');
  assert.ok(layoutSrc.includes("to: '/gate/tanker-out'"), 'Must include Tanker Out');

  // Verify order in working flow: Receipt -> Gross -> QC -> Unload -> Tare -> CIP -> Gate Pass -> Exit
  const receiptIdx = layoutSrc.indexOf("to: '/gate'");
  const grossIdx = layoutSrc.indexOf("to: '/gate/gross-weight'");
  const qcIdx = layoutSrc.indexOf("to: '/qc'");
  const unloadIdx = layoutSrc.indexOf("to: '/unloading'");
  const tareIdx = layoutSrc.indexOf("to: '/gate/tare-weight'");
  const cipIdx = layoutSrc.indexOf("to: '/qc/cip'");
  const gatePassIdx = layoutSrc.indexOf("to: '/qc/gate-pass'");
  const tankerOutIdx = layoutSrc.indexOf("to: '/gate/tanker-out'");

  assert.ok(receiptIdx < grossIdx, 'Milk Receipt Entry must precede Gross Weight Entry');
  assert.ok(grossIdx < qcIdx, 'Gross Weight Entry must precede QC Inspection');
  assert.ok(qcIdx < unloadIdx, 'QC Inspection must precede Unloading Queue');
  assert.ok(unloadIdx < tareIdx, 'Unloading Queue must precede Tare Weight Entry');
  assert.ok(tareIdx < cipIdx, 'Tare Weight Entry must precede CIP Sanitization');
  assert.ok(cipIdx < gatePassIdx, 'CIP Sanitization must precede Gate Pass');
  assert.ok(gatePassIdx < tankerOutIdx, 'Gate Pass must precede Tanker Out');

  // Verify routes in App.tsx
  assert.ok(appSrc.includes('path="/gate/gross-weight"'), 'App.tsx must have /gate/gross-weight');
  assert.ok(appSrc.includes('path="/gate/tare-weight"'), 'App.tsx must have /gate/tare-weight');
  assert.ok(appSrc.includes('path="/qc/cip"'), 'App.tsx must have /qc/cip');
  assert.ok(appSrc.includes('path="/gate/tanker-out"'), 'App.tsx must have /gate/tanker-out');
  assert.ok(appSrc.includes('path="/qc/gate-pass"'), 'App.tsx must have /qc/gate-pass');
});

test('7. Admin-only data modification: edit/modify/delete actions are restricted to admin across UI and API', () => {
  const gateSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/plant/GateOperations.tsx'), 'utf8');
  const qcSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/plant/QCLab.tsx'), 'utf8');
  const unloadSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/plant/UnloadingBay.tsx'), 'utf8');
  const milkEntrySrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/unit/MilkEntry.tsx'), 'utf8');
  const milkRouteSrc = fs.readFileSync(path.resolve(__dirname, '../../backend/src/routes/milk.ts'), 'utf8');
  const tankerRouteSrc = fs.readFileSync(path.resolve(__dirname, '../../backend/src/routes/tanker.ts'), 'utf8');

  // Frontend UI guards
  assert.ok(gateSrc.includes("const isAdmin = (profile?.role || '').toLowerCase() === 'admin'"), 'GateOperations must derive isAdmin');
  assert.ok(qcSrc.includes("const isAdmin = (profile?.role || '').toLowerCase() === 'admin'"), 'QCLab must derive isAdmin');
  assert.ok(unloadSrc.includes("const isAdmin = (profile?.role || '').toLowerCase() === 'admin'"), 'UnloadingBay must derive isAdmin');
  assert.ok(!milkEntrySrc.includes("if (!r.is_locked) loadForEdit"), 'MilkEntry row click must require isAdmin');
  assert.ok(milkEntrySrc.includes("if (isAdmin && !r.is_locked) loadForEdit"), 'MilkEntry row click must check isAdmin');

  // Backend route guards
  assert.ok(milkRouteSrc.includes("router.patch('/:id', requireRole('admin')"), 'PATCH /milk/:id must be admin-only');
  assert.ok(milkRouteSrc.includes("router.delete('/:id', requireRole('admin')"), 'DELETE /milk/:id must be admin-only');
  assert.ok(tankerRouteSrc.includes("router.post('/:id/correct', requireRole('admin')"), 'POST /tanker/:id/correct must be admin-only');
  assert.ok(tankerRouteSrc.includes("router.delete('/:id', requireRole('admin')"), 'DELETE /tanker/:id must be admin-only');

  // TankerDetailsModal process flow buttons: Admin gets inline View + Modify dialog, Gate gets View only
  const detailsModalSrc = fs.readFileSync(path.resolve(__dirname, '../src/components/TankerDetailsModal.tsx'), 'utf8');
  assert.ok(detailsModalSrc.includes("const isGate = role === 'gate'"), 'TankerDetailsModal must check gate role');
  assert.ok(detailsModalSrc.includes('const canAct = (isAdmin || isGate) && (done || rejected)'), 'View allowed for admin and gate on completed/rejected stages');
  assert.ok(detailsModalSrc.includes('onClick={() => openModifyStage(s)}'), 'Modify button opens inline dialog without navigating away');
  assert.ok(detailsModalSrc.includes('/correct'), 'Inline modify dialog submits to /tanker/:id/correct');
});

test('8. AdminTankers Create Tanker dialog: button, ownership types, vehicle types, capacity options, and cell counts', () => {
  const adminTankersSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/admin/AdminTankers.tsx'), 'utf8');
  const createModalSrc = fs.readFileSync(path.resolve(__dirname, '../src/components/CreateTankerModal.tsx'), 'utf8');
  const tankerRouteSrc = fs.readFileSync(path.resolve(__dirname, '../../backend/src/routes/tanker.ts'), 'utf8');

  assert.ok(adminTankersSrc.includes('Create Tanker'), 'AdminTankers must have Create Tanker button');
  assert.ok(adminTankersSrc.includes('CreateTankerModal'), 'AdminTankers must render CreateTankerModal');

  assert.ok(createModalSrc.includes("'Private', 'Union', 'Federation'"), 'Type must have Private, Union, Federation');
  assert.ok(createModalSrc.includes("'Registered', 'Unregistered'"), 'Vehicle Type must have Registered, Unregistered');
  assert.ok(createModalSrc.includes('1400') && createModalSrc.includes('30000') && createModalSrc.includes('200000'), 'Vehicle Capacity(Kgs) must include uploaded values');
  assert.ok(createModalSrc.includes('[1, 2, 3]'), 'No.of Cells must have 1, 2, 3');
  assert.ok(createModalSrc.includes("'/tanker/create'"), 'CreateTankerModal must post to /tanker/create');
  assert.ok(tankerRouteSrc.includes("router.post('/create', requireRole('admin', 'gate', 'bmc')"), 'Backend must expose POST /tanker/create to admin, gate and bmc (forms create a missing tanker in place)');

  // Copyright footer in Layout and Login
  const layoutSrc = fs.readFileSync(path.resolve(__dirname, '../src/components/Layout.tsx'), 'utf8');
  const loginSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/Login.tsx'), 'utf8');
  assert.ok(layoutSrc.includes('Azhizen Solutions (OPC) Private Limited'), 'Layout must include Azhizen copyright footer');
  assert.ok(loginSrc.includes('Azhizen Solutions (OPC) Private Limited'), 'Login must include Azhizen copyright footer');

  // Reports dropdown and standalone Norms nav item
  assert.ok(layoutSrc.includes("to: '/admin/reports/ack'"), 'Reports must include Milk ACK (Analytical) Report');
  assert.ok(layoutSrc.includes('Milk ACK (Analytical) Report'), 'Reports nav must label second Milk ACK report as Milk ACK (Analytical) Report');
  assert.ok(layoutSrc.includes("to: '/admin/reports/recon'"), 'Reports must include Reconciliation Report');
  assert.ok(layoutSrc.indexOf("to: '/admin/milk-ack'") < layoutSrc.indexOf("to: '/admin/tankers'"), 'Milk Ack Report must be under Reports above Tankers');
  assert.ok(layoutSrc.indexOf("to: '/admin/dmr-report'") < layoutSrc.indexOf("to: '/admin/tankers'"), 'DMR Report must be under Reports above Tankers');
  assert.ok(layoutSrc.indexOf("to: '/admin/norms'") > layoutSrc.indexOf("to: '/admin/bmc-dmr'"), 'Norms must be a separate item below BMCs');

  // AdminReports: no tab switcher or quick-period download buttons, and Download PDF across report/export pages
  const adminReportsSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/admin/AdminReports.tsx'), 'utf8');
  assert.ok(!adminReportsSrc.includes('rp-tabs'), 'AdminReports must not render tab switcher');
  assert.ok(!adminReportsSrc.includes('Milk Bill Union Reports'), 'AdminReports must not render Milk Bill Union Reports header');
  assert.ok(adminReportsSrc.includes('Milk ACK (Analytical) Report'), 'AdminReports must title page Milk ACK (Analytical) Report');
  assert.ok(adminReportsSrc.includes('Download PDF'), 'AdminReports must include Download PDF');

  // AdminMilkAck: both Month/PERIODS and DATE RANGE quick presets
  const adminMilkAckSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/admin/AdminMilkAck.tsx'), 'utf8');
  for (const label of ['PERIODS', 'DATE RANGE', 'Today', 'Yesterday', 'This week', 'Last week', 'This month', 'Last month', 'Custom']) {
    assert.ok(adminMilkAckSrc.includes(label), `AdminMilkAck must include ${label}`);
  }
  for (const rel of [
    '../src/pages/admin/AdminMilkAck.tsx',
    '../src/pages/admin/AdminDmrReport.tsx',
    '../src/pages/admin/AdminBmcDmr.tsx',
    '../src/pages/admin/AdminBmcReceipts.tsx',
    '../src/pages/admin/AdminMilkRecords.tsx',
    '../src/pages/production/ProductionLedger.tsx',
    '../src/pages/production/ProductionStatement.tsx',
  ]) {
    const src = fs.readFileSync(path.resolve(__dirname, rel), 'utf8');
    assert.ok(src.includes('Download PDF') || src.includes("t('exportPdf')"), `${rel} must include a PDF download button`);
  }
});

test('Production reports are for the production team only, not admin', () => {
  const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
  const app = read('App.tsx');
  for (const route of ['/production/receipt-register', '/production/bmc-loss']) {
    const line = app.split('\n').find((l) => l.includes(`path="${route}"`));
    assert.ok(line, `${route} route exists`);
    assert.ok(line.includes('role="production"') && !line.includes('admin'), `${route} is production only`);
  }
  const layout = read('Layout.tsx'.replace('Layout', 'components/Layout'));
  const adminNav = layout.slice(layout.indexOf('const adminNav'), layout.indexOf('const productionNav'));
  assert.ok(!adminNav.includes('receipt-register') && !adminNav.includes('bmc-loss'), 'admin menu has no production reports');
  assert.ok(layout.slice(layout.indexOf('const productionNav')).includes('/production/receipt-register'), 'production menu has the register');
});

test('Tanker records has a CC to CC tab listing the transfers', () => {
  const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
  assert.ok(read('pages/admin/AdminTankerRecords.tsx').includes('<CcToCcRecords'), 'tab renders CcToCcRecords');
  assert.ok(read('components/CcToCcRecords.tsx').includes("'/transfers'"), 'reads the transfers API');
});

test('Tanker records All tab also lists CC to CC dispatches as rows', () => {
  const src = fs.readFileSync(new URL('../src/pages/admin/AdminTankerRecords.tsx', import.meta.url), 'utf8');
  assert.ok(src.includes("api.get<any[]>('/transfers'"), 'loads the transfers for the period');
  assert.ok(src.includes('is_transfer'), 'marks transfer rows');
  assert.ok(src.includes('rows={loading ? [] : tableRows}'), 'table shows tanker and CC to CC rows together');
});

test('admin has a Transfer to Other Dairy section (dispatch + acknowledgement) and no Stock Now page', () => {
  const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
  const nav = read('components/Layout.tsx');
  assert.ok(nav.includes("'Transfer to Other Dairy'"), 'section exists');
  assert.ok(nav.includes("to: '/admin/transfers/acknowledgement'"), 'acknowledgement entry');
  assert.ok(!nav.includes('Stock Now'), 'no Stock Now entry');
  const app = read('App.tsx');
  assert.ok(app.includes('<AdminTransfers view="ack" />'), 'acknowledgement route');
  assert.ok(!app.includes('AdminStockNow'), 'Stock Now page removed');
});

test('Common motion system and TankerFlowAnimation are centralized and reused without redundancy', () => {
  const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
  assert.ok(read('index.css').includes("@import './styles/motion.css';"), 'index.css imports centralized motion.css');
  const motionCss = read('styles/motion.css');
  assert.ok(motionCss.includes('prefers-reduced-motion'), 'motion.css respects reduced motion');
  const motionTsx = read('components/Motion.tsx');
  for (const sym of ['MotionPage', 'MotionStagger', 'MotionItem', 'MotionModal', 'AnimatedNumber']) {
    assert.ok(motionTsx.includes(`export function ${sym}`), `Motion.tsx exports ${sym}`);
  }
  assert.ok(read('components/PageLayout.tsx').includes('motion-page'), 'Page wrapper applies motion-page globally');
  assert.ok(read('components/DataTable.tsx').includes('motion-table'), 'DataTable applies motion-table globally');
  assert.ok(read('components/StagePipeline.tsx').includes('motion-stage-active'), 'StagePipeline pulses active stage');
  assert.ok(read('components/CreateTankerModal.tsx').includes('MotionModal'), 'CreateTankerModal uses shared MotionModal');
  assert.ok(read('components/TankerDetailsModal.tsx').includes('motion-modal-backdrop'), 'TankerDetailsModal uses shared modal motion classes');
  assert.ok(read('pages/admin/AdminDashboard.tsx').includes('motion-stagger'), 'AdminDashboard staggers KPI grid');
  assert.ok(read('pages/unit/UnitDashboard.tsx').includes('motion-stagger'), 'UnitDashboard staggers KPI grid');
  const flowSrc = read('components/TankerFlowAnimation.tsx');
  assert.ok(flowSrc.includes('TankerFlowAnimation'), 'TankerFlowAnimation component exists');
  assert.ok(read('pages/admin/AdminTankerRecords.tsx').includes('<TankerFlowAnimation'), 'AdminTankerRecords renders TankerFlowAnimation');
});

test('popups and pages fit phone screens: scrollable popups, dvh heights, bounded inputs', () => {
  const css = fs.readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.ok(css.includes('[aria-modal="true"], .modal-backdrop'), 'every popup is scrollable');
  assert.ok(css.includes('100dvh'), 'uses the visible height on phones');
  assert.ok(css.includes('input[type="date"]'), 'date and time inputs are bounded');
});

test('Production ledger: summary cards and a standard table of entered days only', () => {
  const src = fs.readFileSync(new URL('../src/pages/production/ProductionLedger.tsx', import.meta.url), 'utf8');
  assert.ok(src.includes('<DataTable<Day>'), 'uses the shared table');
  assert.ok(src.includes('Received today') && src.includes('Closing balance') && src.includes('Received this month'), 'summary cards');
  assert.ok(src.includes('d.date <= today'), 'no rows for dates that have not happened');
  assert.ok(src.includes('+ Add entry'), 'entries are added from a form');
});

test('Production ledger: entries are lines with a party, a reason for edits and cancel instead of delete', () => {
  const src = fs.readFileSync(new URL('../src/pages/production/ProductionLedger.tsx', import.meta.url), 'utf8');
  assert.ok(src.includes('/production/ledger/${productId}/lines'), 'lines are posted');
  assert.ok(src.includes('/production/lines/${form.id}') && src.includes('Reason for this change (required)'), 'edits need a reason');
  assert.ok(src.includes('/void') && src.includes('Cancel entry'), 'entries are cancelled, not deleted');
  assert.ok(src.includes('+ New party') && src.includes('/production/parties'), 'parties can be added in the form');
  assert.ok(src.includes('Change history'), 'change history is visible');
});

test('Portal milk sync lives on the BMC Receipts page, in the shared table, with no separate page', () => {
  const src = fs.readFileSync(new URL('../src/pages/admin/AdminBmcReceipts.tsx', import.meta.url), 'utf8');
  assert.ok(src.includes('Sync milk entry') && src.includes('/portal-sync/milk'), 'sync button');
  assert.ok(src.includes('<DataTable<FlatRow>') && src.includes('Portal AM') && src.includes('Sync history'));
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.ok(!app.includes('/admin/portal-sync'), 'no separate route');
});

test('BMC Abstract and Detail reports: cans, litres, fat and SNF from the portal, admin sync, BMC read-only', () => {
  const abs = fs.readFileSync(new URL('../src/pages/unit/BmcAbstractReport.tsx', import.meta.url), 'utf8');
  assert.ok(abs.includes('StatusBadge') && abs.includes('Cans') && abs.includes('Fat %') && abs.includes('SNF %') && abs.includes('Net Total'));
  assert.ok(abs.includes('/portal-sync/abstract') && abs.includes('Sync milk entry') && abs.includes('isAdmin'));
  const det = fs.readFileSync(new URL('../src/pages/unit/BmcDetailReport.tsx', import.meta.url), 'utf8');
  assert.ok(det.includes('/portal-sync/detail') && det.includes('Cluster') && det.includes('Lt Fat') && det.includes('Net Total') && det.includes('StatusBadge'));
  assert.ok(!fs.existsSync(new URL('../src/pages/admin/AdminBmcReport.tsx', import.meta.url)), 'the old report is gone');
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  for (const r of ['/admin/bmc-abstract', '/bmc/abstract', '/admin/bmc-detail', '/bmc/detail']) assert.ok(app.includes(r), r);
});
