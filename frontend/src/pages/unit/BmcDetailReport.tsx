import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { Page, PageHeader } from '../../components/PageLayout';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { useTranslation } from '../../context/LanguageContext';

interface Row {
  id: number; bmc_id: number | null; bmc_code: string; code: string; bmc_name: string; shift: 'M' | 'E'; society_code: string; society_name: string;
  cans: number; litres: number; fat: number; snf: number; kg_fat: number; kg_snf: number;
}
interface BmcOption { id: string; name: string; bmc_code?: string | null; code_no?: number | null }

const nf = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 0 });
const lt = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (k: number, litres: number) => (litres > 0 ? ((k / litres) * 100).toFixed(2) : '0.00');

/** Detailed BMC Report: milk collected from each cluster (collection society) on a day, per BMC and shift. */
export default function BmcDetailReport() {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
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
    { key: 'bmc', header: 'BMC', sortValue: (r) => r.bmc_name, searchValue: (r) => `${r.bmc_name} ${r.code} ${r.bmc_code} ${r.society_name}`, render: (r) => `${r.bmc_name} (${r.code})`, footerCell: <strong>Net Total</strong> },
    { key: 'shift', header: 'Shift', align: 'center', sortValue: (r) => r.shift, render: (r) => <StatusBadge tone={r.shift === 'M' ? 'green' : 'amber'}>{r.shift === 'M' ? 'Morning' : 'Evening'}</StatusBadge> },
    { key: 'society', header: 'Cluster', sortValue: (r) => r.society_name, render: (r) => r.society_name },
    { key: 'cans', header: 'Cans', align: 'right', sortValue: (r) => r.cans, render: (r) => nf(r.cans), footerCell: <strong>{nf(t.cans)}</strong> },
    { key: 'litres', header: 'Litres', align: 'right', sortValue: (r) => r.litres, render: (r) => lt(r.litres), footerCell: <strong>{lt(t.litres)}</strong> },
    { key: 'fat', header: 'Fat %', align: 'right', sortValue: (r) => r.fat, render: (r) => r.fat.toFixed(2), footerCell: <strong>{pct(t.kg_fat, t.litres)}</strong> },
    { key: 'snf', header: 'SNF %', align: 'right', sortValue: (r) => r.snf, render: (r) => r.snf.toFixed(2), footerCell: <strong>{pct(t.kg_snf, t.litres)}</strong> },
    { key: 'kgf', header: 'Lt Fat', align: 'right', sortValue: (r) => r.kg_fat, render: (r) => lt(r.kg_fat), footerCell: <strong>{lt(t.kg_fat)}</strong> },
    { key: 'kgs', header: 'Lt SNF', align: 'right', sortValue: (r) => r.kg_snf, render: (r) => lt(r.kg_snf), footerCell: <strong>{lt(t.kg_snf)}</strong> },
  ];

  return (
    <Page>
      <PageHeader title={ta ? 'விரிவான பி.எம்.சி அறிக்கை' : 'Detailed BMC Report'} subtitle={ta ? 'ஒவ்வொரு பி.எம்.சி மற்றும் வேளை வாரியாக சங்கங்களிலிருந்து சேகரிக்கப்பட்ட பால்.' : 'Milk collected from each cluster, per BMC and shift. The footer fat % and SNF % are weighted by litres.'} />
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      <DataTable<Row>
        rows={rows}
        columns={columns}
        getRowKey={(r) => String(r.id)}
        loading={loading}
        searchPlaceholder={ta ? 'பி.எம்.சி அல்லது சங்கம் தேடு…' : 'Search BMC or cluster…'}
        pageSize={100}
        pageSizeOptions={[50, 100, 200]}
        showTotalsRow
        emptyMessage={ta ? 'தேர்ந்தெடுக்கப்பட்ட தேதிக்கு பதிவுகள் இல்லை.' : 'No records found for selected date.'}
        filters={[
          { key: 'union', label: ta ? 'ஒன்றியம் தேர்வு' : 'Select Union', type: 'select', value: 'u', onChange: () => undefined, options: [{ value: 'u', label: union || profile?.dairy_units?.name || '' }], disabled: true },
          ...(isAdmin ? [{
            key: 'bmc', label: ta ? 'பி.எம்.சி தேர்வு' : 'Select BMC', type: 'select' as const, value: bmcId, onChange: setBmcId,
            options: [{ value: '', label: ta ? '-- அனைத்தும் --' : '-- All --' }, ...bmcs.filter((b) => b.code_no != null).map((b) => ({ value: String(b.id), label: `${b.name} (${b.bmc_code})` }))],
          }] : []),
          { key: 'shift', label: ta ? 'வேளை' : 'Shift', type: 'select', value: shift, onChange: setShift, options: [{ value: '', label: ta ? 'காலை மற்றும் மாலை' : 'Morning and Evening' }, { value: 'M', label: ta ? 'காலை' : 'Morning' }, { value: 'E', label: ta ? 'மாலை' : 'Evening' }] },
          { key: 'date', label: ta ? 'தேதி தேர்வு' : 'Select Date', type: 'date', value: date, max: getLocalTodayIso(), onChange: (v) => v && setDate(v) },
        ]}
      />
    </Page>
  );
}
