import type { Request, Response, NextFunction } from 'express';
import { supabase } from '../supabase';
import type { UserProfile } from '../types/express';
import { logger } from '../lib/logger';
import { unitTeamStatus } from '../lib/teamStatus';
import { VIEW_HEADER, applyViewDairy } from '../lib/viewDairy';
import { normalizeUnitFeatures } from '../lib/unitFeatures';

const USER_COLUMNS =
  'id, id_token, auth_user_id, dairy_unit_id, team_id, bmc_id, full_name, email, phone, shift, sub_role, is_active, must_change_password, teams(code, active)';

const ROLE_BY_TEAM: Record<string, UserProfile['role']> = {
  ADMIN: 'admin',
  GATE: 'gate',
  QC: 'qc',
  UNLOADING: 'unloading',
  BMC: 'bmc',
  PRODUCTION: 'production',
};

async function loadProfile(authUserId: string) {
  let result = await supabase.from('users').select(USER_COLUMNS).eq('auth_user_id', authUserId).maybeSingle();

  // Retry once on a transient network/DB failure
  if (result.error) {
    result = await supabase.from('users').select(USER_COLUMNS).eq('auth_user_id', authUserId).maybeSingle();
  }
  return result;
}

async function verifyUserToken(token: string) {
  let result = await supabase.auth.getUser(token);

  const isTransient = (err: { status?: number } | null) =>
    err != null && (err.status === 0 || (err.status !== undefined && err.status >= 500));

  // Retry once on transient network/5xx errors from Supabase Auth
  if (isTransient(result.error)) {
    result = await supabase.auth.getUser(token);
  }

  return { result, transientFailure: isTransient(result.error) };
}

// A verified token + profile is reused for a short time so most requests skip the Supabase Auth
// call and the profile lookups. Cleared whenever users, teams or BMCs are changed (see index.ts).
const AUTH_CACHE_TTL_MS = 5 * 60_000;
const AUTH_CACHE_MAX = 500;
const authCache = new Map<string, { user: Request['user']; profile: UserProfile; expires: number }>();
// Several requests with the same token often arrive together (a page loads 5-10 calls at once): they share one check
const inFlight = new Map<string, Promise<AuthOutcome>>();

type AuthOutcome =
  | { ok: true; user: NonNullable<Request['user']>; profile: UserProfile; expires: number }
  | { ok: false; status: number; error: string };

/** The `sub` (user id) and `exp` (seconds) inside a JWT, read without verifying it. Only used to start work early. */
function peekToken(token: string): { sub?: string; exp?: number } {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'));
    return { sub: typeof payload.sub === 'string' ? payload.sub : undefined, exp: typeof payload.exp === 'number' ? payload.exp : undefined };
  } catch { return {}; }
}

export function clearAuthCache(): void {
  authCache.clear();
}

async function checkToken(token: string): Promise<AuthOutcome> {
  const peek = peekToken(token);
  // Verify the token and load the profile at the same time (the profile is only used if the token proves to be that user's)
  const early = peek.sub ? loadProfile(peek.sub) : null;
  early?.catch(() => undefined);

  const { result: { data: { user }, error }, transientFailure } = await verifyUserToken(token);
  if (transientFailure) {
    console.error('[authMiddleware] Auth verification unavailable:', error?.status, error?.message);
    return { ok: false, status: 503, error: 'Authentication service temporarily unavailable — please try again' };
  }
  if (error || !user) {
    console.warn('[authMiddleware] Token rejected:', error?.status ?? 'no_status', error?.code ?? '', error?.message ?? 'no_user');
    return { ok: false, status: 401, error: 'Invalid or expired token' };
  }

  const { data: row, error: profileError } = await (early && peek.sub === user.id ? early : loadProfile(user.id));

  if (profileError) {
    console.error('[authMiddleware] User lookup failed for', user.id, profileError.message);
    return { ok: false, status: 500, error: 'Failed to verify user' };
  }
  if (!row) {
    logger.warn({ authUserId: user.id }, '[authMiddleware] No users row for auth user');
    return { ok: false, status: 403, error: 'Your account is not set up. Contact your dairy unit administrator.' };
  }

  const { teams: team, ...rest } = row as unknown as Omit<UserProfile, 'role' | 'team_code'> & {
    teams: { code: UserProfile['team_code']; active: boolean } | null;
  };
  if (!team) return { ok: false, status: 403, error: 'Your account has no team assigned. Contact your dairy unit administrator.' };
  if (rest.is_active === false) return { ok: false, status: 403, error: 'Your account has been deactivated. Contact your dairy unit administrator.' };
  // the dairy's own switch wins over the platform default
  const teamActive = team.code === 'ADMIN' || ((await unitTeamStatus(String(rest.dairy_unit_id))).get(team.code) ?? team.active !== false);
  if (!teamActive) return { ok: false, status: 403, error: 'Your team is currently deactivated. Contact your dairy unit administrator.' };

  const { data: superRow, error: superError } = await supabase.from('platform_admins').select('auth_user_id').eq('auth_user_id', user.id).maybeSingle();
  if (superError) console.warn('[authMiddleware] super admin lookup failed', superError.message);
  const isSuperAdmin = !!superRow;

  // Check dairy unit active status, feature flags, and announcement
  let unitIsActive = true;
  let unitPausedReason: string | null = null;
  let unitFeatures = normalizeUnitFeatures(undefined);
  let unitAnnouncement: string | null = null;

  if (rest.dairy_unit_id != null) {
    const { data: unitRow, error: unitError } = await supabase
      .from('dairy_units')
      .select('is_active, paused_reason, features, announcement')
      .eq('id', rest.dairy_unit_id)
      .maybeSingle();
    if (unitError) {
      // Fail open to default-active/all-enabled if the migration has not run yet
      console.warn('[authMiddleware] dairy_units lookup warning:', unitError.message);
    } else if (unitRow) {
      const u = unitRow as { is_active?: boolean; paused_reason?: string | null; features?: unknown; announcement?: string | null };
      unitIsActive = u.is_active !== false;
      unitPausedReason = u.paused_reason ?? null;
      unitFeatures = normalizeUnitFeatures(u.features);
      unitAnnouncement = u.announcement ?? null;
    }
  }

  if (!isSuperAdmin && !unitIsActive) {
    const msg = unitPausedReason
      ? `Your dairy unit is currently paused: ${unitPausedReason}`
      : 'Your dairy unit is currently paused by Azhizen Super Admin.';
    return { ok: false, status: 403, error: msg };
  }

  const profile: UserProfile = {
    ...rest,
    role: ROLE_BY_TEAM[team.code],
    team_code: team.code,
    is_super_admin: isSuperAdmin,
    unit_is_active: unitIsActive,
    unit_paused_reason: unitPausedReason,
    unit_features: unitFeatures,
    unit_announcement: unitAnnouncement,
  };
  if (profile.role === 'bmc' && !profile.bmc_id) {
    return { ok: false, status: 403, error: 'Your login is not linked to a BMC. Contact your dairy unit administrator.' };
  }

  // Block BMC users whose BMC has been deactivated
  if (profile.role === 'bmc' && profile.bmc_id) {
    const { data: bmcRow, error: bmcError } = await supabase.from('bmcs').select('is_active').eq('id', profile.bmc_id).maybeSingle();
    if (bmcError) {
      // Fail closed: without the lookup we cannot tell whether the BMC was deactivated
      console.error('[authMiddleware] BMC lookup failed for', user.id, bmcError.message);
      return { ok: false, status: 503, error: 'Authentication service temporarily unavailable — please try again' };
    }
    if (bmcRow && bmcRow.is_active === false) {
      return { ok: false, status: 403, error: 'Your BMC is currently deactivated. Contact your dairy unit administrator.' };
    }
  }

  // Never trust a cached session past the moment the token itself expires
  const tokenEnds = peek.exp ? peek.exp * 1000 : Infinity;
  return { ok: true, user, profile, expires: Math.min(Date.now() + AUTH_CACHE_TTL_MS, tokenEnds) };
}

/** The only calls a user may make while a forced password change is pending (the profile itself is read through Supabase RLS). */
const PASSWORD_CHANGE_ROUTES = new Set(['POST /users/complete-password-change']);

/** True when the request must wait until the user has replaced a temporary password. */
export function blockedByPasswordChange(req: Request, profile: UserProfile): boolean {
  return profile.must_change_password === true && !PASSWORD_CHANGE_ROUTES.has(`${req.method} ${req.baseUrl}${req.path}`);
}

const PASSWORD_CHANGE_ERROR = 'You must change your temporary password before continuing.';

function proceed(req: Request, res: Response, next: NextFunction, user: Request['user'], profile: UserProfile): void {
  const view = applyViewDairy(profile, req.headers?.[VIEW_HEADER] as string | undefined, req.method, req.baseUrl, req.path);
  if (!view.ok) { res.status(view.status).json({ error: view.error }); return; }
  req.user = user;
  req.profile = view.profile;
  next();
}

export async function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Missing authorization header' });
    return;
  }

  const cached = authCache.get(token);
  if (cached) {
    if (cached.expires > Date.now()) {
      if (blockedByPasswordChange(req, cached.profile)) {
        res.status(403).json({ error: PASSWORD_CHANGE_ERROR });
        return;
      }
      proceed(req, res, next, cached.user, cached.profile);
      return;
    }
    authCache.delete(token);
  }

  let pending = inFlight.get(token);
  if (!pending) {
    pending = checkToken(token).finally(() => inFlight.delete(token));
    inFlight.set(token, pending);
  }
  const outcome = await pending;
  if (!outcome.ok) {
    res.status(outcome.status).json({ error: outcome.error });
    return;
  }

  if (authCache.size >= AUTH_CACHE_MAX) authCache.clear();
  authCache.set(token, { user: outcome.user, profile: outcome.profile, expires: outcome.expires });
  if (blockedByPasswordChange(req, outcome.profile)) {
    res.status(403).json({ error: PASSWORD_CHANGE_ERROR });
    return;
  }
  proceed(req, res, next, outcome.user, outcome.profile);
}
