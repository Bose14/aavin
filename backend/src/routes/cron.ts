import { Router } from 'express';
import { firstMilkDay, portalConfigured, portalUnits, runMilkSync } from '../lib/portalSync';
import { addDays, todayIst } from '../lib/common';
import { fail } from '../lib/http';
import { catchUpRange, validateSyncRange } from '../lib/portalSyncCore';
import { cronSecretMatches } from '../lib/cronAuth';
import { deleteFilesOfDepartedTankers } from '../lib/inboxCleanup';

/**
 * Called by a scheduler (GitHub Actions), not by a signed-in person: it proves itself with the CRON_SECRET header.
 * Without CRON_SECRET set on the server every call is refused.
 */
const router = Router();

router.use((req, res, next) => {
  if (!cronSecretMatches(req.header('x-cron-secret'))) { res.status(401).json({ error: 'Unauthorized' }); return; }
  next();
});

// POST /cron/portal-sync — yesterday and today (IST), or the { from, to } given, for each configured dairy unit. A day that was already synced is
// only updated where the portal changed it, so running this often is safe.
// With { catchUp: true } each unit's past days are read again instead, to pick up milk uploaded to the portal late.
router.post('/portal-sync', async (req, res) => {
  if (!portalConfigured()) { res.status(503).json({ error: 'The portal login is not configured on the server yet.' }); return; }
  try {
    const today = todayIst();
    // Optional { from, to } for a catch-up of past dates (31 days at most per call); the default is yesterday and today
    const body = (req.body ?? {}) as { from?: string; to?: string; catchUp?: boolean };
    const from = body.from ?? addDays(today, -1);
    const to = body.to ?? today;
    const bad = validateSyncRange(from, to, today);
    if (bad) { res.status(400).json({ error: bad }); return; }
    const results: Record<string, unknown> = {};
    for (const unit of (await portalUnits()).keys()) {
      try {
        const range = body.catchUp ? catchUpRange(today, await firstMilkDay(unit)) : { from, to };
        if (!range) { results[unit] = { skipped: 'no past days to read again' }; continue; }
        const r = await runMilkSync(unit, null, range.from, range.to);
        results[unit] = { ...range, fetched: r.fetched, inserted: r.inserted, updated: r.updated, unchanged: r.unchanged, removed: r.removed };
      } catch (err) {
        results[unit] = { error: (err as Error).message };
      }
    }
    res.json({ from, to, results });
  } catch (err) {
    fail(res, req, err);
  }
});

// POST /cron/cleanup-analyzer-files — deletes the raw analyzer files of tankers that have left (the values stay in the QC entry and the sample rows).
router.post('/cleanup-analyzer-files', async (req, res) => {
  try { res.json(await deleteFilesOfDepartedTankers()); } catch (err) { fail(res, req, err); }
});

export default router;
