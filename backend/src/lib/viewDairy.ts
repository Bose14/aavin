import type { UserProfile } from '../types/express';

export const VIEW_HEADER = 'x-view-dairy';

export type ViewResult = { ok: true; profile: UserProfile } | { ok: false; status: number; error: string };

/** The only changes a super admin's login may make outside /super: its own account. */
const OWN_ACCOUNT = new Set(['POST /users/complete-password-change', 'PATCH /users/me/profile']);

/**
 * A super admin oversees the dairies and runs none of them: outside /super every dairy, including the one the
 * account is stored under, is read only. The header chooses which dairy is read; it is ignored for everyone else.
 */
export function applyViewDairy(profile: UserProfile, header: string | undefined, method: string, baseUrl: string, path = ''): ViewResult {
  if (!profile.is_super_admin || baseUrl === '/super') return { ok: true, profile };
  if (header && !/^\d{1,12}$/.test(header)) return { ok: false, status: 400, error: 'Unknown dairy' };
  if (method !== 'GET' && method !== 'HEAD' && !OWN_ACCOUNT.has(`${method} ${baseUrl}${path}`)) {
    return { ok: false, status: 403, error: 'View only: the super admin does not change a dairy\'s data.' };
  }
  if (!header || header === String(profile.dairy_unit_id)) return { ok: true, profile };
  return { ok: true, profile: { ...profile, dairy_unit_id: header, role: 'admin', team_code: 'ADMIN', bmc_id: null, sub_role: null } };
}
