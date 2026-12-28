import { Router } from 'express';
import type { Request, Response } from 'express';
import { supabase } from '../supabase';
import { clearAuthCache } from '../middleware/auth';
import { numericParams } from '../middleware/idParams';
import { fetchAllPages } from '../lib/paging';
import { writeAuditLog } from '../lib/settingsStore';
import { superAdminAuthIds } from '../lib/platformAdmins';
import { resolveTeam, resolveBmcInDairyUnit, hasAnotherActiveAdmin } from '../lib/userAccounts';
import { fail } from '../lib/http';
import type { Row } from '../lib/json';

// Mounted under /super, which has already checked that the caller is a super admin.
// Creating, disabling and resetting a login go through /users for that dairy; this adds what spans dairies.
const router = Router();
numericParams(router, 'id');

interface Target { id: string; auth_user_id: string; dairy_unit_id: string; email: string; teams: { code: string } | null }

async function everyRow(table: string, columns: string): Promise<Row[]> {
  const { data, error } = await fetchAllPages<Row>((a, b) => supabase.from(table).select(columns).order('id').range(a, b) as never);
  if (error) throw new Error(`${table}: ${error.message}`);
  return data ?? [];
}

// GET /super/logins — every login of every dairy, with the BMCs a BMC login can be linked to
router.get('/', async (req, res) => {
  try {
    const [users, bmcs, superAdmins] = await Promise.all([
      everyRow('users', 'id, id_token, auth_user_id, dairy_unit_id, bmc_id, full_name, email, phone, is_active, created_at, teams(code), dairy_units(name), bmcs(name, bmc_code)'),
      everyRow('bmcs', 'id, dairy_unit_id, name, bmc_code, is_active'),
      superAdminAuthIds(),
    ]);
    res.json({
      logins: users.map(({ auth_user_id, ...u }) => ({ ...u, is_super_admin: superAdmins.has(String(auth_user_id)), is_me: auth_user_id === req.user.id })),
      bmcs: bmcs.filter((b) => b.is_active !== false),
    });
  } catch (err) {
    fail(res, req, err);
  }
});

/** The login being acted on. A super admin never acts on its own here, so one super admin always remains. */
async function target(req: Request, res: Response): Promise<(Target & { isSuper: boolean }) | null> {
  const { data, error } = await supabase.from('users').select('id, auth_user_id, dairy_unit_id, email, teams(code)').eq('id', String(req.params.id)).maybeSingle();
  if (error) throw new Error(error.message);
  const user = data as unknown as Target | null;
  if (!user) { res.status(404).json({ error: 'User not found' }); return null; }
  if (user.auth_user_id === req.user.id) { res.status(400).json({ error: 'You cannot do this to your own login' }); return null; }
  return { ...user, isSuper: (await superAdminAuthIds()).has(String(user.auth_user_id)) };
}

async function record(req: Request, dairyUnitId: string, userId: string, action: string, changes: Record<string, unknown>) {
  clearAuthCache();
  await writeAuditLog({ dairy_unit_id: dairyUnitId, entity_type: 'user', entity_id: userId, action, changes, actor_id: req.user.id, actor_name: req.profile.full_name ?? req.user.email ?? 'Super admin' });
}

const lastAdmin = async (u: Target) => u.teams?.code === 'ADMIN' && !(await hasAnotherActiveAdmin(String(u.dairy_unit_id), String(u.id)));

// POST /super/logins/:id/move { dairy_unit_id, team, bmc_id } — to another dairy
router.post('/:id/move', async (req, res) => {
  try {
    const user = await target(req, res);
    if (!user) return;
    if (user.isSuper) { res.status(400).json({ error: 'Remove super admin access before moving this login' }); return; }
    const body = (req.body ?? {}) as { dairy_unit_id?: unknown; team?: unknown; bmc_id?: unknown };
    const dairyUnitId = String(body.dairy_unit_id ?? '');
    const { data: unit } = /^\d{1,12}$/.test(dairyUnitId) ? await supabase.from('dairy_units').select('id').eq('id', dairyUnitId).maybeSingle() : { data: null };
    if (!unit || dairyUnitId === String(user.dairy_unit_id)) { res.status(400).json({ error: 'Choose a different dairy' }); return; }
    const team = await resolveTeam({ team: typeof body.team === 'string' ? body.team : '' });
    if (!team) { res.status(400).json({ error: 'A valid team is required' }); return; }
    const bmc = team.code === 'BMC' ? await resolveBmcInDairyUnit(String(body.bmc_id ?? ''), dairyUnitId) : null;
    if (team.code === 'BMC' && !bmc) { res.status(400).json({ error: 'Select a BMC of the new dairy' }); return; }
    if (await lastAdmin(user)) { res.status(400).json({ error: 'The dairy unit needs at least one active admin' }); return; }

    const patch = { dairy_unit_id: dairyUnitId, team_id: team.id, bmc_id: bmc?.id ?? null };
    const { error } = await supabase.from('users').update(patch).eq('id', user.id);
    if (error?.code === '23505') { res.status(409).json({ error: 'This phone number is already used in the new dairy' }); return; }
    if (error) throw new Error(error.message);
    const changes = { email: user.email, team: team.code, from_dairy: String(user.dairy_unit_id), to_dairy: dairyUnitId };
    await record(req, String(user.dairy_unit_id), String(user.id), 'move_dairy', changes);
    await record(req, dairyUnitId, String(user.id), 'move_dairy', changes);
    res.json({ ok: true });
  } catch (err) {
    fail(res, req, err);
  }
});

// POST /super/logins/:id/super { is_super_admin } — grant or remove super admin access
router.post('/:id/super', async (req, res) => {
  try {
    const user = await target(req, res);
    if (!user) return;
    const grant = (req.body as { is_super_admin?: unknown } | undefined)?.is_super_admin === true;
    // a super admin runs no dairy, so it cannot be the only admin of one
    if (grant && !user.isSuper && (await lastAdmin(user))) { res.status(400).json({ error: 'The dairy unit needs another active admin first' }); return; }
    const table = supabase.from('platform_admins');
    const { error } = await (grant ? table.upsert({ auth_user_id: user.auth_user_id }, { onConflict: 'auth_user_id' }) : table.delete().eq('auth_user_id', user.auth_user_id));
    if (error) throw new Error(error.message);
    await record(req, String(user.dairy_unit_id), String(user.id), grant ? 'grant_super_admin' : 'remove_super_admin', { email: user.email });
    res.json({ ok: true });
  } catch (err) {
    fail(res, req, err);
  }
});

// POST /super/logins/:id/sign-out — end every session of a login
router.post('/:id/sign-out', async (req, res) => {
  try {
    const user = await target(req, res);
    if (!user) return;
    const { error } = await supabase.rpc('super_sign_out', { p_auth_user_id: user.auth_user_id });
    if (error?.code === 'PGRST202') { res.status(503).json({ error: 'Sign out needs a database update that has not been run yet' }); return; }
    if (error) throw new Error(error.message);
    await record(req, String(user.dairy_unit_id), String(user.id), 'sign_out', { email: user.email });
    res.json({ ok: true });
  } catch (err) {
    fail(res, req, err);
  }
});

export default router;
