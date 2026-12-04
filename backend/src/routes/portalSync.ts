import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { listRuns, loadAbstract, loadAnalytics, loadDetail, portalAllowedFor, portalConfigured, runMilkSync } from '../lib/portalSync';
import { validateSyncRange } from '../lib/portalSyncCore';

const router = Router();
router.use(authMiddleware);

const todayIst = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

// GET /portal-sync/status
router.get('/status', requireRole('admin'), (req, res) => {
  res.json({ configured: portalConfigured(), allowed: portalAllowedFor(req.profile.dairy_unit_id) });
});

// POST /portal-sync/milk  { from, to }
router.post('/milk', requireRole('admin'), async (req, res) => {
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

// GET /portal-sync/abstract?date=YYYY-MM-DD&bmc_id=  (admin: any BMC; a BMC login sees only its own)
router.get('/abstract', requireRole('admin', 'bmc'), async (req, res) => {
  const { date, bmc_id: bmcId } = req.query as Record<string, string | undefined>;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { res.status(400).json({ error: 'Choose a date.' }); return; }
  const own = req.profile.role === 'bmc';
  if (own && !req.profile.bmc_id) { res.json({ union: '', rows: [] }); return; }
  try { res.json(await loadAbstract(req.profile.dairy_unit_id, date, own ? req.profile.bmc_id : (bmcId || null))); } catch (err) {
    console.error('[api]', req.method, req.originalUrl, (err as Error).message);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

// GET /portal-sync/analytics?from=&to=&bmc_id=  (admin: all BMCs or one; a BMC login sees only its own)
router.get('/analytics', requireRole('admin', 'bmc'), async (req, res) => {
  const { from, to, bmc_id: bmcId } = req.query as Record<string, string | undefined>;
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!from || !to || !iso.test(from) || !iso.test(to) || from > to) { res.status(400).json({ error: 'Valid from and to dates are required.' }); return; }
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 62) { res.status(400).json({ error: 'Pick a range of 62 days or less.' }); return; }
  const own = req.profile.role === 'bmc';
  if (own && !req.profile.bmc_id) { res.json({ days: [], totals: null }); return; }
  try { res.json(await loadAnalytics(req.profile.dairy_unit_id, from, to, own ? req.profile.bmc_id : (bmcId || null))); } catch (err) {
    console.error('[api]', req.method, req.originalUrl, (err as Error).message);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

// GET /portal-sync/detail?date=&bmc_id=&shift=M|E  (admin: any BMC; a BMC login sees only its own)
router.get('/detail', requireRole('admin', 'bmc'), async (req, res) => {
  const { date, bmc_id: bmcId, shift } = req.query as Record<string, string | undefined>;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { res.status(400).json({ error: 'Choose a date.' }); return; }
  const own = req.profile.role === 'bmc';
  if (own && !req.profile.bmc_id) { res.json({ union: '', rows: [] }); return; }
  try { res.json(await loadDetail(req.profile.dairy_unit_id, date, own ? req.profile.bmc_id : (bmcId || null), shift || null)); } catch (err) {
    console.error('[api]', req.method, req.originalUrl, (err as Error).message);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

// GET /portal-sync/runs
router.get('/runs', requireRole('admin'), async (req, res) => {
  try { res.json(await listRuns(req.profile.dairy_unit_id)); } catch (err) {
    console.error('[api]', req.method, req.originalUrl, (err as Error).message);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

export default router;
