import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { loadPortalMilkRows } from '../lib/portalMilkRows';
import { bmcFilter } from '../middleware/scope';
import { dateRange } from '../lib/common';

const router = Router();
router.use(authMiddleware);

// GET /milk?from=YYYY-MM-DD&to=YYYY-MM-DD&bmc_id=...&shift=AM|PM
// Read-only: milk collection comes from the portal sync (see /portal-sync). There is no manual entry.
router.get('/', async (req, res) => {
  const { bmc_id, shift } = req.query as Record<string, string>;
  // Bad dates throw DateRangeError (400 through the central error handler); no dates = the default window
  const { from, to } = dateRange(req.query.from, req.query.to);
  const dairyUnitId = req.profile.dairy_unit_id;
  const bmcId = bmcFilter(req, bmc_id);
  if (req.profile.role === 'bmc' && !bmcId) { res.json([]); return; }
  const { data, error } = await loadPortalMilkRows({
    dairyUnitId, from, to, bmcId,
    shift: shift === 'AM' || shift === 'PM' ? shift : null,
    newestFirst: true,
  });
  if (error) { console.error('[api]', req.method, req.originalUrl, error); res.status(500).json({ error: 'Something went wrong. Please try again.' }); return; }
  res.json(data.map((r) => ({ ...r, net_quantity: r.quantity_litres, rejection_pct: 0, is_locked: true, entered_by: 'Portal' })));
});

export default router;
