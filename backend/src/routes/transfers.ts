import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { listDestinations } from '../lib/tripStore';
import { listProducts } from '../lib/productionData';
import { validateReceipt, validateTransfer } from '../lib/transfers';
import {
  TransferError, clearReceipt, createTransfer, deleteTransfer, listTransfers, loadStockNow, recordReceipt, updateTransfer,
} from '../lib/transferStore';

const router = Router();
router.use(authMiddleware);
router.use(requireRole('admin'));

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function fail(res: import('express').Response, req: import('express').Request, err: unknown) {
  if (err instanceof TransferError) { res.status(err.status).json({ error: err.message }); return; }
  console.error('[api]', req.method, req.originalUrl, (err as Error).message);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

const todayIst = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

// GET /transfers/options — products and destination dairies to choose from
router.get('/options', async (req, res) => {
  try {
    const [products, destinations] = await Promise.all([listProducts(req.profile.dairy_unit_id), listDestinations(req.profile.dairy_unit_id)]);
    res.json({ products, destinations });
  } catch (err) { fail(res, req, err); }
});

// GET /transfers/stock-now — stock held and stock in transit, per product
router.get('/stock-now', async (req, res) => {
  try { res.json({ as_of: todayIst(), rows: await loadStockNow(req.profile.dairy_unit_id, todayIst()) }); } catch (err) { fail(res, req, err); }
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
