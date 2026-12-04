import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { validateRange } from '../lib/bmcReceiptsData';
import { listCollections, listRuns, portalAllowedFor, portalConfigured, runMilkSync } from '../lib/portalSync';
import { validateSyncRange } from '../lib/portalSyncCore';

const router = Router();
router.use(authMiddleware);
router.use(requireRole('admin'));

const todayIst = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

// GET /portal-sync/status
router.get('/status', (req, res) => {
  res.json({ configured: portalConfigured(), allowed: portalAllowedFor(req.profile.dairy_unit_id) });
});

// POST /portal-sync/milk  { from, to }
router.post('/milk', async (req, res) => {
  if (!portalAllowedFor(req.profile.dairy_unit_id)) { res.status(403).json({ error: 'Portal sync is not set up for this dairy unit.' }); return; }
  if (!portalConfigured()) { res.status(503).json({ error: 'The portal login is not configured on the server yet.' }); return; }
  const bad = validateSyncRange(req.body?.from, req.body?.to, todayIst());
  if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    res.json(await runMilkSync(req.profile.dairy_unit_id, req.profile.id, req.body.from, req.body.to));
  } catch (err) {
    console.error('[portal-sync]', (err as Error).message);
    res.status(502).json({ error: (err as Error).message });
  }
});

// GET /portal-sync/milk?from=&to=
router.get('/milk', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try { res.json(await listCollections(req.profile.dairy_unit_id, from!, to!)); } catch (err) {
    console.error('[api]', req.method, req.originalUrl, (err as Error).message);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

// GET /portal-sync/runs
router.get('/runs', async (req, res) => {
  try { res.json(await listRuns(req.profile.dairy_unit_id)); } catch (err) {
    console.error('[api]', req.method, req.originalUrl, (err as Error).message);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

export default router;
