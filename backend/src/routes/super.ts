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
import { normalizeUnitFeatures, unionCode, unitControlPatch, isPaused, liveAnnouncement, type UnitState } from '../lib/unitFeatures';
import { unitRows } from '../lib/unitRows';
import { diagnostics } from '../lib/superDetail';
import { fetchAllPages } from '../lib/paging';
import type { Row } from '../lib/json';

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

// GET /super/bmcs — every BMC and collection centre of every dairy (read only; a dairy's own BMC screen edits them)
router.get('/bmcs', async (req, res) => {
  try {
    const { data, error } = await fetchAllPages<Row>((a, b) => supabase
      .from('bmcs')
      .select('id, dairy_unit_id, name, bmc_code, kind, team_name, route_name, milk_type, capacity_litres, is_active, dairy_units(name)')
      .order('id')
      .range(a, b) as never);
    if (error) throw new Error(`bmcs: ${error.message}`);
    res.json({ bmcs: data ?? [] });
  } catch (err) { fail(res, req, err); }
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

// a pause or banner whose end time has passed reads as over, so saving the form cannot bring it back
const controlRow = (u: Record<string, unknown>) => {
  const state = u as UnitState;
  return { ...u, id: String(u.id), features: normalizeUnitFeatures(u.features), is_active: !isPaused(state), announcement: liveAnnouncement(state) };
};

/** Changes one dairy's controls, records it, and drops cached sessions so it applies at once. */
async function applyControl(req: import('express').Request, id: string, body: unknown) {
  const { rows: [unit], v2 } = await unitRows(undefined, id);
  if (!unit) return { status: 404, error: 'Dairy not found' };
  const asked = (body ?? {}) as { portal_union_code?: unknown; paused_until?: unknown; announcement_until?: unknown };
  if (!v2 && (asked.portal_union_code || asked.paused_until || asked.announcement_until)) return { status: 503, error: 'This needs a database update that has not been run yet' };
  if (asked.portal_union_code !== undefined) {
    const code = unionCode(asked.portal_union_code);
    if (code === undefined) return { status: 400, error: 'A union code is 2 to 10 letters or digits' };
    // two dairies with one code would both receive all of that union's milk
    if (code && (await unitRows()).rows.some((u) => String(u.id) !== id && u.portal_union_code === code)) return { status: 409, error: 'Another dairy already uses this union code' };
  }
  const change = unitControlPatch(body, unit.features, new Date(), v2);
  if (!change) return { status: 400, error: 'Nothing to change' };
  const { error: saveError } = await supabase.from('dairy_units').update(change.patch).eq('id', id);
  if (saveError) throw new Error(saveError.message);
  clearAuthCache();
  await writeAuditLog({ dairy_unit_id: id, entity_type: 'dairy_unit', entity_id: id, action: change.action, changes: change.patch, actor_id: req.user.id, actor_name: actor(req).name });
  const { rows: [saved] } = await unitRows(undefined, id);
  return { status: 200, unit: controlRow(saved) };
}

// GET /super/controls — pause, module, banner and portal settings of every dairy
router.get('/controls', async (req, res) => {
  try { res.json({ units: (await unitRows()).rows.map(controlRow) }); } catch (err) { fail(res, req, err); }
});

// GET /super/dairies/:id/diagnostics — recent portal syncs, plant agents and team switches
router.get('/dairies/:id/diagnostics', async (req, res) => {
  try { res.json(await diagnostics(String(req.params.id))); } catch (err) { fail(res, req, err); }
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

// POST /super/announcement { message, dairy_ids?, until? } — one banner for the chosen dairies (all when none are named);
// an empty message clears it
router.post('/announcement', async (req, res) => {
  try {
    const body = (req.body ?? {}) as { message?: unknown; dairy_ids?: unknown; until?: unknown };
    const { rows, v2 } = await unitRows();
    if (body.until && !v2) { res.status(503).json({ error: 'An end time needs a database update that has not been run yet' }); return; }
    const wanted = Array.isArray(body.dairy_ids) && body.dairy_ids.length ? new Set(body.dairy_ids.map(String)) : null;
    const announcement = text(body.message, 300);
    const targets = rows.filter((u) => !wanted || wanted.has(String(u.id)));
    for (const u of targets) await applyControl(req, String(u.id), { announcement, announcement_until: body.until ?? null });
    res.json({ ok: true, dairies: targets.length });
  } catch (err) {
    fail(res, req, err);
  }
});

const AUDIT_LIMIT = 1000;

// GET /super/audit?dairy=&action=&from=&to= — dairy changes, and everything a super admin did to logins; newest first
router.get('/audit', async (req, res) => {
  const { dairy, action, from, to } = req.query as Record<string, string | undefined>;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if ((dairy && !/^\d{1,12}$/.test(dairy)) || (action && !/^[a-z_]{1,40}$/.test(action)) || (from && !day.test(from)) || (to && !day.test(to))) {
    res.status(400).json({ error: 'Unknown filter' }); return;
  }
  try {
    const ids = [...(await superAdminAuthIds())].join(',');
    let q = supabase
      .from('audit_logs').select('id, dairy_unit_id, entity_type, action, changes, actor_name, created_at, dairy_units(name)')
      .or(`entity_type.eq.dairy_unit,actor_id.in.(${ids})`);
    if (dairy) q = q.eq('dairy_unit_id', dairy);
    if (action) q = q.eq('action', action);
    // the dates are Indian days
    if (from) q = q.gte('created_at', `${from}T00:00:00+05:30`);
    if (to) q = q.lte('created_at', `${to}T23:59:59.999+05:30`);
    const { data, error } = await q.order('created_at', { ascending: false }).limit(AUDIT_LIMIT);
    if (error) throw new Error(error.message);
    res.json(data ?? []);
  } catch (err) {
    fail(res, req, err);
  }
});

export default router;
