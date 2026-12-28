/** What the super admin controls per dairy: pause, switched-off modules and a banner message. */
export const UNIT_FEATURE_KEYS = [
  'tanker_flow', 'bmc_portal', 'milk_ack_reports', 'cc_transfers', 'production',
  'vehicle_trips', 'rs232_scale', 'plant_agent', 'analytics',
] as const;

export type UnitFeatureKey = (typeof UNIT_FEATURE_KEYS)[number];

const asRecord = (raw: unknown) => (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

/** All features are on unless explicitly set to false. Unknown keys are dropped. */
export function normalizeUnitFeatures(raw: unknown): Record<UnitFeatureKey, boolean> {
  const obj = asRecord(raw);
  return Object.fromEntries(UNIT_FEATURE_KEYS.map((k) => [k, obj[k] !== false])) as Record<UnitFeatureKey, boolean>;
}

export function pausedMessage(reason: string | null | undefined): string {
  return reason ? `Your dairy unit is currently paused: ${reason}` : 'Your dairy unit is currently paused by Azhizen Super Admin.';
}

const note = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : null);

/** A time in the future as ISO text, else null. */
const futureTime = (v: unknown, now: Date) => (typeof v === 'string' && Date.parse(v) > now.getTime() ? new Date(v).toISOString() : null);

export interface UnitState { is_active?: boolean | null; paused_until?: string | null; announcement?: string | null; announcement_until?: string | null }

/** Paused, unless the pause had an end time that has passed. */
export const isPaused = (u: UnitState, now = new Date()) => u.is_active === false && !(u.paused_until && Date.parse(u.paused_until) <= now.getTime());

/** The banner to show now; null once it has expired. */
export const liveAnnouncement = (u: UnitState, now = new Date()) => (u.announcement && !(u.announcement_until && Date.parse(u.announcement_until) <= now.getTime()) ? u.announcement : null);

/** A portal union code: letters and digits, upper case; '' clears it, undefined when not a usable code. */
export function unionCode(v: unknown): string | null | undefined {
  if (typeof v !== 'string') return undefined;
  const code = v.trim().toUpperCase();
  if (!code) return null;
  return /^[A-Z0-9]{2,10}$/.test(code) ? code : undefined;
}

/**
 * The columns to change for a pause/resume, feature, announcement or portal request; null when it asks for nothing.
 * `v2` says the timed-pause and portal columns exist (their migration has run).
 */
export function unitControlPatch(body: unknown, currentFeatures: unknown, now = new Date(), v2 = true) {
  const b = asRecord(body);
  const patch: Record<string, unknown> = {};
  if (typeof b.is_active === 'boolean') {
    patch.is_active = b.is_active;
    patch.paused_at = b.is_active ? null : now.toISOString();
    patch.paused_reason = b.is_active ? null : note(b.paused_reason);
    if (v2) patch.paused_until = b.is_active ? null : futureTime(b.paused_until, now);
  }
  if (b.features && typeof b.features === 'object') patch.features = normalizeUnitFeatures({ ...asRecord(currentFeatures), ...asRecord(b.features) });
  if (b.announcement !== undefined) {
    patch.announcement = note(b.announcement);
    if (v2) patch.announcement_until = patch.announcement ? futureTime(b.announcement_until, now) : null;
  }
  const code = v2 ? unionCode(b.portal_union_code) : undefined;
  if (code !== undefined) patch.portal_union_code = code;
  if (Object.keys(patch).length === 0) return null;
  const action = typeof b.is_active === 'boolean' ? (b.is_active ? 'resume' : 'pause') : patch.features ? 'features' : patch.announcement !== undefined ? 'announcement' : 'portal';
  return { patch, action };
}
