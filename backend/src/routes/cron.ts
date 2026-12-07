import { Router } from 'express';
import { portalConfigured, portalUnitIds, runMilkSync } from '../lib/portalSync';
import { addDays, todayIst } from '../lib/common';
import { fail } from '../lib/http';
import { cronSecretMatches } from '../lib/cronAuth';

/**
 * Called by a scheduler (GitHub Actions), not by a signed-in person: it proves itself with the CRON_SECRET header.
 * Without CRON_SECRET set on the server every call is refused.
 */
const router = Router();

router.use((req, res, next) => {
  if (!cronSecretMatches(req.header('x-cron-secret'))) { res.status(401).json({ error: 'Unauthorized' }); return; }
  next();
});

// POST /cron/portal-sync — yesterday and today (IST) for each configured dairy unit. A day that was already synced is
// only updated where the portal changed it, so running this often is safe.
router.post('/portal-sync', async (req, res) => {
  if (!portalConfigured()) { res.status(503).json({ error: 'The portal login is not configured on the server yet.' }); return; }
  try {
    const today = todayIst();
    const from = addDays(today, -1);
    const results: Record<string, unknown> = {};
    for (const unit of portalUnitIds()) {
      try {
        const r = await runMilkSync(unit, null, from, today);
        results[unit] = { fetched: r.fetched, inserted: r.inserted, updated: r.updated, unchanged: r.unchanged, removed: r.removed };
      } catch (err) {
        results[unit] = { error: (err as Error).message };
      }
    }
    res.json({ from, to: today, results });
  } catch (err) {
    fail(res, req, err);
  }
});

export default router;
