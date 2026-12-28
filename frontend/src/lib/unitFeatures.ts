export const UNIT_FEATURES = [
  { key: 'tanker_flow', label: 'Tanker operations', description: 'Gate, weighment, QC, CIP, unloading, gate pass, tanker records (screens only)' },
  { key: 'bmc_portal', label: 'BMC reports & portal sync', description: 'BMC receipts, abstract, detailed, DMR loss, utilisation, portal sync' },
  { key: 'milk_ack_reports', label: 'Union reports', description: 'Milk Ack, DMR, Q & Q, procurement, reconciliation (screens only)' },
  { key: 'cc_transfers', label: 'Transfers to other dairies', description: 'Dispatch and acknowledgement' },
  { key: 'production', label: 'Production', description: 'Production chain, packing, stock, registers, day close' },
  { key: 'vehicle_trips', label: 'Marketing vehicles', description: 'Vehicle entry, weighment, loading, out, report' },
  { key: 'rs232_scale', label: 'RS232 weighbridge', description: 'Weighbridge connection' },
  { key: 'plant_agent', label: 'Plant agent & analyzer', description: 'Plant agent and analyzer files' },
  { key: 'analytics', label: 'Analytics', description: 'Admin and BMC analytics' },
] as const;

export type UnitFeatureKey = (typeof UNIT_FEATURES)[number]['key'];

export function normalizeUnitFeatures(raw: unknown): Record<UnitFeatureKey, boolean> {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(UNIT_FEATURES.map((f) => [f.key, obj[f.key] !== false])) as Record<UnitFeatureKey, boolean>;
}

/** First match wins, so the narrower paths come first. */
const FEATURE_PATHS: [RegExp, UnitFeatureKey][] = [
  [/^\/(gate|production|admin\/gate)\/vehicles(\/|$)/, 'vehicle_trips'],
  [/^\/production(\/|$)/, 'production'],
  [/^(\/admin)?\/(gate|qc|unloading)(\/|$)|^\/admin\/(tanker|tankers)(\/|$)/, 'tanker_flow'],
  [/^\/admin\/bmc-(abstract|detail|receipts|dmr|utilisation|profit-loss|report)$|^\/bmc\/(abstract|detail)$/, 'bmc_portal'],
  [/^\/admin\/(reports|milk-ack|dmr-report|qq-report|procurement-report)(\/|$)/, 'milk_ack_reports'],
  [/^\/admin\/transfers(\/|$)/, 'cc_transfers'],
  [/^\/admin\/rs232$/, 'rs232_scale'],
  [/^\/admin\/plant-agent$/, 'plant_agent'],
  [/^\/(admin|bmc)\/analytics$/, 'analytics'],
];

/** True when the screen belongs to a module that is switched off for the dairy. */
export function isScreenOff(path: string, features: Record<UnitFeatureKey, boolean> | undefined): boolean {
  const key = FEATURE_PATHS.find(([re]) => re.test(path))?.[1];
  return !!key && features?.[key] === false;
}
