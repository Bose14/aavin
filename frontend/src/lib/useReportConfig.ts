import { useCallback, useEffect, useState } from 'react';
import api from './api';

export interface ReportSetting { key: string; title: string; path: string; enabled: boolean }
interface ReportConfig { reports: ReportSetting[]; can_edit: boolean }

/** Which production reports this dairy shows (Unit Setup). Until it is loaded every report counts as on. */
export function useReportConfig(enabled = true) {
  const [cfg, setCfg] = useState<ReportConfig | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    try { setCfg((await api.get<ReportConfig>('/mfg/config/reports')).data); setError(false); } catch { setError(true); }
  }, []);
  useEffect(() => { if (enabled) void load(); }, [enabled, load]);
  const off = new Set((cfg?.reports ?? []).filter((r) => !r.enabled).map((r) => r.path));
  return { cfg, off, error, reload: load };
}
