import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { listDestinations } from '../lib/tripStore';
import { ensureMilkProducts, listProducts } from '../lib/productionData';
import { validateReceipt, validateTransfer } from '../lib/transfers';
import {
  TransferError, clearReceipt, createTransfer, deleteTransfer, listTransfers, loadStockNow, recordReceipt, updateTransfer,
} from '../lib/transferStore';
import { DATE_RE, todayIst } from '../lib/common';
import { CorrectionError } from '../lib/tripStore';
import { writeAuditLog } from '../lib/settingsStore';
import { clearDirectReceipt, createDirect, deleteDirect, listDirect, readDirectForm, saveDirectReceipt, updateDirect } from '../lib/directStore';
import type { DispatchEditBody } from '../lib/dispatchEditStore';
import { fail as sendFail } from '../lib/http';
import { numericParams } from '../middleware/idParams';

const fail = (res: import('express').Response, req: import('express').Request, err: unknown) => sendFail(res, req, err, TransferError);
const router = Router();
numericParams(router, 'id');
router.use(authMiddleware);
router.use(requireRole('admin'));




// GET /transfers/options — products and destination dairies to choose from
router.get('/options', async (req, res) => {
  try {
    await ensureMilkProducts(req.profile.dairy_unit_id);
    const [products, destinations] = await Promise.all([listProducts(req.profile.dairy_unit_id), listDestinations(req.profile.dairy_unit_id)]);
    res.json({ products, destinations });
  } catch (err) { fail(res, req, err); }
});

// GET /transfers/stock-now — stock held and stock in transit, per product
router.get('/stock-now', async (req, res) => {
  try { res.json({ as_of: todayIst(), rows: await loadStockNow(req.profile.dairy_unit_id, todayIst()) }); } catch (err) { fail(res, req, err); }
});

// BMC milk sent straight to another union (/transfers/bmc-direct)
const directFail = (res: import('express').Response, req: import('express').Request, err: unknown) => {
  if (err instanceof CorrectionError) { res.status(400).json({ error: err.message }); return; }
  fail(res, req, err);
};
const audit = (req: import('express').Request, id: number | string, action: string, changes: Record<string, unknown>) => writeAuditLog({
  dairy_unit_id: req.profile.dairy_unit_id, entity_type: 'bmc_direct_dispatch', entity_id: String(id), action, changes,
  actor_id: req.user.id, actor_name: req.profile.full_name || 'Admin',
});
const found = (res: import('express').Response, row: unknown) => {
  if (!row) res.status(404).json({ error: 'Dispatch not found' }); else res.json(row);
};

router.get('/bmc-direct', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  if ((from && !DATE_RE.test(from)) || (to && !DATE_RE.test(to))) { res.status(400).json({ error: 'Dates must be YYYY-MM-DD.' }); return; }
  try { res.json(await listDirect(req.profile.dairy_unit_id, from, to)); } catch (err) { directFail(res, req, err); }
});

router.get('/bmc-direct/:id', async (req, res) => {
  try { found(res, await readDirectForm(req.profile.dairy_unit_id, Number(req.params.id))); } catch (err) { directFail(res, req, err); }
});

router.post('/bmc-direct', async (req, res) => {
  try {
    const row = await createDirect(req.profile.dairy_unit_id, (req.body ?? {}) as DispatchEditBody, req.profile.id);
    await audit(req, row!.id, 'create', { dc_numbers: row!.dc_numbers, sent_qty: row!.sent_qty });
    res.status(201).json(row);
  } catch (err) { directFail(res, req, err); }
});

router.put('/bmc-direct/:id', async (req, res) => {
  try {
    const row = await updateDirect(req.profile.dairy_unit_id, Number(req.params.id), (req.body ?? {}) as DispatchEditBody, req.profile.id);
    if (row) await audit(req, row.id, 'update', { dc_numbers: row.dc_numbers, sent_qty: row.sent_qty });
    found(res, row);
  } catch (err) { directFail(res, req, err); }
});

router.delete('/bmc-direct/:id', async (req, res) => {
  try {
    const ok = await deleteDirect(req.profile.dairy_unit_id, Number(req.params.id));
    if (ok) await audit(req, String(req.params.id), 'delete', {});
    found(res, ok ? { ok: true } : null);
  } catch (err) { directFail(res, req, err); }
});

router.post('/bmc-direct/:id/receipt', async (req, res) => {
  try {
    const row = await saveDirectReceipt(req.profile.dairy_unit_id, Number(req.params.id), (req.body ?? {}) as Record<string, unknown>);
    if (row) await audit(req, row.id, 'acknowledge', { status: row.status, received_qty: row.received_qty });
    found(res, row);
  } catch (err) { directFail(res, req, err); }
});

router.delete('/bmc-direct/:id/receipt', async (req, res) => {
  try {
    const row = await clearDirectReceipt(req.profile.dairy_unit_id, Number(req.params.id));
    if (row) await audit(req, row.id, 'delete_acknowledgement', {});
    found(res, row);
  } catch (err) { directFail(res, req, err); }
});

// GET /transfers?from=&to=&status=&productId=
router.get('/', async (req, res) => {
  const { from, to, status, productId } = req.query as Record<string, string | undefined>;
  if ((from && !DATE_RE.test(from)) || (to && !DATE_RE.test(to))) { res.status(400).json({ error: 'Dates must be YYYY-MM-DD.' }); return; }
  if (status && !['in_transit', 'received', 'rejected'].includes(status)) { res.status(400).json({ error: 'Unknown status.' }); return; }
  try {
    res.json(await listTransfers(req.profile.dairy_unit_id, { from, to, status, productId: productId ? Number(productId) : undefined }));
  } catch (err) { fail(res, req, err); }
});

router.post('/', async (req, res) => {
  const v = validateTransfer(req.body ?? {});
  if (v.error || !v.value) { res.status(400).json({ error: v.error }); return; }
  try { res.status(201).json(await createTransfer(req.profile.dairy_unit_id, v.value)); } catch (err) { fail(res, req, err); }
});

router.put('/:id', async (req, res) => {
  const v = validateTransfer(req.body ?? {});
  if (v.error || !v.value) { res.status(400).json({ error: v.error }); return; }
  try {
    const row = await updateTransfer(req.profile.dairy_unit_id, Number(req.params.id), v.value);
    if (!row) { res.status(404).json({ error: 'Transfer not found' }); return; }
    res.json(row);
  } catch (err) { fail(res, req, err); }
});

// POST /transfers/:id/receipt — what the other dairy reported back
router.post('/:id/receipt', async (req, res) => {
  const v = validateReceipt(req.body ?? {});
  if (v.error || !v.value) { res.status(400).json({ error: v.error }); return; }
  try {
    const row = await recordReceipt(req.profile.dairy_unit_id, Number(req.params.id), v.value);
    if (!row) { res.status(404).json({ error: 'Transfer not found' }); return; }
    res.json(row);
  } catch (err) { fail(res, req, err); }
});

router.delete('/:id/receipt', async (req, res) => {
  try {
    const row = await clearReceipt(req.profile.dairy_unit_id, Number(req.params.id));
    if (!row) { res.status(404).json({ error: 'Transfer not found' }); return; }
    res.json(row);
  } catch (err) { fail(res, req, err); }
});

router.delete('/:id', async (req, res) => {
  try {
    if (!(await deleteTransfer(req.profile.dairy_unit_id, Number(req.params.id)))) { res.status(404).json({ error: 'Transfer not found' }); return; }
    res.json({ ok: true });
  } catch (err) { fail(res, req, err); }
});

export default router;
