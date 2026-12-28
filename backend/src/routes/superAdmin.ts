import { Router } from 'express';
import { supabase } from '../supabase';
import { authMiddleware, clearAuthCache } from '../middleware/auth';
import { requireSuperAdmin } from '../middleware/requireSuperAdmin';
import { normalizeUnitFeatures, UNIT_FEATURES } from '../lib/unitFeatures';
import { createUserAccount, generateTempPassword, resolveBmcInDairyUnit, resolveTeam } from '../lib/userAccounts';
import { fail } from '../lib/http';

const router = Router();
router.use(authMiddleware, requireSuperAdmin);

async function logSuperAction(opts: {
  actorUserId: string;
  actorEmail: string;
  action: string;
  targetUnitId?: string | number | null;
  targetUserId?: string | number | null;
  details?: Record<string, unknown>;
}) {
  try {
    await supabase.from('super_admin_audit_logs').insert({
      actor_user_id: Number(opts.actorUserId),
      actor_email: opts.actorEmail,
      action: opts.action,
      target_unit_id: opts.targetUnitId ? Number(opts.targetUnitId) : null,
      target_user_id: opts.targetUserId ? Number(opts.targetUserId) : null,
      details: opts.details ?? {},
    });
  } catch {
    // Non-fatal: audit table may not exist yet before migration runs
  }
}

/** GET /super-admin/units — All dairy units with feature flags, pause state, and live health metrics. */
router.get('/units', async (req, res) => {
  try {
    const [unitsRes, usersRes, bmcsRes, tripsRes, syncRes, agentsRes] = await Promise.all([
      supabase
        .from('dairy_units')
        .select('id, id_token, name, code, is_active, paused_reason, paused_at, features, report_title, report_address, milk_mode, announcement, created_at')
        .order('id'),
      supabase.from('users').select('id, dairy_unit_id, is_active'),
      supabase.from('bmcs').select('id, dairy_unit_id, is_active'),
      supabase.from('tanker_trips').select('dairy_unit_id, trip_date').order('trip_date', { ascending: false }).limit(500),
      supabase.from('portal_sync_runs').select('dairy_unit_id, status, finished_at, started_at').order('id', { ascending: false }).limit(200),
      supabase.from('plant_agents').select('dairy_unit_id, last_seen_at').limit(200),
    ]);
    if (unitsRes.error) throw new Error(unitsRes.error.message);

    const users = usersRes.data ?? [];
    const bmcs = bmcsRes.data ?? [];
    const trips = tripsRes.data ?? [];
    const syncs = syncRes.data ?? [];
    const agents = agentsRes.data ?? [];

    const units = (unitsRes.data ?? []).map((u) => {
      const uid = String(u.id);
      const unitUsers = users.filter((x) => String(x.dairy_unit_id) === uid);
      const unitBmcs = bmcs.filter((x) => String(x.dairy_unit_id) === uid);
      const lastTrip = trips.find((t) => String(t.dairy_unit_id) === uid);
      const lastSync = syncs.find((s) => String(s.dairy_unit_id) === uid);
      const unitAgents = agents.filter((a) => String(a.dairy_unit_id) === uid);
      return {
        ...u,
        id: uid,
        features: normalizeUnitFeatures(u.features),
        user_count: unitUsers.length,
        active_user_count: unitUsers.filter((x) => x.is_active !== false).length,
        bmc_count: unitBmcs.length,
        active_bmc_count: unitBmcs.filter((x) => x.is_active !== false).length,
        last_trip_date: lastTrip?.trip_date ?? null,
        last_sync_status: lastSync?.status ?? null,
        last_sync_at: lastSync?.finished_at ?? lastSync?.started_at ?? null,
        agent_count: unitAgents.length,
      };
    });

    res.json({ units, feature_catalog: UNIT_FEATURES });
  } catch (err) {
    fail(res, req, err);
  }
});

/** POST /super-admin/units — Create a new dairy unit (e.g., Dindigul, Salem) and optionally its first Admin login. */
router.post('/units', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = String(body.name ?? '').trim();
  const code = String(body.code ?? '').trim().toUpperCase();
  if (!name) { res.status(400).json({ error: 'Dairy unit name is required' }); return; }

  try {
    const features = normalizeUnitFeatures(body.features);
    const milkMode = body.milk_mode === 'direct' || body.milk_mode === 'both' ? body.milk_mode : 'tanker';
    const { data: created, error } = await supabase
      .from('dairy_units')
      .insert({
        name,
        ...(code ? { code } : {}),
        is_active: true,
        features,
        milk_mode: milkMode,
        report_title: typeof body.report_title === 'string' && body.report_title.trim() ? body.report_title.trim() : null,
        report_address: typeof body.report_address === 'string' && body.report_address.trim() ? body.report_address.trim() : null,
      })
      .select()
      .single();

    if (error || !created) {
      res.status(400).json({ error: error?.message || 'Could not create dairy unit' });
      return;
    }

    const unitId = String(created.id);
    let adminCreated: { email: string; tempPassword: string } | null = null;
    const adminEmail = typeof body.admin_email === 'string' ? body.admin_email.trim().toLowerCase() : '';
    const adminName = typeof body.admin_name === 'string' ? body.admin_name.trim() : `${name} Admin`;
    if (adminEmail) {
      const result = await createUserAccount({
        dairyUnitId: unitId,
        input: {
          full_name: adminName,
          email: adminEmail,
          team: 'ADMIN',
          sub_role: 'supervisor',
          password: typeof body.admin_password === 'string' && body.admin_password.trim() ? body.admin_password.trim() : undefined,
          force_password_change: true,
        },
        actor: { id: req.profile.id, name: req.profile.full_name || req.profile.email || 'Super Admin' },
      });
      if (result.ok) {
        adminCreated = { email: result.user.email, tempPassword: result.tempPassword };
      }
    }

    await logSuperAction({
      actorUserId: req.profile.id,
      actorEmail: req.profile.email || 'superadmin',
      action: 'create_unit',
      targetUnitId: unitId,
      details: { name, code: code || null, admin_email: adminEmail || null },
    });

    clearAuthCache();
    res.status(201).json({ unit: { ...created, id: unitId, features }, admin_created: adminCreated });
  } catch (err) {
    fail(res, req, err);
  }
});

/** PATCH /super-admin/units/:id — Pause/resume an area, toggle features, or edit branding/announcement. */
router.patch('/units/:id', async (req, res) => {
  const unitId = req.params.id;
  const body = (req.body ?? {}) as Record<string, unknown>;
  try {
    const { data: existing, error: findErr } = await supabase
      .from('dairy_units')
      .select('id, name, is_active, features')
      .eq('id', unitId)
      .maybeSingle();
    if (findErr) throw new Error(findErr.message);
    if (!existing) { res.status(404).json({ error: 'Dairy unit not found' }); return; }

    const patch: Record<string, unknown> = {};
    if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim();
    if (typeof body.is_active === 'boolean') {
      patch.is_active = body.is_active;
      patch.paused_at = body.is_active ? null : new Date().toISOString();
      if (body.is_active) patch.paused_reason = null;
    }
    if (typeof body.paused_reason === 'string') patch.paused_reason = body.paused_reason.trim() || null;
    if (body.features && typeof body.features === 'object') {
      patch.features = normalizeUnitFeatures({ ...(existing.features as Record<string, unknown> ?? {}), ...(body.features as Record<string, unknown>) });
    }
    if (body.milk_mode === 'tanker' || body.milk_mode === 'direct' || body.milk_mode === 'both') {
      patch.milk_mode = body.milk_mode;
    }
    if (body.report_title !== undefined) patch.report_title = typeof body.report_title === 'string' && body.report_title.trim() ? body.report_title.trim() : null;
    if (body.report_address !== undefined) patch.report_address = typeof body.report_address === 'string' && body.report_address.trim() ? body.report_address.trim() : null;
    if (body.announcement !== undefined) patch.announcement = typeof body.announcement === 'string' && body.announcement.trim() ? body.announcement.trim() : null;

    if (Object.keys(patch).length === 0) { res.status(400).json({ error: 'No fields to update' }); return; }

    const { data: updated, error: updErr } = await supabase
      .from('dairy_units')
      .update(patch)
      .eq('id', unitId)
      .select()
      .single();
    if (updErr) throw new Error(updErr.message);

    const action = typeof body.is_active === 'boolean'
      ? (body.is_active ? 'resume_unit' : 'pause_unit')
      : body.features ? 'update_unit_features' : 'update_unit';

    await logSuperAction({
      actorUserId: req.profile.id,
      actorEmail: req.profile.email || 'superadmin',
      action,
      targetUnitId: unitId,
      details: patch,
    });

    clearAuthCache();
    res.json({ ...updated, id: String(updated.id), features: normalizeUnitFeatures(updated.features) });
  } catch (err) {
    fail(res, req, err);
  }
});

/** POST /super-admin/announcement — Broadcast an announcement to all units or one unit. */
router.post('/announcement', async (req, res) => {
  const body = (req.body ?? {}) as { unit_id?: string | null; message?: string | null };
  const msg = typeof body.message === 'string' && body.message.trim() ? body.message.trim() : null;
  try {
    let q = supabase.from('dairy_units').update({ announcement: msg });
    q = body.unit_id ? q.eq('id', body.unit_id) : q.gte('id', 0);
    const { error } = await q;
    if (error) throw new Error(error.message);

    await logSuperAction({
      actorUserId: req.profile.id,
      actorEmail: req.profile.email || 'superadmin',
      action: msg ? 'broadcast_announcement' : 'clear_announcement',
      targetUnitId: body.unit_id ?? null,
      details: { message: msg },
    });

    clearAuthCache();
    res.json({ ok: true, message: msg });
  } catch (err) {
    fail(res, req, err);
  }
});

/** GET /super-admin/bmcs?dairy_unit_id= — BMCs in a unit (for assigning BMC logins). */
router.get('/bmcs', async (req, res) => {
  try {
    let q = supabase.from('bmcs').select('id, id_token, dairy_unit_id, name, bmc_code, is_active').order('name');
    if (typeof req.query.dairy_unit_id === 'string' && req.query.dairy_unit_id) {
      q = q.eq('dairy_unit_id', req.query.dairy_unit_id);
    }
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    res.json(data ?? []);
  } catch (err) {
    fail(res, req, err);
  }
});

/** GET /super-admin/users — View all login IDs across all dairy units. */
router.get('/users', async (req, res) => {
  try {
    let q = supabase
      .from('users')
      .select('id, id_token, auth_user_id, dairy_unit_id, team_id, bmc_id, full_name, email, phone, shift, sub_role, is_active, must_change_password, created_at, teams(id, code, name), dairy_units(id, name), bmcs(id, name, bmc_code)')
      .order('id', { ascending: false });

    if (typeof req.query.dairy_unit_id === 'string' && req.query.dairy_unit_id) {
      q = q.eq('dairy_unit_id', req.query.dairy_unit_id);
    }
    const [usersRes, superRes] = await Promise.all([
      q,
      supabase.from('platform_admins').select('auth_user_id'),
    ]);
    if (usersRes.error) throw new Error(usersRes.error.message);
    const superSet = new Set((superRes.data ?? []).map((r) => r.auth_user_id));
    const rows = (usersRes.data ?? []).map((u) => ({
      ...u,
      is_super_admin: superSet.has(u.auth_user_id),
    }));
    res.json(rows);
  } catch (err) {
    fail(res, req, err);
  }
});

/** POST /super-admin/users — Create & assign a login ID to any dairy unit. */
router.post('/users', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const dairyUnitId = String(body.dairy_unit_id ?? req.profile.dairy_unit_id);
  const isSuper = Boolean(body.is_super_admin);

  try {
    const result = await createUserAccount({
      dairyUnitId,
      input: {
        full_name: typeof body.full_name === 'string' ? body.full_name : undefined,
        email: typeof body.email === 'string' ? body.email : undefined,
        phone: typeof body.phone === 'string' ? body.phone : null,
        team: isSuper ? 'ADMIN' : (typeof body.team === 'string' ? body.team : undefined),
        bmc_id: typeof body.bmc_id === 'string' && body.bmc_id ? body.bmc_id : undefined,
        shift: typeof body.shift === 'string' ? body.shift : 'General',
        sub_role: typeof body.sub_role === 'string' ? body.sub_role : 'operator',
        password: typeof body.password === 'string' && body.password.trim() ? body.password.trim() : undefined,
        force_password_change: body.force_password_change !== false,
      },
      actor: { id: req.profile.id, name: req.profile.full_name || req.profile.email || 'Super Admin' },
    });

    if (!result.ok) { res.status(result.status).json({ error: result.error }); return; }

    if (isSuper && result.user.auth_user_id) {
      await supabase.from('platform_admins').upsert({ auth_user_id: result.user.auth_user_id }, { onConflict: 'auth_user_id' });
    }

    await logSuperAction({
      actorUserId: req.profile.id,
      actorEmail: req.profile.email || 'superadmin',
      action: isSuper ? 'create_super_admin' : 'create_user',
      targetUnitId: dairyUnitId,
      targetUserId: result.user.id,
      details: { email: result.user.email, team: isSuper ? 'ADMIN' : body.team },
    });

    clearAuthCache();
    res.status(201).json({ user: { ...result.user, is_super_admin: isSuper }, temporary_password: result.tempPassword });
  } catch (err) {
    fail(res, req, err);
  }
});

/** PATCH /super-admin/users/:id — Reassign unit/role, toggle active, or toggle super admin. */
router.patch('/users/:id', async (req, res) => {
  const userId = req.params.id;
  const body = (req.body ?? {}) as Record<string, unknown>;
  try {
    const { data: existing, error: findErr } = await supabase
      .from('users')
      .select('id, auth_user_id, dairy_unit_id, email')
      .eq('id', userId)
      .maybeSingle();
    if (findErr) throw new Error(findErr.message);
    if (!existing) { res.status(404).json({ error: 'User not found' }); return; }

    if (String(existing.id) === String(req.profile.id) && body.is_active === false) {
      res.status(400).json({ error: 'You cannot deactivate your own Super Admin account.' });
      return;
    }

    const patch: Record<string, unknown> = {};
    const targetUnitId = typeof body.dairy_unit_id === 'string' && body.dairy_unit_id ? body.dairy_unit_id : String(existing.dairy_unit_id);
    if (typeof body.dairy_unit_id === 'string' && body.dairy_unit_id) patch.dairy_unit_id = body.dairy_unit_id;
    if (typeof body.is_active === 'boolean') patch.is_active = body.is_active;
    if (typeof body.full_name === 'string' && body.full_name.trim()) patch.full_name = body.full_name.trim();
    if (typeof body.team === 'string' && body.team) {
      const team = await resolveTeam({ team: body.team });
      if (!team) { res.status(400).json({ error: 'Invalid team' }); return; }
      patch.team_id = team.id;
      if (team.code !== 'BMC') patch.bmc_id = null;
    }
    if (typeof body.bmc_id === 'string' && body.bmc_id) {
      const bmc = await resolveBmcInDairyUnit(body.bmc_id, targetUnitId);
      if (!bmc) { res.status(400).json({ error: 'Selected BMC does not belong to that dairy unit' }); return; }
      patch.bmc_id = bmc.id;
    }

    const togglingSuper = typeof body.is_super_admin === 'boolean';
    if (Object.keys(patch).length === 0 && !togglingSuper) {
      res.status(400).json({ error: 'No fields to update' });
      return;
    }

    let updated: Record<string, unknown> = existing as Record<string, unknown>;
    if (Object.keys(patch).length > 0) {
      const { data: row, error: updErr } = await supabase.from('users').update(patch).eq('id', userId).select().single();
      if (updErr) throw new Error(updErr.message);
      updated = row as Record<string, unknown>;
    }

    if (togglingSuper && existing.auth_user_id) {
      if (body.is_super_admin) {
        await supabase.from('platform_admins').upsert({ auth_user_id: existing.auth_user_id }, { onConflict: 'auth_user_id' });
      } else {
        await supabase.from('platform_admins').delete().eq('auth_user_id', existing.auth_user_id);
      }
    }

    if (typeof body.is_active === 'boolean') {
      await supabase.auth.admin.updateUserById(existing.auth_user_id, {
        user_metadata: { is_active: body.is_active },
      });
    }

    await logSuperAction({
      actorUserId: req.profile.id,
      actorEmail: req.profile.email || 'superadmin',
      action: 'update_user',
      targetUnitId,
      targetUserId: userId,
      details: { ...patch, ...(togglingSuper ? { is_super_admin: body.is_super_admin } : {}) },
    });

    clearAuthCache();
    res.json({ ...updated, ...(togglingSuper ? { is_super_admin: body.is_super_admin } : {}) });
  } catch (err) {
    fail(res, req, err);
  }
});

/** POST /super-admin/users/:id/reset-password — Reset a user's password across any unit. */
router.post('/users/:id/reset-password', async (req, res) => {
  const userId = req.params.id;
  try {
    const { data: existing, error: findErr } = await supabase
      .from('users')
      .select('id, auth_user_id, dairy_unit_id, email')
      .eq('id', userId)
      .maybeSingle();
    if (findErr) throw new Error(findErr.message);
    if (!existing) { res.status(404).json({ error: 'User not found' }); return; }

    const custom = typeof req.body?.password === 'string' && req.body.password.trim().length >= 6 ? req.body.password.trim() : null;
    const tempPassword = custom ?? generateTempPassword();
    const { error: authErr } = await supabase.auth.admin.updateUserById(existing.auth_user_id, { password: tempPassword });
    if (authErr) { res.status(400).json({ error: authErr.message }); return; }

    await supabase.from('users').update({ must_change_password: true }).eq('id', userId);
    await logSuperAction({
      actorUserId: req.profile.id,
      actorEmail: req.profile.email || 'superadmin',
      action: 'reset_password',
      targetUnitId: existing.dairy_unit_id,
      targetUserId: userId,
      details: { email: existing.email },
    });

    clearAuthCache();
    res.json({ temporary_password: tempPassword });
  } catch (err) {
    fail(res, req, err);
  }
});

/** POST /super-admin/users/:id/sign-out — Force sign-out active sessions for a user. */
router.post('/users/:id/sign-out', async (req, res) => {
  const userId = req.params.id;
  try {
    const { data: existing, error: findErr } = await supabase
      .from('users')
      .select('id, auth_user_id, dairy_unit_id, email')
      .eq('id', userId)
      .maybeSingle();
    if (findErr) throw new Error(findErr.message);
    if (!existing) { res.status(404).json({ error: 'User not found' }); return; }

    await supabase.auth.admin.signOut(existing.auth_user_id);
    await logSuperAction({
      actorUserId: req.profile.id,
      actorEmail: req.profile.email || 'superadmin',
      action: 'force_sign_out',
      targetUnitId: existing.dairy_unit_id,
      targetUserId: userId,
      details: { email: existing.email },
    });

    clearAuthCache();
    res.json({ ok: true });
  } catch (err) {
    fail(res, req, err);
  }
});

/** GET /super-admin/audit — Recent Super Admin audit trail. */
router.get('/audit', async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('super_admin_audit_logs')
      .select('id, actor_email, action, target_unit_id, target_user_id, details, created_at')
      .order('id', { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    res.json(data ?? []);
  } catch {
    res.json([]);
  }
});

export default router;
