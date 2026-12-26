import { Navigate } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useReportConfig } from '../lib/useReportConfig';

/** A report page the dairy switched off in Unit Setup is not opened; the person goes to Unit Setup's report list instead. */
export default function ReportGate({ path, children }: { path: string; children: ReactNode }) {
  const { off } = useReportConfig();
  if (off.has(path)) return <Navigate to="/production/unit-setup" replace />;
  return <>{children}</>;
}
