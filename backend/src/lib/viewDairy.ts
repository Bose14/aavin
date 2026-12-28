import type { UserProfile } from '../types/express';

export const VIEW_HEADER = 'x-view-dairy';

export type ViewResult = { ok: true; profile: UserProfile } | { ok: false; status: number; error: string };

/**
 * A super admin looking into another dairy: the request is scoped to that dairy, as its admin, and may only read.
 * The header is ignored for everyone else, and by the /super routes (they act as the super admin).
 */
export function applyViewDairy(profile: UserProfile, header: string | undefined, method: string, baseUrl: string): ViewResult {
  if (!header || !profile.is_super_admin || baseUrl === '/super' || header === String(profile.dairy_unit_id)) return { ok: true, profile };
  if (!/^\d{1,12}$/.test(header)) return { ok: false, status: 400, error: 'Unknown dairy' };
  if (method !== 'GET' && method !== 'HEAD') {
    return { ok: false, status: 403, error: 'View only: you are looking at another dairy. Return to your own dairy to make changes.' };
  }
  return { ok: true, profile: { ...profile, dairy_unit_id: header, role: 'admin', team_code: 'ADMIN', bmc_id: null, sub_role: null } };
}
