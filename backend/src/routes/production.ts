import { Router } from 'express';
import { supabase } from '../supabase';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { MAX_DOWNLOAD_DAYS, validateRange } from '../lib/bmcReceiptsData';
import { validateLine } from '../lib/productionLedger';
import {
  createLine, createParty, editLine, listAudit, listLines, listParties, partyAllowed, updateParty, voidLine,
} from '../lib/productionLines';
import { loadAckDays } from '../lib/milkAckData';
import { buildBmcLoss, buildBmcLossWorkbook, buildReceiptRegister, buildRegisterWorkbook } from '../lib/productionReports';
import {
  buildLedgerWorkbook, buildStatementWorkbook, getProduct, listProducts, loadLedger, loadStatement, loadTypes,
} from '../lib/productionData';

const router = Router();
router.use(authMiddleware);
router.use(requireRole('admin', 'production'));

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const fail = (res: import('express').Response, req: import('express').Request, err: unknown) => {
  console.error('[api]', req.method, req.originalUrl, (err as Error).message);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
};

// GET /production/products
router.get('/products', async (req, res) => {
  try { res.json(await listProducts(req.profile.dairy_unit_id)); } catch (err) { fail(res, req, err); }
});

// GET /production/ledger/:productId?from=&to=
router.get('/ledger/:productId', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const product = await getProduct(req.profile.dairy_unit_id, Number(req.params.productId));
    if (!product) { res.status(404).json({ error: 'Product not found' }); return; }
    res.json(await loadLedger(req.profile.dairy_unit_id, product, from!, to!));
  } catch (err) { fail(res, req, err); }
});

// GET /production/ledger/:productId/xlsx?from=&to=
router.get('/ledger/:productId/xlsx', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to, MAX_DOWNLOAD_DAYS);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const product = await getProduct(req.profile.dairy_unit_id, Number(req.params.productId));
    if (!product) { res.status(404).json({ error: 'Product not found' }); return; }
    const buf = await buildLedgerWorkbook(await loadLedger(req.profile.dairy_unit_id, product, from!, to!));
    res.setHeader('Content-Type', XLSX_TYPE);
    res.setHeader('Content-Disposition', `attachment; filename="Ledger_${product.code}_${from}_to_${to}.xlsx"`);
    res.send(buf);
  } catch (err) { fail(res, req, err); }
});

// GET /production/movement-types, /production/parties
router.get('/movement-types', async (req, res) => {
  try { res.json((await loadTypes()).filter((t) => !t.is_auto)); } catch (err) { fail(res, req, err); }
});
router.get('/parties', async (req, res) => {
  try { res.json(await listParties(req.profile.dairy_unit_id)); } catch (err) { fail(res, req, err); }
});
router.post('/parties', async (req, res) => {
  try {
    const r = await createParty(req.profile.dairy_unit_id, req.profile.id, req.body?.name, req.body?.kind);
    if (r.error) { res.status(400).json({ error: r.error }); return; }
    res.status(201).json(r.party);
  } catch (err) { fail(res, req, err); }
});
router.put('/parties/:id', async (req, res) => {
  try {
    const r = await updateParty(req.profile.dairy_unit_id, Number(req.params.id), req.body ?? {});
    if (r.error) { res.status(400).json({ error: r.error }); return; }
    res.json({ ok: true });
  } catch (err) { fail(res, req, err); }
});

const reasonOf = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 500) : '');

// GET /production/ledger/:productId/lines?from=&to=   (cancelled entries are included, marked)
router.get('/ledger/:productId/lines', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const product = await getProduct(req.profile.dairy_unit_id, Number(req.params.productId));
    if (!product) { res.status(404).json({ error: 'Product not found' }); return; }
    res.json(await listLines(req.profile.dairy_unit_id, product.id, from!, to!));
  } catch (err) { fail(res, req, err); }
});

// POST /production/ledger/:productId/lines  { date, type_code, qty, party_id?, account?, reference?, remark? }
router.post('/ledger/:productId/lines', async (req, res) => {
  const body = req.body ?? {};
  if (typeof body.date !== 'string' || !DATE_RE.test(body.date)) { res.status(400).json({ error: 'A date is required.' }); return; }
  try {
    const product = await getProduct(req.profile.dairy_unit_id, Number(req.params.productId));
    if (!product) { res.status(404).json({ error: 'Product not found' }); return; }
    const v = validateLine(await loadTypes(), body);
    if (v.error || !v.line) { res.status(400).json({ error: v.error }); return; }
    if (!(await partyAllowed(req.profile.dairy_unit_id, v.line.party_id))) { res.status(400).json({ error: 'Choose a valid party.' }); return; }
    const id = await createLine(req.profile.dairy_unit_id, req.profile.id, product.id, body.date, v.line);
    res.status(201).json({ id });
  } catch (err) { fail(res, req, err); }
});

// PUT /production/lines/:id  { date, type_code, qty, ..., reason }  (a reason for the change is required)
router.put('/lines/:id', async (req, res) => {
  const body = req.body ?? {};
  const reason = reasonOf(body.reason);
  if (typeof body.date !== 'string' || !DATE_RE.test(body.date)) { res.status(400).json({ error: 'A date is required.' }); return; }
  if (!reason) { res.status(400).json({ error: 'Give a reason for the change.' }); return; }
  try {
    const v = validateLine(await loadTypes(), body);
    if (v.error || !v.line) { res.status(400).json({ error: v.error }); return; }
    if (!(await partyAllowed(req.profile.dairy_unit_id, v.line.party_id))) { res.status(400).json({ error: 'Choose a valid party.' }); return; }
    const r = await editLine(req.profile.dairy_unit_id, req.profile.id, Number(req.params.id), body.date, v.line, reason);
    if (r.error) { res.status(r.status ?? 400).json({ error: r.error }); return; }
    res.json({ ok: true });
  } catch (err) { fail(res, req, err); }
});

// POST /production/lines/:id/void  { reason }   (an entry is cancelled, never deleted)
router.post('/lines/:id/void', async (req, res) => {
  const reason = reasonOf(req.body?.reason);
  if (!reason) { res.status(400).json({ error: 'Give a reason for cancelling this entry.' }); return; }
  try {
    const r = await voidLine(req.profile.dairy_unit_id, req.profile.id, Number(req.params.id), reason);
    if (r.error) { res.status(r.status ?? 400).json({ error: r.error }); return; }
    res.json({ ok: true });
  } catch (err) { fail(res, req, err); }
});

// GET /production/audit?from=&to=
router.get('/audit', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to, MAX_DOWNLOAD_DAYS);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try { res.json(await listAudit(req.profile.dairy_unit_id, from!, to!)); } catch (err) { fail(res, req, err); }
});

// PUT /production/ledger/:productId/opening  { as_of, qty }
router.put('/ledger/:productId/opening', async (req, res) => {
  const { as_of, qty } = req.body ?? {};
  const q = Number(qty);
  if (typeof as_of !== 'string' || !DATE_RE.test(as_of) || qty === '' || qty == null || !Number.isFinite(q)) {
    res.status(400).json({ error: 'An opening date and quantity are required.' }); return;
  }
  try {
    const product = await getProduct(req.profile.dairy_unit_id, Number(req.params.productId));
    if (!product) { res.status(404).json({ error: 'Product not found' }); return; }
    const { error } = await supabase.from('production_ledger_openings')
      .upsert({ product_id: product.id, as_of, qty: q }, { onConflict: 'product_id' });
    if (error) throw new Error(error.message);
    res.json({ ok: true });
  } catch (err) { fail(res, req, err); }
});

// GET /production/statement?from=&to=
router.get('/statement', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try { res.json({ days: await loadStatement(req.profile.dairy_unit_id, from!, to!) }); } catch (err) { fail(res, req, err); }
});

router.get('/statement/xlsx', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to, MAX_DOWNLOAD_DAYS);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const buf = await buildStatementWorkbook(await loadStatement(req.profile.dairy_unit_id, from!, to!));
    res.setHeader('Content-Type', XLSX_TYPE);
    res.setHeader('Content-Disposition', `attachment; filename="Daily_Statement_${from}_to_${to}.xlsx"`);
    res.send(buf);
  } catch (err) { fail(res, req, err); }
});

// Production-team reports (not available to admin): Milk Receipt Register (DMPDD Form 1) and BMC-wise receipt and loss.
const reportRange = (req: import('express').Request, res: import('express').Response, maxDays?: number) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to, maxDays);
  if (bad) { res.status(400).json({ error: bad }); return null; }
  return { from: from!, to: to! };
};

router.get('/reports/receipt-register', requireRole('production'), async (req, res) => {
  const r = reportRange(req, res);
  if (!r) return;
  try { res.json({ rows: buildReceiptRegister(await loadAckDays(req.profile.dairy_unit_id, r.from, r.to)) }); } catch (err) { fail(res, req, err); }
});
router.get('/reports/receipt-register/xlsx', requireRole('production'), async (req, res) => {
  const r = reportRange(req, res, MAX_DOWNLOAD_DAYS);
  if (!r) return;
  try {
    const buf = await buildRegisterWorkbook(buildReceiptRegister(await loadAckDays(req.profile.dairy_unit_id, r.from, r.to)), r.from, r.to);
    res.setHeader('Content-Type', XLSX_TYPE);
    res.setHeader('Content-Disposition', `attachment; filename="Milk_Receipt_Register_${r.from}_to_${r.to}.xlsx"`);
    res.send(buf);
  } catch (err) { fail(res, req, err); }
});

router.get('/reports/bmc-loss', requireRole('production'), async (req, res) => {
  const r = reportRange(req, res, MAX_DOWNLOAD_DAYS);
  if (!r) return;
  try { res.json(buildBmcLoss(await loadAckDays(req.profile.dairy_unit_id, r.from, r.to))); } catch (err) { fail(res, req, err); }
});
router.get('/reports/bmc-loss/xlsx', requireRole('production'), async (req, res) => {
  const r = reportRange(req, res, MAX_DOWNLOAD_DAYS);
  if (!r) return;
  try {
    const buf = await buildBmcLossWorkbook(buildBmcLoss(await loadAckDays(req.profile.dairy_unit_id, r.from, r.to)), r.from, r.to);
    res.setHeader('Content-Type', XLSX_TYPE);
    res.setHeader('Content-Disposition', `attachment; filename="BMC_wise_Receipt_and_Loss_${r.from}_to_${r.to}.xlsx"`);
    res.send(buf);
  } catch (err) { fail(res, req, err); }
});

export default router;
