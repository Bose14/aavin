import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import {
  MfgError, createRequest, getChart, getSettings, listCharts, listRequests, listTemplates, moveChart, previewChart,
  saveChart, setRequestStatus, buildInputs, type ChartBody,
} from '../lib/mfgStore';
import { suggestMix, specificGravity } from '../lib/prepChart';

const router = Router();
router.use(authMiddleware);
router.use(requireRole('admin', 'production'));

function fail(res: import('express').Response, req: import('express').Request, err: unknown) {
  if (err instanceof MfgError) { console.warn('[mfg]', req.method, req.originalUrl, err.message); res.status(err.status).json({ error: err.message }); return; }
  console.error('[api]', req.method, req.originalUrl, (err as Error).message);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}
const who = (req: import('express').Request) => ({ unit: req.profile.dairy_unit_id as string, id: String(req.profile.id), name: String(req.profile.full_name ?? req.user.email ?? 'Staff') });

// GET /mfg/templates — products that can be produced, with their allowed ingredients
router.get('/templates', async (req, res) => {
  try { res.json({ templates: await listTemplates(who(req).unit), settings: await getSettings(who(req).unit) }); } catch (err) { fail(res, req, err); }
});

router.get('/requests', async (req, res) => { try { res.json(await listRequests(who(req).unit)); } catch (err) { fail(res, req, err); } });
router.post('/requests', async (req, res) => {
  try { const w = who(req); res.status(201).json(await createRequest(w.unit, w.id, w.name, req.body ?? {})); } catch (err) { fail(res, req, err); }
});
router.post('/requests/:id/:action', async (req, res) => {
  try {
    if (req.params.action !== 'acknowledge' && req.params.action !== 'cancel') { res.status(404).json({ error: 'Not found' }); return; }
    const w = who(req);
    await setRequestStatus(w.unit, w.id, w.name, Number(req.params.id), req.params.action === 'acknowledge' ? 'acknowledged' : 'cancelled');
    res.json({ ok: true });
  } catch (err) { fail(res, req, err); }
});

router.get('/charts', async (req, res) => { try { res.json(await listCharts(who(req).unit)); } catch (err) { fail(res, req, err); } });
router.get('/charts/:id', async (req, res) => { try { res.json(await getChart(who(req).unit, Number(req.params.id))); } catch (err) { fail(res, req, err); } });

// POST /mfg/charts/calc — live calculation while the planner types (nothing is saved)
router.post('/charts/calc', async (req, res) => {
  try {
    const body = (req.body ?? {}) as ChartBody;
    res.json(await previewChart(who(req).unit, Number(body.product_id), body));
  } catch (err) { fail(res, req, err); }
});

// POST /mfg/charts/suggest — milk, skim and SMP that give exactly the target (the planner still types the final values)
router.post('/charts/suggest', async (req, res) => {
  try {
    const body = (req.body ?? {}) as ChartBody;
    const templates = await listTemplates(who(req).unit);
    const t = templates.find((x) => x.product_id === Number(body.product_id));
    if (!t) throw new MfgError('This product has no preparation template yet.');
    const { header, lines } = buildInputs(t, body);
    const get = (code: string) => lines.find((l) => l.code === code);
    const milk = lines.find((l) => l.is_balancing); const skim = get('SKIM_MILK'); const smp = get('SMP');
    if (!milk || !skim || !smp) throw new MfgError('Add skim milk and SMP to the chart first.');
    const sol = suggestMix(header,
      { fat: Number(milk.fat_pct), snf: Number(milk.snf_pct) }, { fat: Number(skim.fat_pct), snf: Number(skim.snf_pct) }, { fat: Number(smp.fat_pct), snf: Number(smp.snf_pct) });
    if (!sol) throw new MfgError('These ingredients cannot reach the target. Check their fat and SNF.');
    const sg = (l: typeof milk) => specificGravity(Number(l.fat_pct), Number(l.snf_pct));
    res.json({ ...sol, milk_litres: sol.milk_kg / sg(milk), skim_litres: sol.skim_kg / sg(skim) });
  } catch (err) { fail(res, req, err); }
});

router.post('/charts', async (req, res) => {
  try { const w = who(req); res.status(201).json(await saveChart(w.unit, w.id, w.name, null, (req.body ?? {}) as ChartBody)); } catch (err) { fail(res, req, err); }
});
router.put('/charts/:id', async (req, res) => {
  try { const w = who(req); res.json(await saveChart(w.unit, w.id, w.name, Number(req.params.id), (req.body ?? {}) as ChartBody)); } catch (err) { fail(res, req, err); }
});
router.post('/charts/:id/:action', async (req, res) => {
  try {
    if (!['submit', 'approve', 'reopen', 'cancel'].includes(req.params.action)) { res.status(404).json({ error: 'Not found' }); return; } const w = who(req); res.json({ status: await moveChart(w.unit, w.id, w.name, Number(req.params.id), req.params.action) }); } catch (err) { fail(res, req, err); }
});

export default router;
