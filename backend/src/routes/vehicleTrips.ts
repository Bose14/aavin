import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { MfgError } from '../lib/mfgStore';
import { cancelTrip, completeProduction, enterVehicle, issueGatePass, listRoutes, listTrips, loadableProducts, recordWeight, returnCrates, vehicleOut, type ItemBody } from '../lib/vehicleTripStore';
import { editEntry, editLoading, editOut, editWeights, tripHistory } from '../lib/vehicleTripEdit';
import { buildVehicleReportWorkbook, loadVehicleReport } from '../lib/vehicleReport';
import { assertReportOn } from '../lib/unitConfig';
import { DATE_RE } from '../lib/common';
import { fail as sendFail } from '../lib/http';
import { numericParams } from '../middleware/idParams';

// Vehicle trips live in the Production and Gate dashboards only (not Admin). Gate and production can both do entry, weighments
// and out (production has its own section for it); only production does loading / receiving. The dairy unit always comes from the login.
const router = Router();
numericParams(router, 'id');
router.use(authMiddleware);

const fail = (res: import('express').Response, req: import('express').Request, err: unknown) => sendFail(res, req, err, MfgError);
const who = (req: import('express').Request) => ({ unit: req.profile.dairy_unit_id as string, id: String(req.profile.id), name: String(req.profile.full_name ?? req.user.email ?? 'Staff') });
const gate = requireRole('gate', 'production');
const production = requireRole('production');

router.get('/', gate, async (req, res) => {
  try { res.json(await listTrips(who(req).unit, { from: String(req.query.from ?? ''), to: String(req.query.to ?? ''), open: req.query.open === '1' })); } catch (err) { fail(res, req, err); }
});
router.get('/routes', gate, async (req, res) => {
  try { res.json(await listRoutes(who(req).unit, req.query.direction === 'purchase' ? 'purchase' : 'dispatch')); } catch (err) { fail(res, req, err); }
});
// products a vehicle can carry, for the loading screen: by tray count (pouches, milk) or by quantity (?direction=purchase for bought products)
router.get('/products', gate, async (req, res) => {
  try { res.json(await loadableProducts(who(req).unit, req.query.direction === 'purchase' ? 'purchase' : 'dispatch')); } catch (err) { fail(res, req, err); }
});
// weighment report of a day: marketing (sachet) vehicles by shift and the raw milk tankers weighed in; Production only
const reportDate = (req: import('express').Request) => { const d = String(req.query.date ?? ''); if (!DATE_RE.test(d)) throw new MfgError('Choose the date.'); return d; };
router.get('/report', production, async (req, res) => { try { await assertReportOn(who(req).unit, 'vehicle_report'); res.json(await loadVehicleReport(who(req).unit, reportDate(req))); } catch (err) { fail(res, req, err); } });
router.get('/report/xlsx', production, async (req, res) => {
  try {
    await assertReportOn(who(req).unit, 'vehicle_report');
    const date = reportDate(req);
    const file = await buildVehicleReportWorkbook(await loadVehicleReport(who(req).unit, date));
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="MKT_TANKER_VEHICLE_${date}.xlsx"`);
    res.send(file);
  } catch (err) { fail(res, req, err); }
});
router.post('/', gate, async (req, res) => { try { const w = who(req); res.status(201).json(await enterVehicle(w.unit, w.id, w.name, req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.post('/:id/weight', gate, async (req, res) => { try { const w = who(req); res.json(await recordWeight(w.unit, w.id, w.name, Number(req.params.id), req.body ?? {})); } catch (err) { fail(res, req, err); } });
router.post('/:id/production', gate, async (req, res) => {
  try { const w = who(req); res.json(await completeProduction(w.unit, w.id, w.name, Number(req.params.id), { items: (req.body?.items ?? []) as ItemBody[], date: req.body?.date, crates: req.body?.crates })); } catch (err) { fail(res, req, err); }
});
router.post('/:id/gate-pass', gate, async (req, res) => { try { const w = who(req); res.json(await issueGatePass(w.unit, w.id, w.name, Number(req.params.id))); } catch (err) { fail(res, req, err); } });
router.post('/:id/out', gate, async (req, res) => { try { const w = who(req); res.json(await vehicleOut(w.unit, w.id, w.name, Number(req.params.id))); } catch (err) { fail(res, req, err); } });
router.post('/:id/crates', gate, async (req, res) => { try { const w = who(req); res.json(await returnCrates(w.unit, w.id, w.name, Number(req.params.id), req.body ?? {})); } catch (err) { fail(res, req, err); } });
// corrections: the old values stay in the trip's history. Only Production corrects a weight (weights are typed there).
type Edit = (unit: string, userId: string, userName: string, id: number, body: Record<string, unknown>) => Promise<unknown>;
const edit = (fn: Edit): import('express').RequestHandler => async (req, res) => { try { const w = who(req); res.json(await fn(w.unit, w.id, w.name, Number(req.params.id), req.body ?? {})); } catch (err) { fail(res, req, err); } };
router.get('/:id/history', gate, async (req, res) => { try { res.json(await tripHistory(who(req).unit, Number(req.params.id))); } catch (err) { fail(res, req, err); } });
router.put('/:id/entry', gate, edit(editEntry));
router.put('/:id/weights', production, edit(editWeights));
router.put('/:id/loading', gate, edit(editLoading));
router.put('/:id/out', gate, edit(editOut));
router.post('/:id/cancel', gate, async (req, res) => { try { const w = who(req); res.json(await cancelTrip(w.unit, w.id, w.name, Number(req.params.id))); } catch (err) { fail(res, req, err); } });

export default router;
