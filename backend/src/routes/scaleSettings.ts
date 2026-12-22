import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { MfgError } from '../lib/mfgStore';
import { getScaleSettings, saveScaleSettings } from '../lib/scaleSettings';
import { fail as sendFail } from '../lib/http';

// The weighing indicator's serial settings for the login's dairy unit. Everyone signed in reads them (to connect automatically); only admin changes them.
const router = Router();
router.use(authMiddleware);
const fail = (res: import('express').Response, req: import('express').Request, err: unknown) => sendFail(res, req, err, MfgError);
const unit = (req: import('express').Request) => req.profile.dairy_unit_id as string;

router.get('/', async (req, res) => { try { res.json(await getScaleSettings(unit(req))); } catch (err) { fail(res, req, err); } });
router.put('/', requireRole('admin'), async (req, res) => {
  try { res.json(await saveScaleSettings(unit(req), String(req.profile.full_name ?? req.user.email ?? 'Admin'), (req.body ?? {}) as Record<string, unknown>)); } catch (err) { fail(res, req, err); }
});
export default router;
