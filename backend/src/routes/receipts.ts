import { loadDmrSheet } from '../lib/dmrSheetData';
import { buildDmrSheetWorkbook } from '../lib/dmrSheet';
import { Router } from 'express';
import { supabase } from '../supabase';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { MAX_DOWNLOAD_DAYS, buildReceiptsWorkbook, loadReceiptDays, validateRange } from '../lib/bmcReceiptsData';
import { ackSheetTable, buildAckWorkbook, loadAckDays } from '../lib/milkAckData';
import { buildDmrWorkbook } from '../lib/bmcDmr';
import { loadDmr } from '../lib/bmcDmrData';
import { buildProfitLoss, buildProfitLossWorkbook } from '../lib/bmcProfitLoss';
import { listNorms } from '../lib/normStore';
import { validateNorm } from '../lib/norms';
import { ackFilterOptions, ackFilters, filterAckDays } from '../lib/milkAck';
import { buildQqRows, buildQqWorkbook, qqTitle } from '../lib/qqReport';
import { PROCUREMENT_REPORT, buildProcurement, buildProcurementWorkbook, unionName, type ShiftFigures } from '../lib/procurementReport';
import { getZoneSettings } from '../lib/settingsStore';
import { fetchAllPages } from '../lib/paging';
import { periodSheetName } from '../lib/sheetName';
import { fail } from '../lib/http';
import { todayIst } from '../lib/common';
import { buildUtilDays, buildUtilWorkbook, buildUtilAverages, buildUtilAverageWorkbook } from '../lib/bmcUtilization';
import { numericParams } from '../middleware/idParams';

const router = Router();
numericParams(router, 'id');
router.use(authMiddleware);
router.use(requireRole('admin'));


// GET /receipts/bmc?from=YYYY-MM-DD&to=YYYY-MM-DD — BMC Receipts report, one block per day
router.get('/bmc', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    res.json({ days: await loadReceiptDays(req.profile.dairy_unit_id, from!, to!) });
  } catch (err) {
    fail(res, req, err);
  }
});

// GET /receipts/bmc/xlsx?from=&to= — the same report as an Excel file
router.get('/bmc/xlsx', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to, MAX_DOWNLOAD_DAYS);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const dairyUnitId = req.profile.dairy_unit_id;
    const [days, unit] = await Promise.all([
      loadReceiptDays(dairyUnitId, from!, to!),
      supabase.from('dairy_units').select('name').eq('id', dairyUnitId).maybeSingle(),
    ]);
    const title = `${String(unit.data?.name ?? '').toUpperCase()} UNION - BMC RECEIPTS ${from} TO ${to}`;
    const file = await buildReceiptsWorkbook(days, title);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="BMC_Receipts_${from}_to_${to}.xlsx"`);
    res.send(file);
  } catch (err) {
    fail(res, req, err);
  }
});

// GET /receipts/utilisation?from=&to= — BMC Utilisation: morning + evening milk against each BMC's capacity, one block per day
// GET /receipts/utilisation/xlsx?from=&to= — the same report as an Excel file
router.get(['/utilisation', '/utilisation/xlsx'], async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const excel = req.path === '/utilisation/xlsx';
  const bad = validateRange(from, to, excel ? MAX_DOWNLOAD_DAYS : undefined);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const dairyUnitId = req.profile.dairy_unit_id;
    // days that have not happened yet would only read as 0 %
    const today = todayIst();
    const last = to! > today ? today : to!;
    const days = from! > last ? [] : buildUtilDays(await loadReceiptDays(dairyUnitId, from!, last));
    if (!excel) { res.json({ days }); return; }
    const unit = await supabase.from('dairy_units').select('name').eq('id', dairyUnitId).maybeSingle();
    const file = await buildUtilWorkbook(days, `${String(unit.data?.name ?? '').toUpperCase()} UNION - BMC CAPACITY UTILISATION ${from} TO ${to}`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="BMC_Utilisation_${from}_to_${to}.xlsx"`);
    res.send(file);
  } catch (err) {
    fail(res, req, err);
  }
});

// GET /receipts/utilisation/average?fy=2026 — per BMC monthly and yearly average of one April–March year
// GET /receipts/utilisation/average/xlsx?fy=2026 — the same as an Excel file
router.get(['/utilisation/average', '/utilisation/average/xlsx'], async (req, res) => {
  const fy = String(req.query.fy ?? '');
  if (!/^20\d\d$/.test(fy)) { res.status(400).json({ error: 'Choose a year' }); return; }
  try {
    const dairyUnitId = req.profile.dairy_unit_id;
    const from = `${fy}-04-01`;
    const end = `${Number(fy) + 1}-03-31`;
    // today is still being collected, so it is not averaged
    const yesterday = new Date(Date.parse(todayIst()) - 86_400_000).toISOString().slice(0, 10);
    const last = end > yesterday ? yesterday : end;
    const data = buildUtilAverages(from > last ? [] : buildUtilDays(await loadReceiptDays(dairyUnitId, from, last)));
    if (req.path === '/utilisation/average') { res.json(data); return; }
    const unit = await supabase.from('dairy_units').select('name').eq('id', dairyUnitId).maybeSingle();
    const year = `${fy}-${String(Number(fy) + 1).slice(2)}`;
    const file = await buildUtilAverageWorkbook(data, `${String(unit.data?.name ?? '').toUpperCase()} UNION - BMC CAPACITY UTILISATION AVERAGE ${year}`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="BMC_Utilisation_Average_${year}.xlsx"`);
    res.send(file);
  } catch (err) {
    fail(res, req, err);
  }
});

// GET /receipts/procurement?from=&to= — Daily Milk Procurement average: all BMCs and both shifts, one line per date
// GET /receipts/procurement/xlsx?from=&to= — the same report as an Excel file
router.get(['/procurement', '/procurement/xlsx'], async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const excel = req.path === '/procurement/xlsx';
  const bad = validateRange(from, to, excel ? MAX_DOWNLOAD_DAYS : undefined);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const dairyUnitId = req.profile.dairy_unit_id;
    const [shifts, unit, settings] = await Promise.all([
      fetchAllPages<ShiftFigures>((a, b) =>
        supabase
          .from('portal_milk_shifts')
          .select('collection_date, litres, kg_fat, kg_snf')
          .eq('dairy_unit_id', dairyUnitId)
          .not('bmc_id', 'is', null)
          .gte('collection_date', from!)
          .lte('collection_date', to!)
          .order('id')
          .range(a, b) as never,
      ),
      supabase.from('dairy_units').select('name').eq('id', dairyUnitId).maybeSingle(),
      getZoneSettings(String(dairyUnitId)),
    ]);
    if (shifts.error) throw new Error(shifts.error.message);
    const report = buildProcurement(shifts.data ?? [], settings.milk_density_kg_per_litre);
    const unitName = String(unit.data?.name ?? '');
    if (!excel) {
      res.json({ heading: [unionName(unitName), PROCUREMENT_REPORT], ...report });
      return;
    }
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Daily_Milk_Procurement_${from}_to_${to}.xlsx"`);
    res.send(await buildProcurementWorkbook(report, unitName));
  } catch (err) {
    fail(res, req, err);
  }
});

// GET /receipts/ack?from=&to= — Milk Disposal & Acknowledgement statement, one block per day
router.get('/ack', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const all = await loadAckDays(req.profile.dairy_unit_id, from!, to!, 'dispatch', { direct: true });
    res.json({ days: filterAckDays(all, ackFilters(req.query)), options: ackFilterOptions(all) });
  } catch (err) {
    fail(res, req, err);
  }
});

// GET /receipts/ack/xlsx?from=&to= — the same statement as an Excel file (one sheet)
router.get('/ack/xlsx', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to, MAX_DOWNLOAD_DAYS);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const dairyUnitId = req.profile.dairy_unit_id;
    const [days, unit] = await Promise.all([
      loadAckDays(dairyUnitId, from!, to!, 'dispatch', { direct: true }),
      supabase.from('dairy_units').select('name').eq('id', dairyUnitId).maybeSingle(),
    ]);
    const title = `${String(unit.data?.name ?? '').toUpperCase()} UNION - MILK DISPOSAL AND ACKNOWLEDGEMENT STATEMENT ${from} TO ${to}`;
    const filtered = filterAckDays(days, ackFilters(req.query));
    if (req.query.format === 'json') {
      res.json({ title, ...ackSheetTable(filtered, true) });
      return;
    }
    const sheet = periodSheetName(from!, to!);
    const file = await buildAckWorkbook(filtered, title, sheet);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Milk_Ack_${from}_to_${to}.xlsx"`);
    res.send(file);
  } catch (err) {
    fail(res, req, err);
  }
});

// GET /receipts/qq?date=YYYY-MM-DD — Q & Q report: invoice vs acknowledgement of each BMC for one dispatch date
// GET /receipts/qq/xlsx?date=&name=&dest=&tanker= — the same report as an Excel file
router.get(['/qq', '/qq/xlsx'], async (req, res) => {
  const { date } = req.query as Record<string, string | undefined>;
  const bad = validateRange(date, date);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const dairyUnitId = req.profile.dairy_unit_id;
    const [days, unit] = await Promise.all([
      loadAckDays(dairyUnitId, date!, date!, 'dispatch', { direct: true }),
      supabase.from('dairy_units').select('name').eq('id', dairyUnitId).maybeSingle(),
    ]);
    const unitName = String(unit.data?.name ?? '');
    if (req.path !== '/qq/xlsx') {
      res.json({ title: qqTitle(unitName), rows: buildQqRows(days) });
      return;
    }
    const file = await buildQqWorkbook(buildQqRows(filterAckDays(days, ackFilters(req.query))), unitName, date!);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Q_and_Q_Report_${date}.xlsx"`);
    res.send(file);
  } catch (err) {
    fail(res, req, err);
  }
});

// GET /receipts/dmr?from=&to= — BMC DMR loss statement: DMR from BMC receipts (every AM and PM of the dates),
// fat/SNF, difference and norms from the tankers dispatched From..To+1 (direct-dispatch included). See lib/bmcDmr.ts.
router.get('/dmr', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    res.json(await loadDmr(req.profile.dairy_unit_id, from!, to!));
  } catch (err) {
    fail(res, req, err);
  }
});

// GET /receipts/dmr/xlsx?from=&to= — the same statement as an Excel file
router.get('/dmr/xlsx', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to, MAX_DOWNLOAD_DAYS);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const dairyUnitId = req.profile.dairy_unit_id;
    const [report, unit] = await Promise.all([
      loadDmr(dairyUnitId, from!, to!),
      supabase.from('dairy_units').select('name').eq('id', dairyUnitId).maybeSingle(),
    ]);
    const file = await buildDmrWorkbook(report, String(unit.data?.name ?? ''), from!, to!);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="BMC_DMR_Loss_${from}_to_${to}.xlsx"`);
    res.send(file);
  } catch (err) {
    fail(res, req, err);
  }
});

// GET /receipts/dmr-sheet?from=&to= — monthly DMR statement (DMR vs invoice / spot acknowledgement per BMC)
router.get('/dmr-sheet', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    res.json(await loadDmrSheet(req.profile.dairy_unit_id, from!, to!));
  } catch (err) {
    fail(res, req, err);
  }
});

// GET /receipts/dmr-sheet/xlsx?from=&to= — the same statement as an Excel file
router.get('/dmr-sheet/xlsx', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to, MAX_DOWNLOAD_DAYS);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const file = await buildDmrSheetWorkbook(await loadDmrSheet(req.profile.dairy_unit_id, from!, to!), from!, to!);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="DMR_${from}_to_${to}.xlsx"`);
    res.send(file);
  } catch (err) {
    fail(res, req, err);
  }
});

// GET /receipts/profit-loss[/xlsx]?from=&to= — invoice vs acknowledgement per BMC, tankers by dispatch date
router.get(['/profit-loss', '/profit-loss/xlsx'], async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const download = req.path.endsWith('/xlsx');
  const bad = validateRange(from, to, download ? MAX_DOWNLOAD_DAYS : undefined);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const dairyUnitId = req.profile.dairy_unit_id;
    const report = buildProfitLoss(await loadAckDays(dairyUnitId, from!, to!, 'dispatch', { direct: true }));
    if (!download) { res.json(report); return; }
    const unit = await supabase.from('dairy_units').select('name').eq('id', dairyUnitId).maybeSingle();
    const file = await buildProfitLossWorkbook(report, String(unit.data?.name ?? ''), from!, to!);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="BMC_Profit_Loss_${from}_to_${to}.xlsx"`);
    res.send(file);
  } catch (err) {
    fail(res, req, err);
  }
});

// Allowed-loss norms (kg per tanker and % of litres sent), each valid from an effective date
router.get('/norms', async (req, res) => {
  try {
    res.json({ norms: await listNorms(req.profile.dairy_unit_id) });
  } catch (err) {
    fail(res, req, err);
  }
});

router.post('/norms', async (req, res) => {
  const bad = validateNorm(req.body ?? {});
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const { effective_from, kg_per_tanker, pct } = req.body;
    const { error } = await supabase.from('ack_norms').upsert(
      { dairy_unit_id: req.profile.dairy_unit_id, effective_from, kg_per_tanker: Number(kg_per_tanker), pct: Number(pct) },
      { onConflict: 'dairy_unit_id,effective_from' },
    );
    if (error) throw new Error(error.message);
    res.json({ norms: await listNorms(req.profile.dairy_unit_id) });
  } catch (err) {
    fail(res, req, err);
  }
});

router.delete('/norms/:id', async (req, res) => {
  try {
    const all = await listNorms(req.profile.dairy_unit_id);
    if (all.length <= 1) { res.status(400).json({ error: 'At least one norm must stay.' }); return; }
    const { error } = await supabase.from('ack_norms').delete().eq('id', Number(req.params.id)).eq('dairy_unit_id', req.profile.dairy_unit_id);
    if (error) throw new Error(error.message);
    res.json({ norms: await listNorms(req.profile.dairy_unit_id) });
  } catch (err) {
    fail(res, req, err);
  }
});

export default router;
