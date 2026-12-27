import { supabase } from '../supabase';
import { MfgError, audit } from './mfgStore';

/**
 * Production reports a dairy unit can show or hide (Unit Setup). Every report is on until the unit switches it off.
 * `path` is the screen, `api` the first part of its API route under /mfg (or the full route when it is elsewhere).
 */
export const REPORTS = [
  { key: 'solid_balance', title: 'Solid Balance', path: '/production/solid-balance', api: '/solid-balance' },
  { key: 'milk_rec', title: 'Milk Disposal Account', path: '/production/milk-rec', api: '/milk-rec' },
  { key: 'stmt', title: 'STMT Report', path: '/production/stmt', api: '/stmt' },
  { key: 'stg', title: 'STG Report', path: '/production/stg', api: '/stg' },
  { key: 'ts', title: 'TS Report', path: '/production/ts', api: '/ts' },
  { key: 'model_ts', title: 'Model TS', path: '/production/model-ts', api: '/model-ts' },
  { key: 'prep_report', title: 'Preparation Chart Report', path: '/production/prep-report', api: '/prep-report' },
  { key: 'sep_act', title: 'Separation ACT', path: '/production/sep-act', api: '/sep-act' },
  { key: 'solids', title: 'Total Solids Summary', path: '/production/solids', api: '/solids' },
  { key: 'audit', title: 'Audit Reports', path: '/production/audit', api: '/audit' },
  { key: 'vehicle_report', title: 'Vehicle Weighment Report', path: '/production/vehicles/report', api: '/vehicle-trips/report' },
] as const;
export type ReportKey = (typeof REPORTS)[number]['key'];

export const isReportKey = (k: string): k is ReportKey => REPORTS.some((r) => r.key === k);

/** Report keys the unit has switched off. */
export async function offReports(unit: string): Promise<Set<string>> {
  const { data, error } = await supabase.from('mfg_unit_reports').select('report_key').eq('dairy_unit_id', unit).eq('enabled', false);
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((r) => String(r.report_key)));
}

export async function listReportConfig(unit: string) {
  const off = await offReports(unit);
  return REPORTS.map((r) => ({ key: r.key, title: r.title, path: r.path, enabled: !off.has(r.key) }));
}

/** Admin and the production head (supervisor) may change the setup; the rest of production only sees it. */
export const canConfigure = (p: { role: string; sub_role: string | null }) => p.role === 'admin' || (p.role === 'production' && p.sub_role === 'supervisor');

export async function setReportEnabled(unit: string, userId: string, userName: string, key: string, enabled: unknown) {
  if (!isReportKey(key)) throw new MfgError('Unknown report', 404);
  if (typeof enabled !== 'boolean') throw new MfgError('Say whether the report is on or off.');
  const { error } = await supabase.from('mfg_unit_reports').upsert({ dairy_unit_id: unit, report_key: key, enabled, updated_by: userName, updated_at: new Date().toISOString() }, { onConflict: 'dairy_unit_id,report_key' });
  if (error) throw new Error(error.message);
  await audit(unit, 'unit_setup', 0, enabled ? 'report_on' : 'report_off', null, enabled ? 'on' : 'off', userId, userName, { report: key });
  return { key, enabled };
}

/** Stops a request for a report this unit has switched off. */
export async function assertReportOn(unit: string, key: ReportKey) {
  if ((await offReports(unit)).has(key)) throw new MfgError('This report is switched off for your dairy (Unit Setup).', 403);
}
