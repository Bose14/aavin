import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import {
  MfgError, createRequest, getChart, getSettings, listCharts, listRequests, listTemplates, moveChart, previewChart,
  saveChart, setRequestStatus, buildInputs, type ChartBody,
} from '../lib/mfgStore';
import { suggestMix, specificGravity } from '../lib/prepChart';
import { getDaily, getClose, saveClose, confirmClose, getDashboard } from '../lib/mfgCloseStore';
import { getStmt } from '../lib/stmtStore';
import { buildStmtWorkbook } from '../lib/stmt';
import { buildTs, buildTsWorkbook } from '../lib/tsReport';
import { buildBlockWorkbook } from '../lib/dayBlocks';
import { getPrepReport, getSepAct } from '../lib/dayBlocksStore';
import { buildConsumablesWorkbook } from '../lib/consumables';
import { addTypedEntry, cancelTypedEntry, getTypedEntries, getConsumables, getRegister, getStatement } from '../lib/productRegisterStore';
import { buildRegisterSheets, buildStatementWorkbook } from '../lib/productRegister';
import { getAudit } from '../lib/auditStore';
import { buildAuditWorkbook } from '../lib/auditReports';
import { addPartyEntry, cancelPartyEntry, capacityAudit, getCapacity, partyStock, saveCapacity } from '../lib/capacityPartyStore';
import { buildCapacityWorkbook } from '../lib/capacityParty';
import { financialYear } from '../lib/auditReports';
import { addRegisterRows, cancelRegisterEntry, getRegisterPage, registerEntries } from '../lib/registerStore';
import { buildRegisterWorkbook } from '../lib/registers';
import { getStg } from '../lib/stgStore';
import { addDispatchEntry, addJobEntry, cancelJobEntry, createJob, jobOptions, listJobs, setJobStatus } from '../lib/jobWorkStore';
import { buildStgWorkbook } from '../lib/stg';
import { buildSolidStgWorkbook, solidStg } from '../lib/stgSolids';
import { STOCK_ENTRY_TYPES } from '../lib/stockEntryTypes';
import { setTolerance, listDispatches, saveDispatch, confirmDispatch } from '../lib/mfgPackStore';
import {
  acknowledgeIssue, addLab, availability, confirmBatch, getBatch, getIssue, issueChart, listBatches, saveBatch, startBatch,
  stockBalances, stockLedger, type BatchBody,
} from '../lib/mfgBatchStore';
import { curdSetup, previewSachets, listSachetRuns, getSachetRun, saveSachetRun, confirmSachetRun, deleteSachetRun } from '../lib/curdSachetStore';
import { listProcessProducts, getTemplate, saveTemplate, processDefaults, previewProcess, listProcessCharts, getProcessChart, saveProcessChart, confirmProcessChart } from '../lib/processChartStore';
import { listProducts, createProduct, updateProduct, deleteProduct, getProductTemplate, saveProductTemplate, type TemplateBody } from '../lib/mfgProductStore';
import { getNorms, listNormConfig, setNorm } from '../lib/unitNorms';
import { REPORTS, assertReportOn, canConfigure, listReportConfig, setReportEnabled } from '../lib/unitConfig';
import { fail as sendFail } from '../lib/http';
import { todayIst } from '../lib/common';
import { numericParams } from '../middleware/idParams';

const router = Router();
numericParams(router, 'id', 'productId', 'lineId');
router.use(authMiddleware);
router.use(requireRole('admin', 'production'));

const fail = (res: import('express').Response, req: import('express').Request, err: unknown) => sendFail(res, req, err, MfgError);
const who = (req: import('express').Request) => ({ unit: req.profile.dairy_unit_id as string, id: String(req.profile.id), name: String(req.profile.full_name ?? req.user.email ?? 'Staff') });

// a report the dairy switched off in Unit Setup is closed for its screen and its API
router.use(async (req, res, next) => {
  const seg = `/${req.path.split('/')[1] ?? ''}`;
  const rep = REPORTS.find((r) => r.api === seg);
  if (!rep) { next(); return; }
  try { await assertReportOn(who(req).unit, rep.key); next(); } catch (err) { fail(res, req, err); }
});

// ---- Unit Setup: which reports this dairy shows (admin and production change it; production reads it for its menu) ----
router.get('/config/reports', async (req, res) => { try { res.json({ reports: await listReportConfig(who(req).unit), can_edit: canConfigure(req.profile) }); } catch (err) { fail(res, req, err); } });
router.put('/config/reports/:key', async (req, res) => {
  try {
    if (!canConfigure(req.profile)) { res.status(403).json({ error: 'Only the admin or the production team can change the setup.' }); return; }
    const w = who(req); res.json(await setReportEnabled(w.unit, w.id, w.name, String(req.params.key), req.body?.enabled));
  } catch (err) { fail(res, req, err); }
});

router.get('/config/norms', async (req, res) => { try { res.json({ norms: await listNormConfig(who(req).unit), can_edit: canConfigure(req.profile) }); } catch (err) { fail(res, req, err); } });
// body { value: number } sets the dairy's own value, { value: null } goes back to the standard value
router.put('/config/norms/:key', async (req, res) => {
  try {
    if (!canConfigure(req.profile)) { res.status(403).json({ error: 'Only the admin or the production team can change the setup.' }); return; }
    const w = who(req); res.json(await setNorm(w.unit, w.id, w.name, String(req.params.key), req.body && 'value' in req.body ? req.body.value : undefined));
  } catch (err) { fail(res, req, err); }
});

// GET /mfg/templates — products that can be produced, with their allowed ingredients
router.get('/templates', async (req, res) => {
  try { res.json({ templates: await listTemplates(who(req).unit), settings: await getSettings(who(req).unit) }); } catch (err) { fail(res, req, err); }
});

// ---- products of this dairy unit (the unit comes from the login, never from the request) ----
router.get('/products', async (req, res) => { try { res.json(await listProducts(who(req).unit)); } catch (err) { fail(res, req, err); } });
router.post('/products', async (req, res) => { try { const w = who(req); res.status(201).json(await createProduct(w.unit, w.id, w.name, req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.put('/products/:id', async (req, res) => { try { const w = who(req); res.json(await updateProduct(w.unit, w.id, w.name, Number(req.params.id), req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.delete('/products/:id', async (req, res) => { try { const w = who(req); res.json(await deleteProduct(w.unit, w.id, w.name, Number(req.params.id))); } catch (err) { fail(res, req, err); } });
router.get('/products/:id/template', async (req, res) => { try { res.json(await getProductTemplate(who(req).unit, Number(req.params.id))); } catch (err) { fail(res, req, err); } });
router.put('/products/:id/template', async (req, res) => { try { const w = who(req); res.json(await saveProductTemplate(w.unit, w.id, w.name, Number(req.params.id), (req.body ?? {}) as TemplateBody)); } catch (err) { fail(res, req, err); } });
// plant capacity per day, set on the product
router.get('/products/:id/capacity', async (req, res) => {
  try { res.json({ ...await getCapacity(who(req).unit, Number(req.params.id)), can_edit: canConfigure(req.profile) }); } catch (err) { fail(res, req, err); }
});
router.put('/products/:id/capacity', async (req, res) => {
  try {
    if (!canConfigure(req.profile)) { res.status(403).json({ error: 'Only the admin or the production team can change the setup.' }); return; }
    const w = who(req); res.json(await saveCapacity(w.unit, w.id, w.name, Number(req.params.id), req.body ?? {}));
  } catch (err) { fail(res, req, err); }
});

router.get('/requests', async (req, res) => { try { res.json(await listRequests(who(req).unit)); } catch (err) { fail(res, req, err); } });
router.post('/requests', async (req, res) => {
  try { const w = who(req); res.status(201).json(await createRequest(w.unit, w.id, w.name, req.body ?? {})); } catch (err) { fail(res, req, err); }
});
router.post('/requests/:id/:action', async (req, res) => {
  try {
    if (req.params.action !== 'acknowledge' && req.params.action !== 'cancel') { res.status(404).json({ error: 'Not found' }); return; }
    const w = who(req);
    await setRequestStatus(w.unit, w.id, w.name, Number(req.params.id), req.params.action === 'acknowledge' ? 'acknowledged' : 'cancelled');
    res.json({ ok: true });
  } catch (err) { fail(res, req, err); }
});

router.get('/charts', async (req, res) => { try { res.json(await listCharts(who(req).unit)); } catch (err) { fail(res, req, err); } });
router.get('/charts/:id', async (req, res) => {
  try { const c = await getChart(who(req).unit, Number(req.params.id)); res.json({ ...c, issue: await getIssue(Number(req.params.id)) }); } catch (err) { fail(res, req, err); }
});

// POST /mfg/charts/calc — live calculation while the planner types (nothing is saved)
router.post('/charts/calc', async (req, res) => {
  try {
    const body = (req.body ?? {}) as ChartBody;
    const result = await previewChart(who(req).unit, Number(body.product_id), body);
    const needs = result.lines.map((l) => ({ product_id: Number(l.item_id), qty_kg: l.qty_kg, qty_l: l.qty_l ?? null }));
    const avail = await availability(who(req).unit, needs, body.id ? Number(body.id) : null);
    res.json({ ...result, availability: avail });
  } catch (err) { fail(res, req, err); }
});

// POST /mfg/charts/suggest — milk, skim and SMP that give exactly the target (the planner still types the final values)
router.post('/charts/suggest', async (req, res) => {
  try {
    const body = (req.body ?? {}) as ChartBody;
    const templates = await listTemplates(who(req).unit);
    const t = templates.find((x) => x.product_id === Number(body.product_id));
    if (!t) throw new MfgError('This product has no preparation template yet.');
    const { header, lines } = buildInputs(t, body);
    const get = (code: string) => lines.find((l) => l.code === code);
    const milk = lines.find((l) => l.is_balancing); const skim = get('SKIM_MILK'); const smp = get('SMP');
    if (!milk || !skim || !smp) throw new MfgError('Add skim milk and SMP to the chart first.');
    const sol = suggestMix(header,
      { fat: Number(milk.fat_pct), snf: Number(milk.snf_pct) }, { fat: Number(skim.fat_pct), snf: Number(skim.snf_pct) }, { fat: Number(smp.fat_pct), snf: Number(smp.snf_pct) });
    if (!sol) throw new MfgError('These ingredients cannot reach the target. Check their fat and SNF.');
    const sg = (l: typeof milk) => specificGravity(Number(l.fat_pct), Number(l.snf_pct));
    res.json({ ...sol, milk_litres: sol.milk_kg / sg(milk), skim_litres: sol.skim_kg / sg(skim) });
  } catch (err) { fail(res, req, err); }
});

router.post('/charts', async (req, res) => {
  try { const w = who(req); res.status(201).json(await saveChart(w.unit, w.id, w.name, null, (req.body ?? {}) as ChartBody)); } catch (err) { fail(res, req, err); }
});
router.put('/charts/:id', async (req, res) => {
  try { const w = who(req); res.json(await saveChart(w.unit, w.id, w.name, Number(req.params.id), (req.body ?? {}) as ChartBody)); } catch (err) { fail(res, req, err); }
});
router.post('/charts/:id/issue', async (req, res) => {
  try { const w = who(req); await issueChart(w.unit, w.id, w.name, Number(req.params.id), req.body?.remarks); res.json({ status: 'issued' }); } catch (err) { fail(res, req, err); }
});
router.post('/charts/:id/acknowledge-issue', async (req, res) => {
  try { const w = who(req); await acknowledgeIssue(w.unit, w.id, w.name, Number(req.params.id)); res.json({ ok: true }); } catch (err) { fail(res, req, err); }
});
router.post('/charts/:id/start', async (req, res) => {
  try { const w = who(req); res.status(201).json(await startBatch(w.unit, w.id, w.name, Number(req.params.id))); } catch (err) { fail(res, req, err); }
});
router.post('/charts/:id/:action', async (req, res) => {
  try {
    if (!['submit', 'approve', 'reopen', 'cancel'].includes(req.params.action)) { res.status(404).json({ error: 'Not found' }); return; } const w = who(req); res.json({ status: await moveChart(w.unit, w.id, w.name, Number(req.params.id), req.params.action) }); } catch (err) { fail(res, req, err); }
});

// ---- stock ----
router.get('/stock', async (req, res) => { try { res.json(await stockBalances(who(req).unit)); } catch (err) { fail(res, req, err); } });
router.get('/stock/:productId/ledger', async (req, res) => { try { res.json(await stockLedger(who(req).unit, Number(req.params.productId))); } catch (err) { fail(res, req, err); } });
router.get('/stock/entries', async (req, res) => { try { res.json(await getTypedEntries(who(req).unit, String(req.query.from ?? ''), String(req.query.to ?? ''))); } catch (err) { fail(res, req, err); } });
router.post('/stock/entries', async (req, res) => { try { const w = who(req); res.status(201).json(await addTypedEntry(w.unit, w.id, w.name, req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.post('/stock/entries/:id/cancel', async (req, res) => { try { const w = who(req); res.json(await cancelTypedEntry(w.unit, w.id, w.name, Number(req.params.id))); } catch (err) { fail(res, req, err); } });

// ---- production batches ----
router.get('/batches', async (req, res) => { try { res.json(await listBatches(who(req).unit)); } catch (err) { fail(res, req, err); } });
router.get('/batches/:id', async (req, res) => { try { res.json(await getBatch(who(req).unit, Number(req.params.id))); } catch (err) { fail(res, req, err); } });
router.put('/batches/:id', async (req, res) => {
  try { const w = who(req); await saveBatch(w.unit, w.id, w.name, Number(req.params.id), (req.body ?? {}) as BatchBody); res.json(await getBatch(w.unit, Number(req.params.id))); } catch (err) { fail(res, req, err); }
});
router.post('/batches/:id/lab', async (req, res) => {
  try { const w = who(req); await addLab(w.unit, w.id, w.name, Number(req.params.id), req.body ?? {}); res.status(201).json(await getBatch(w.unit, Number(req.params.id))); } catch (err) { fail(res, req, err); }
});
router.post('/batches/:id/confirm', async (req, res) => {
  try { const w = who(req); res.json(await confirmBatch(w.unit, w.id, w.name, Number(req.params.id))); } catch (err) { fail(res, req, err); }
});

// ---- dispatch ----
router.put('/weighment-tolerance', async (req, res) => { try { await setTolerance(who(req).unit, req.body?.value); res.json({ ok: true }); } catch (err) { fail(res, req, err); } });
router.get('/dispatches', async (req, res) => { try { res.json(await listDispatches(who(req).unit)); } catch (err) { fail(res, req, err); } });
router.post('/dispatches', async (req, res) => { try { const w = who(req); res.status(201).json(await saveDispatch(w.unit, w.id, w.name, null, req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.put('/dispatches/:id', async (req, res) => { try { const w = who(req); res.json(await saveDispatch(w.unit, w.id, w.name, Number(req.params.id), req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.post('/dispatches/:id/confirm', async (req, res) => { try { const w = who(req); res.json(await confirmDispatch(w.unit, w.id, w.name, Number(req.params.id))); } catch (err) { fail(res, req, err); } });

// ---- daily ledger and day close ----
router.get('/daily-ledger', async (req, res) => { try { res.json(await getDaily(who(req).unit, String(req.query.date ?? ''))); } catch (err) { fail(res, req, err); } });
router.get('/stock-dashboard', async (req, res) => { try { res.json(await getDashboard(who(req).unit, String(req.query.from ?? ''), String(req.query.to ?? ''))); } catch (err) { fail(res, req, err); } });
router.get('/day-close/:date', async (req, res) => { try { res.json(await getClose(who(req).unit, req.params.date)); } catch (err) { fail(res, req, err); } });
router.put('/day-close/:date', async (req, res) => { try { const w = who(req); res.json(await saveClose(w.unit, w.id, w.name, req.params.date, req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.post('/day-close/:date/confirm', async (req, res) => { try { const w = who(req); res.json(await confirmClose(w.unit, w.id, w.name, req.params.date)); } catch (err) { fail(res, req, err); } });

// ---- typed stock entry types ----
// ---- Job work: material converted by one side for the other ----
router.get('/jobs', async (req, res) => { try { res.json(await listJobs(who(req).unit)); } catch (err) { fail(res, req, err); } });
router.get('/jobs/options', async (req, res) => { try { res.json(await jobOptions(who(req).unit)); } catch (err) { fail(res, req, err); } });
router.post('/jobs', async (req, res) => { try { const w = who(req); res.status(201).json(await createJob(w.unit, w.id, w.name, req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.post('/jobs/dispatch-entries', async (req, res) => { try { const w = who(req); res.status(201).json(await addDispatchEntry(w.unit, w.id, w.name, req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.post('/jobs/:id/entries', async (req, res) => { try { const w = who(req); res.status(201).json(await addJobEntry(w.unit, w.id, w.name, Number(req.params.id), req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.post('/jobs/:id/entries/:lineId/cancel', async (req, res) => { try { const w = who(req); res.json(await cancelJobEntry(w.unit, w.id, w.name, Number(req.params.id), Number(req.params.lineId))); } catch (err) { fail(res, req, err); } });
router.put('/jobs/:id/status', async (req, res) => { try { const w = who(req); res.json(await setJobStatus(w.unit, w.id, w.name, Number(req.params.id), req.body?.status)); } catch (err) { fail(res, req, err); } });

router.get('/stock-entry-types', (_req, res) => { res.json(Object.entries(STOCK_ENTRY_TYPES).map(([code, t]) => ({ code, ...t }))); });
// ---- product register and period statement (read the stock ledger only) ----
const registerFor = (req: import('express').Request) => getRegister(who(req).unit, Number(req.query.product_id ?? 0), String(req.query.from ?? ''), String(req.query.to ?? ''), req.query.all === '1');
const statementFor = (req: import('express').Request) => getStatement(who(req).unit, String(req.query.from ?? ''), String(req.query.to ?? ''));
const sendXlsx = (res: import('express').Response, name: string, buf: Buffer) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
  res.send(buf);
};
router.get('/product-register', async (req, res) => { try { res.json(await registerFor(req)); } catch (err) { fail(res, req, err); } });
router.get('/product-register/xlsx', async (req, res) => {
  try {
    const r = await registerFor(req);
    sendXlsx(res, `Register_${r.product.code}_${r.from}_${r.to}`, await buildRegisterSheets(r.product.name, r, r.from, r.to));
  } catch (err) { fail(res, req, err); }
});
router.get('/consumables', async (req, res) => { try { res.json(await getConsumables(who(req).unit, String(req.query.from ?? ''), String(req.query.to ?? ''))); } catch (err) { fail(res, req, err); } });
router.get('/consumables/xlsx', async (req, res) => {
  try {
    const c = await getConsumables(who(req).unit, String(req.query.from ?? ''), String(req.query.to ?? ''));
    sendXlsx(res, `Consumables_${c.from}_${c.to}`, await buildConsumablesWorkbook(c, c.from, c.to));
  } catch (err) { fail(res, req, err); }
});
router.get('/period-statement', async (req, res) => { try { res.json(await statementFor(req)); } catch (err) { fail(res, req, err); } });
router.get('/period-statement/xlsx', async (req, res) => {
  try {
    const r = await statementFor(req);
    sendXlsx(res, `Statement_${r.from}_${r.to}`, await buildStatementWorkbook(r.rows, r.from, r.to));
  } catch (err) { fail(res, req, err); }
});

// ---- year-end audit abstracts (financial year) ----
// stock held for other unions: entered on the Stock page, a separate account
router.get('/party-stock', async (req, res) => { try { res.json(await partyStock(who(req).unit, String(req.query.date ?? ''))); } catch (err) { fail(res, req, err); } });
router.post('/party-stock', async (req, res) => { try { const w = who(req); res.status(201).json(await addPartyEntry(w.unit, w.id, w.name, req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.post('/party-stock/:id/cancel', async (req, res) => { try { const w = who(req); res.json(await cancelPartyEntry(w.unit, w.id, w.name, Number(req.params.id))); } catch (err) { fail(res, req, err); } });
// daily registers: consumables, curd crates and vehicle penalty
router.get('/registers/:kind', async (req, res) => {
  try { res.json(await getRegisterPage(who(req).unit, req.params.kind, String(req.query.from ?? ''), String(req.query.to ?? ''))); } catch (err) { fail(res, req, err); }
});
router.get('/registers/:kind/xlsx', async (req, res) => {
  try {
    const [from, to] = [String(req.query.from ?? ''), String(req.query.to ?? '')];
    const r = await registerEntries(who(req).unit, req.params.kind, from, to);
    sendXlsx(res, `${r.kind}_${from}_${to}`, await buildRegisterWorkbook(r.kind, r.entries));
  } catch (err) { fail(res, req, err); }
});
router.post('/registers/:kind', async (req, res) => { try { const w = who(req); res.status(201).json(await addRegisterRows(w.unit, w.id, w.name, req.params.kind, req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.post('/registers/:kind/:id/cancel', async (req, res) => { try { const w = who(req); res.json(await cancelRegisterEntry(w.unit, w.id, w.name, Number(req.params.id))); } catch (err) { fail(res, req, err); } });
router.get('/audit/capacity', async (req, res) => {
  try { const y = financialYear(Number(req.query.year), todayIst()); res.json(await capacityAudit(who(req).unit, y.from, y.to)); } catch (err) { fail(res, req, err); }
});
router.get('/audit/capacity/xlsx', async (req, res) => {
  try {
    const y = financialYear(Number(req.query.year), todayIst());
    sendXlsx(res, `Capacity_register_${y.from}_${y.to}`, await buildCapacityWorkbook(await capacityAudit(who(req).unit, y.from, y.to)));
  } catch (err) { fail(res, req, err); }
});
router.get('/audit', async (req, res) => { try { res.json(await getAudit(who(req).unit, Number(req.query.year))); } catch (err) { fail(res, req, err); } });
router.get('/audit/xlsx', async (req, res) => {
  try {
    const a = await getAudit(who(req).unit, Number(req.query.year));
    const statement = await getStatement(who(req).unit, a.from, a.to);
    sendXlsx(res, `Audit_${a.from}_${a.to}`, await buildAuditWorkbook(a, statement.rows));
  } catch (err) { fail(res, req, err); }
});

// ---- STG sheet (receipt and disposal statement of each product) ----
const stgFor = (req: import('express').Request) => getStg(who(req).unit, String(req.query.date ?? ''));
router.get('/stg', async (req, res) => { try { const r = await stgFor(req); res.json({ ...r, solids: solidStg(r.sections) }); } catch (err) { fail(res, req, err); } });
router.get('/stg/xlsx', async (req, res) => {
  try {
    const r = await stgFor(req);
    const buf = await buildStgWorkbook(r.sections, r.date, r.union_name);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="STG_${r.date}.xlsx"`);
    res.send(buf);
  } catch (err) { fail(res, req, err); }
});

router.get('/stg/solids/xlsx', async (req, res) => {
  try {
    const r = await stgFor(req);
    const buf = await buildSolidStgWorkbook(solidStg(r.sections), r.date, r.union_name);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="STG_solids_${r.date}.xlsx"`);
    res.send(buf);
  } catch (err) { fail(res, req, err); }
});

// ---- STMT sheet (milk and cream stock statement) ----
router.get('/stmt', async (req, res) => { try { res.json(await getStmt(who(req).unit, String(req.query.date ?? ''))); } catch (err) { fail(res, req, err); } });
router.get('/stmt/xlsx', async (req, res) => {
  try {
    const r = await getStmt(who(req).unit, String(req.query.date ?? ''));
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="STMT_${r.date}.xlsx"`);
    res.send(await buildStmtWorkbook(r, r.date));
  } catch (err) { fail(res, req, err); }
});

// ---- TS sheet (daily milk solid balance, a summary of STG) ----
const tsFor = async (req: import('express').Request) => {
  const r = await getStg(who(req).unit, String(req.query.date ?? ''));
  return { date: r.date, union_name: r.union_name, rows: buildTs(r.sections, r.norm_pct, await getNorms(who(req).unit), r.cup_curd) };
};
router.get('/ts', async (req, res) => { try { res.json(await tsFor(req)); } catch (err) { fail(res, req, err); } });
router.get('/ts/xlsx', async (req, res) => {
  try {
    const r = await tsFor(req);
    const buf = await buildTsWorkbook(r.rows, r.date, r.union_name);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="TS_${r.date}.xlsx"`);
    res.send(buf);
  } catch (err) { fail(res, req, err); }
});

// ---- preparation charts and separation act of a day, as the sheets ----
for (const [path, load, file] of [['/prep-report', getPrepReport, 'STD_CALCULATION'], ['/sep-act', getSepAct, 'SEPARATION_ACT']] as const) {
  router.get(path, async (req, res) => { try { res.json(await load(who(req).unit, String(req.query.date ?? ''))); } catch (err) { fail(res, req, err); } });
  router.get(`${path}/xlsx`, async (req, res) => {
    try {
      const r = await load(who(req).unit, String(req.query.date ?? ''));
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${file}_${r.date}.xlsx"`);
      res.send(await buildBlockWorkbook(r, file));
    } catch (err) { fail(res, req, err); }
  });
}

// ---- process charts: one product split into others by the template set on the product (Whole Milk -> Skim Milk + Cream, ...) ----
router.get('/products/:id/process-template', async (req, res) => { try { res.json(await getTemplate(who(req).unit, Number(req.params.id))); } catch (err) { fail(res, req, err); } });
router.put('/products/:id/process-template', async (req, res) => { try { const w = who(req); res.json(await saveTemplate(w.unit, w.id, w.name, Number(req.params.id), req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.get('/process/products', async (req, res) => { try { res.json(await listProcessProducts(who(req).unit)); } catch (err) { fail(res, req, err); } });
router.get('/process/defaults', async (req, res) => { try { res.json(await processDefaults(who(req).unit, Number(req.query.product_id))); } catch (err) { fail(res, req, err); } });
router.post('/process/preview', async (req, res) => { try { res.json(await previewProcess(who(req).unit, req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.get('/process-charts', async (req, res) => { try { res.json(await listProcessCharts(who(req).unit)); } catch (err) { fail(res, req, err); } });
router.get('/process-charts/:id', async (req, res) => { try { res.json(await getProcessChart(who(req).unit, Number(req.params.id))); } catch (err) { fail(res, req, err); } });
router.post('/process-charts', async (req, res) => { try { const w = who(req); res.status(201).json(await saveProcessChart(w.unit, w.id, w.name, null, req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.put('/process-charts/:id', async (req, res) => { try { const w = who(req); res.json(await saveProcessChart(w.unit, w.id, w.name, Number(req.params.id), req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.post('/process-charts/:id/confirm', async (req, res) => { try { const w = who(req); res.json(await confirmProcessChart(w.unit, w.id, w.name, Number(req.params.id))); } catch (err) { fail(res, req, err); } });

// ---- curd sachets: sachets of 100 g, 120 g and 500 g made from the curd milk issued, with the film used (docs/curd-sachet-flow.md) ----
router.get('/curd-sachets/setup', async (req, res) => { try { const w = who(req); res.json(await curdSetup(w.unit, w.id, w.name)); } catch (err) { fail(res, req, err); } });
router.post('/curd-sachets/preview', async (req, res) => { try { res.json(await previewSachets(who(req).unit, req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.get('/curd-sachets', async (req, res) => { try { res.json(await listSachetRuns(who(req).unit)); } catch (err) { fail(res, req, err); } });
router.get('/curd-sachets/:id', async (req, res) => { try { res.json(await getSachetRun(who(req).unit, Number(req.params.id))); } catch (err) { fail(res, req, err); } });
router.post('/curd-sachets', async (req, res) => { try { const w = who(req); res.status(201).json(await saveSachetRun(w.unit, w.id, w.name, null, req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.put('/curd-sachets/:id', async (req, res) => { try { const w = who(req); res.json(await saveSachetRun(w.unit, w.id, w.name, Number(req.params.id), req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.post('/curd-sachets/:id/confirm', async (req, res) => { try { const w = who(req); res.json(await confirmSachetRun(w.unit, w.id, w.name, Number(req.params.id))); } catch (err) { fail(res, req, err); } });
router.delete('/curd-sachets/:id', async (req, res) => { try { const w = who(req); res.json(await deleteSachetRun(w.unit, w.id, w.name, Number(req.params.id))); } catch (err) { fail(res, req, err); } });

export default router;
