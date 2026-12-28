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

/** The columns to change for a pause/resume, feature or announcement request; null when it asks for nothing. */
export function unitControlPatch(body: unknown, currentFeatures: unknown, now = new Date()) {
  const b = asRecord(body);
  const patch: Record<string, unknown> = {};
  if (typeof b.is_active === 'boolean') {
    patch.is_active = b.is_active;
    patch.paused_at = b.is_active ? null : now.toISOString();
    patch.paused_reason = b.is_active ? null : note(b.paused_reason);
  }
  if (b.features && typeof b.features === 'object') patch.features = normalizeUnitFeatures({ ...asRecord(currentFeatures), ...asRecord(b.features) });
  if (b.announcement !== undefined) patch.announcement = note(b.announcement);
  if (Object.keys(patch).length === 0) return null;
  const action = typeof b.is_active === 'boolean' ? (b.is_active ? 'resume' : 'pause') : patch.features ? 'features' : 'announcement';
  return { patch, action };
}
