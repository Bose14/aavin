import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';
import { ErrorBanner } from '../../components/UiPrimitives';
import { Page, PageHeader } from '../../components/PageLayout';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';

interface Row {
  id: number; bmc_id: number | null; bmc_code: string; bmc_name: string; shift: 'M' | 'E'; society_code: string; society_name: string;
  cans: number; litres: number; fat: number; snf: number; kg_fat: number; kg_snf: number;
}
interface BmcOption { id: string; name: string }

const nf = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 0 });
const lt = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kg = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (k: number, litres: number) => (litres > 0 ? ((k / litres) * 100).toFixed(2) : '0.00');

/** Milk collected from each collection society on a day, per BMC and shift (cans, litres, fat, SNF). */
export default function BmcDetailReport() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [date, setDate] = useState(getLocalTodayIso());
  const [bmcId, setBmcId] = useState('');
  const [shift, setShift] = useState('');
  const [bmcs, setBmcs] = useState<BmcOption[]>([]);
  const [union, setUnion] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await api.get<{ union: string; rows: Row[] }>('/portal-sync/detail', { params: { date, bmc_id: bmcId || undefined, shift: shift || undefined } });
      setRows(r.data.rows);
      setUnion(r.data.union);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the report.'));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [date, bmcId, shift]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (isAdmin) api.get<BmcOption[]>('/bmcs').then((r) => setBmcs(r.data)).catch(() => undefined);
  }, [isAdmin]);

  const t = useMemo(() => rows.reduce((a, r) => ({ cans: a.cans + r.cans, litres: a.litres + r.litres, kg_fat: a.kg_fat + r.kg_fat, kg_snf: a.kg_snf + r.kg_snf }), { cans: 0, litres: 0, kg_fat: 0, kg_snf: 0 }), [rows]);
  const columns: DataColumn<Row>[] = [
    { key: 'bmc', header: 'BMC', sortValue: (r) => r.bmc_name, searchValue: (r) => `${r.bmc_name} ${r.bmc_code} ${r.society_name} ${r.society_code}`, render: (r) => r.bmc_name, footerCell: <strong>Net Total</strong> },
    { key: 'shift', header: 'Shift', sortValue: (r) => r.shift, render: (r) => (r.shift === 'M' ? 'Morning' : 'Evening') },
    { key: 'scode', header: 'Society code', sortValue: (r) => r.society_code, render: (r) => r.society_code },
    { key: 'society', header: 'Society', sortValue: (r) => r.society_name, render: (r) => r.society_name },
    { key: 'cans', header: 'Cans', align: 'right', sortValue: (r) => r.cans, render: (r) => nf(r.cans), footerCell: <strong>{nf(t.cans)}</strong> },
    { key: 'litres', header: 'Litres', align: 'right', sortValue: (r) => r.litres, render: (r) => lt(r.litres), footerCell: <strong>{lt(t.litres)}</strong> },
    { key: 'fat', header: 'Fat %', align: 'right', sortValue: (r) => r.fat, render: (r) => r.fat.toFixed(2), footerCell: <strong>{pct(t.kg_fat, t.litres)}</strong> },
    { key: 'snf', header: 'SNF %', align: 'right', sortValue: (r) => r.snf, render: (r) => r.snf.toFixed(2), footerCell: <strong>{pct(t.kg_snf, t.litres)}</strong> },
    { key: 'kgf', header: 'Fat (kg)', align: 'right', sortValue: (r) => r.kg_fat, render: (r) => kg(r.kg_fat), footerCell: <strong>{kg(t.kg_fat)}</strong> },
    { key: 'kgs', header: 'SNF (kg)', align: 'right', sortValue: (r) => r.kg_snf, render: (r) => kg(r.kg_snf), footerCell: <strong>{kg(t.kg_snf)}</strong> },
  ];

  return (
    <Page>
      <PageHeader title="BMC Detail Report" subtitle="Milk collected from each collection society, per BMC and shift: cans, litres, fat % and SNF %. The footer fat and SNF are weighted by litres." />
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      <DataTable<Row>
        rows={rows}
        columns={columns}
        getRowKey={(r) => String(r.id)}
        loading={loading}
        searchPlaceholder="Search BMC or society…"
        pageSize={50}
        showTotalsRow
        emptyMessage="No records found for selected date."
        filters={[
          { key: 'union', label: 'Select Union', type: 'select', value: 'u', onChange: () => undefined, options: [{ value: 'u', label: union || profile?.dairy_units?.name || '' }], disabled: true },
          ...(isAdmin ? [{
            key: 'bmc', label: 'Select BMC', type: 'select' as const, value: bmcId, onChange: setBmcId,
            options: [{ value: '', label: '-- All --' }, ...bmcs.map((b) => ({ value: String(b.id), label: b.name }))],
          }] : []),
          { key: 'shift', label: 'Shift', type: 'select', value: shift, onChange: setShift, options: [{ value: '', label: 'Morning and Evening' }, { value: 'M', label: 'Morning' }, { value: 'E', label: 'Evening' }] },
          { key: 'date', label: 'Select Date', type: 'date', value: date, max: getLocalTodayIso(), onChange: (v) => v && setDate(v) },
        ]}
      />
    </Page>
  );
}
