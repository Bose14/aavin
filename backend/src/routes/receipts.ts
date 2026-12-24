import { loadDmrSheet } from '../lib/dmrSheetData';
import { buildDmrSheetWorkbook } from '../lib/dmrSheet';
import { Router } from 'express';
import { supabase } from '../supabase';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { MAX_DOWNLOAD_DAYS, buildReceiptsWorkbook, loadReceiptDays, validateRange } from '../lib/bmcReceiptsData';
import { ackSheetTable, buildAckWorkbook, loadAckDays } from '../lib/milkAckData';
import { buildDmr, buildDmrWorkbook } from '../lib/bmcDmr';
import { listNorms } from '../lib/normStore';
import { validateNorm } from '../lib/norms';
import { ackFilterOptions, ackFilters, filterAckDays } from '../lib/milkAck';
import { buildQqRows, buildQqWorkbook, qqTitle, recentDates } from '../lib/qqReport';
import { periodSheetName } from '../lib/sheetName';
import { fail } from '../lib/http';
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

// GET /receipts/ack?from=&to= — Milk Disposal & Acknowledgement statement, one block per day
router.get('/ack', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const all = await loadAckDays(req.profile.dairy_unit_id, from!, to!, 'dispatch');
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
      loadAckDays(dairyUnitId, from!, to!, 'dispatch'),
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
      loadAckDays(dairyUnitId, date!, date!, 'dispatch'),
      supabase.from('dairy_units').select('name').eq('id', dairyUnitId).maybeSingle(),
    ]);
    const unitName = String(unit.data?.name ?? '');
    if (req.path !== '/qq/xlsx') {
      const rows = buildQqRows(days);
      let dates: string[] = [];
      if (rows.length === 0) {
        const { data, error } = await supabase.from('tanker_trips').select('trip_date')
          .eq('dairy_unit_id', dairyUnitId).eq('qc_status', 'accepted').not('received_litres', 'is', null).neq('status', 'cancelled')
          .order('trip_date', { ascending: false }).limit(200);
        if (error) throw new Error(error.message);
        dates = recentDates(data ?? []);
      }
      res.json({ title: qqTitle(unitName), rows, dates });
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

// GET /receipts/dmr?from=&to= — BMC DMR loss statement (the Milk Ack statement rolled up per BMC)
router.get('/dmr', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    res.json(buildDmr(await loadAckDays(req.profile.dairy_unit_id, from!, to!)));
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
    const [days, unit] = await Promise.all([
      loadAckDays(dairyUnitId, from!, to!),
      supabase.from('dairy_units').select('name').eq('id', dairyUnitId).maybeSingle(),
    ]);
    const file = await buildDmrWorkbook(buildDmr(days), String(unit.data?.name ?? ''), from!, to!);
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
