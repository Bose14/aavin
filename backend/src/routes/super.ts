import { Router } from 'express';
import { supabase } from '../supabase';
import { authMiddleware, clearAuthCache } from '../middleware/auth';
import { numericParams } from '../middleware/idParams';
import { loadOverview } from '../lib/superOverview';
import { createUserAccount } from '../lib/userAccounts';
import { validateRange, MAX_DOWNLOAD_DAYS } from '../lib/bmcReceiptsData';
import { writeAuditLog } from '../lib/settingsStore';
import { fail } from '../lib/http';
import { superAdminAuthIds } from '../lib/platformAdmins';
import loginsRouter from './superLogins';
import { normalizeUnitFeatures, unitControlPatch } from '../lib/unitFeatures';

const router = Router();
numericParams(router, 'id');
router.use(authMiddleware);

// GET /super/me — whether this login is a super admin (asked by every signed-in screen)
router.get('/me', (req, res) => { res.json({ is_super_admin: !!req.profile.is_super_admin, dairy_unit_id: String(req.profile.dairy_unit_id) }); });

router.use((req, res, next) => {
  if (!req.profile.is_super_admin) { res.status(403).json({ error: 'Insufficient permissions' }); return; }
  next();
});

router.use('/logins', loginsRouter);

const actor = (req: import('express').Request) => ({ id: req.user.id, name: req.profile.full_name ?? req.user.email ?? 'Super admin' });
const text = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const unitFields = (body: Record<string, unknown>) => ({
  name: text(body.name, 100),
  short_code: text(body.short_code, 10)?.toUpperCase() ?? null,
  report_title: text(body.report_title),
  report_address: text(body.report_address, 300),
});

// GET /super/dairies?from=&to= — every dairy with its figures and usage for the period
router.get('/dairies', async (req, res) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  const bad = validateRange(from, to, MAX_DOWNLOAD_DAYS);
  if (bad) { res.status(400).json({ error: bad }); return; }
  try { res.json({ dairies: await loadOverview(from!, to!) }); } catch (err) { fail(res, req, err); }
});

async function saveDairy(req: import('express').Request, res: import('express').Response, id: string | null) {
  const fields = unitFields((req.body ?? {}) as Record<string, unknown>);
  if (!fields.name) { res.status(400).json({ error: 'Enter the dairy name' }); return; }
  const table = supabase.from('dairy_units');
  const { data, error } = await (id ? table.update(fields).eq('id', id) : table.insert(fields)).select('id, name').maybeSingle();
  if (error?.code === '23505') { res.status(409).json({ error: 'A dairy with this name already exists' }); return; }
  if (error) { fail(res, req, error); return; }
  if (!data) { res.status(404).json({ error: 'Dairy not found' }); return; }
  await writeAuditLog({ dairy_unit_id: String(data.id), entity_type: 'dairy_unit', entity_id: String(data.id), action: id ? 'update' : 'create', changes: fields, actor_id: req.user.id, actor_name: actor(req).name });
  res.status(id ? 200 : 201).json(data);
}

router.post('/dairies', (req, res) => { void saveDairy(req, res, null).catch((err) => fail(res, req, err)); });
router.patch('/dairies/:id', (req, res) => { void saveDairy(req, res, String(req.params.id)).catch((err) => fail(res, req, err)); });

// POST /super/dairies/:id/admin — an admin login for a dairy (its first one, or another)
router.post('/dairies/:id/admin', async (req, res) => {
  try {
    const dairyUnitId = String(req.params.id);
    const { data: unit } = await supabase.from('dairy_units').select('id').eq('id', dairyUnitId).maybeSingle();
    if (!unit) { res.status(404).json({ error: 'Dairy not found' }); return; }
    const { full_name, email, phone } = (req.body ?? {}) as { full_name?: string; email?: string; phone?: string };
    const created = await createUserAccount({ dairyUnitId, input: { full_name, email, phone, team: 'ADMIN' }, actor: actor(req) });
    if (!created.ok) { res.status(created.status).json({ error: created.error }); return; }
    clearAuthCache();
    res.status(201).json({ email: created.user.email, temp_password: created.tempPassword });
  } catch (err) {
    fail(res, req, err);
  }
});

const CONTROL_COLUMNS = 'id, name, is_active, paused_reason, features, announcement';
const controlRow = (u: Record<string, unknown>) => ({ ...u, id: String(u.id), features: normalizeUnitFeatures(u.features) });

/** Changes one dairy's controls, records it, and drops cached sessions so it applies at once. */
async function applyControl(req: import('express').Request, id: string, body: unknown) {
  const { data: unit, error } = await supabase.from('dairy_units').select('id, features').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!unit) return { status: 404, error: 'Dairy not found' };
  const change = unitControlPatch(body, unit.features);
  if (!change) return { status: 400, error: 'Nothing to change' };
  const { data, error: saveError } = await supabase.from('dairy_units').update(change.patch).eq('id', id).select(CONTROL_COLUMNS).single();
  if (saveError) throw new Error(saveError.message);
  clearAuthCache();
  await writeAuditLog({ dairy_unit_id: id, entity_type: 'dairy_unit', entity_id: id, action: change.action, changes: change.patch, actor_id: req.user.id, actor_name: actor(req).name });
  return { status: 200, unit: controlRow(data) };
}

// GET /super/controls — pause, module and banner settings of every dairy
router.get('/controls', async (req, res) => {
  const { data, error } = await supabase.from('dairy_units').select(CONTROL_COLUMNS).order('id');
  if (error) { fail(res, req, error); return; }
  res.json({ units: (data ?? []).map(controlRow) });
});

router.patch('/controls/:id', async (req, res) => {
  try {
    const result = await applyControl(req, String(req.params.id), req.body);
    if (result.status !== 200) { res.status(result.status).json({ error: result.error }); return; }
    res.json(result.unit);
  } catch (err) {
    fail(res, req, err);
  }
});

// POST /super/announcement { message } — the same banner for every dairy; an empty message clears it
router.post('/announcement', async (req, res) => {
  try {
    const { data, error } = await supabase.from('dairy_units').select('id');
    if (error) throw new Error(error.message);
    const announcement = text((req.body as { message?: unknown } | undefined)?.message, 300);
    for (const u of data ?? []) await applyControl(req, String(u.id), { announcement });
    res.json({ ok: true });
  } catch (err) {
    fail(res, req, err);
  }
});

// GET /super/audit — dairy changes, and everything a super admin did to logins; newest first
router.get('/audit', async (req, res) => {
  try {
    const ids = [...(await superAdminAuthIds())].join(',');
    const { data, error } = await supabase
      .from('audit_logs').select('id, dairy_unit_id, entity_type, action, changes, actor_name, created_at, dairy_units(name)')
      .or(`entity_type.eq.dairy_unit,actor_id.in.(${ids})`).order('created_at', { ascending: false }).limit(200);
    if (error) throw new Error(error.message);
    res.json(data ?? []);
  } catch (err) {
    fail(res, req, err);
  }
});

export default router;
