export type UnitFeatureKey =
  | 'tanker_flow'
  | 'bmc_portal'
  | 'milk_ack_reports'
  | 'cc_transfers'
  | 'production'
  | 'vehicle_trips'
  | 'rs232_scale'
  | 'plant_agent'
  | 'analytics';

export interface UnitFeatureDef {
  key: UnitFeatureKey;
  label: string;
  description: string;
}

export const UNIT_FEATURES: readonly UnitFeatureDef[] = [
  { key: 'tanker_flow', label: 'Tanker Operations', description: 'Gate Entry, Gross/Tare Weighment, QC, CIP, Unloading, Gate Pass & Tanker Records' },
  { key: 'bmc_portal', label: 'BMC & Portal Reports', description: 'BMC Receipts, BMC Abstract, Detailed BMC Report & Portal Sync' },
  { key: 'milk_ack_reports', label: 'Union Reports', description: 'Tanker Milk Ack, DMR, Milk ACK (Analytical), Reconciliation, Procurement & QQ Reports' },
  { key: 'cc_transfers', label: 'Other Dairy Transfers', description: 'CC-to-CC & Direct Dispatch / Acknowledgement' },
  { key: 'production', label: 'Production', description: 'Operations, Production Chain, Packing, Separation, Stock, Solid Balance, Day Close & Registers' },
  { key: 'vehicle_trips', label: 'Marketing Vehicle Trips', description: 'Vehicle Entry, Weighment, Loading/Receiving, Out & Weighment Report' },
  { key: 'rs232_scale', label: 'RS232 Weighbridge', description: 'Serial port weighbridge scale integration' },
  { key: 'plant_agent', label: 'Plant Agent & Analyzer', description: 'Plant Agent & Auto-QC Analyzer integration' },
  { key: 'analytics', label: 'Analytics', description: 'Admin & BMC Analytics dashboards' },
];

/** All features default to enabled unless explicitly set to false. */
export function normalizeUnitFeatures(raw: unknown): Record<UnitFeatureKey, boolean> {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = {} as Record<UnitFeatureKey, boolean>;
  for (const f of UNIT_FEATURES) {
    out[f.key] = obj[f.key] !== false;
  }
  return out;
}

export function isFeatureEnabled(features: Record<string, boolean> | null | undefined, key: UnitFeatureKey): boolean {
  return !features || features[key] !== false;
}
