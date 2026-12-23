import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { numericParams } from '../middleware/idParams';
import { MfgError } from '../lib/mfgStore';
import { analyzerQualityForTrip } from '../lib/analyzerQuality';
import { fail as sendFail } from '../lib/http';

/** What the QC analyzer measured for a trip's cells (samples named "<DC>-<cell>"), for the QC form to fill in. */
export const analyzerQualityRouter = Router();
numericParams(analyzerQualityRouter, 'id');
analyzerQualityRouter.use(authMiddleware);
analyzerQualityRouter.get('/trip/:id', requireRole('admin', 'qc'), async (req, res) => {
  try { res.json(await analyzerQualityForTrip(req.profile.dairy_unit_id as string, Number(req.params.id))); } catch (err) { sendFail(res, req, err, MfgError); }
});
