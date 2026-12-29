import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { numericParams } from '../middleware/idParams';
import { fail } from '../lib/http';
import { getWeighmentSlip } from '../lib/weighmentSlipStore';
import { buildWeighmentSlipPdf } from '../lib/weighmentSlipPdf';

/** Weighment slips for the plant teams and production; BMC logins have none. */
const router = Router();
numericParams(router, 'id');
router.use(authMiddleware);
router.use(requireRole('admin', 'gate', 'qc', 'unloading', 'production'));

router.get('/:kind/:id', async (req, res) => {
  try { res.json(await getWeighmentSlip(req.profile.dairy_unit_id, String(req.params.kind), Number(req.params.id))); } catch (err) { fail(res, req, err); }
});

router.get('/:kind/:id/pdf', async (req, res) => {
  try {
    const slip = await getWeighmentSlip(req.profile.dairy_unit_id, String(req.params.kind), Number(req.params.id));
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="weighment-slip-${slip.slip_no}.pdf"` });
    res.send(await buildWeighmentSlipPdf(slip));
  } catch (err) { fail(res, req, err); }
});

export default router;
