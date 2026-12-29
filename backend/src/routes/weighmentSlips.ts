import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { numericParams } from '../middleware/idParams';
import { fail } from '../lib/http';
import { getWeighmentSlip } from '../lib/weighmentSlipStore';

/** Weighment slips for the plant teams and production; BMC logins have none. */
const router = Router();
numericParams(router, 'id');
router.use(authMiddleware);
router.use(requireRole('admin', 'gate', 'qc', 'unloading', 'production'));

router.get('/:kind/:id', async (req, res) => {
  try { res.json(await getWeighmentSlip(req.profile.dairy_unit_id, String(req.params.kind), Number(req.params.id))); } catch (err) { fail(res, req, err); }
});

export default router;
