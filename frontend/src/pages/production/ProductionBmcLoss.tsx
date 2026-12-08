import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import { useTranslation } from '../../context/LanguageContext';

interface Row {
  code: number | null; name: string; kind: string; loads: number; not_acked: number;
  inv_qty: number; inv_fat_kg: number; inv_snf_kg: number; ack_qty: number; ack_fat_kg: number; ack_snf_kg: number;
  diff_qty: number; diff_fat_kg: number; diff_snf_kg: number; diff_qty_pct: number | null; diff_fat_pct: number | null; diff_snf_pct: number | null;
}

const f = (v: number | null, dp = 0) => (v == null ? '' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
const diffColor = (v: number | null) => (v == null || v === 0 ? undefined : v < 0 ? '#b91c1c' : '#15803d');

/** Audit formats 8 and 9: per BMC over a period, milk sent against milk acknowledged and the loss as a percentage. */
export default function ProductionBmcLoss() {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const today = getLocalTodayIso();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [data, setData] = useState<{ rows: Row[]; total: Row } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get<{ rows: Row[]; total: Row }>('/production/reports/bmc-loss', { params: { from, to } });
      setData(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the report.'));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [from, to]);
  useEffect(() => { void load(); }, [load]);

  const download = async () => {
    setBusy(true);
    setError('');
    try {
      await triggerBlobDownload('/production/reports/bmc-loss/xlsx', { from, to }, `BMC_wise_Receipt_and_Loss_${from}_to_${to}.xlsx`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    } finally {
      setBusy(false);
    }
  };
  const t = data?.total;
  const diff = (get: (r: Row) => number, dp: number): DataColumn<Row>['render'] => (r) => <span style={{ color: diffColor(get(r)) }}>{f(get(r), dp)}</span>;
  const num = (key: string, header: string, get: (r: Row) => number | null, dp: number, extra?: Partial<DataColumn<Row>>): DataColumn<Row> => ({
    key, header, align: 'right', render: (r) => f(get(r), dp), sortValue: (r) => get(r) ?? 0, footerCell: t ? f(get(t), dp) : undefined, ...extra,
  });
  const columns: DataColumn<Row>[] = [
    { key: 'code', header: 'Code', render: (r) => r.code ?? '', sortValue: (r) => r.code ?? 0, searchValue: (r) => String(r.code ?? ''), footerCell: <strong>{t?.name ?? ''}</strong> },
    { key: 'name', header: 'BMC / CC', render: (r) => r.name, sortValue: (r) => r.name, searchValue: (r) => r.name },
    num('loads', 'Loads', (r) => r.loads, 0),
    num('not_acked', 'Not ack.', (r) => r.not_acked, 0, { render: (r) => <span style={{ color: r.not_acked ? '#b45309' : undefined }}>{r.not_acked || ''}</span> }),
    num('inv_qty', 'Qty (L)', (r) => r.inv_qty, 0),
    num('inv_fat_kg', 'Fat kg', (r) => r.inv_fat_kg, 1),
    num('inv_snf_kg', 'SNF kg', (r) => r.inv_snf_kg, 1),
    num('ack_qty', 'Qty (L)', (r) => r.ack_qty, 0),
    num('ack_fat_kg', 'Fat kg', (r) => r.ack_fat_kg, 1),
    num('ack_snf_kg', 'SNF kg', (r) => r.ack_snf_kg, 1),
    num('diff_qty', 'Qty (L)', (r) => r.diff_qty, 1, { render: diff((r) => r.diff_qty, 1) }),
    num('diff_fat_kg', 'Fat kg', (r) => r.diff_fat_kg, 1, { render: diff((r) => r.diff_fat_kg, 1) }),
    num('diff_snf_kg', 'SNF kg', (r) => r.diff_snf_kg, 1, { render: diff((r) => r.diff_snf_kg, 1) }),
    num('diff_qty_pct', 'Qty', (r) => r.diff_qty_pct, 2),
    num('diff_fat_pct', 'Fat', (r) => r.diff_fat_pct, 2),
    num('diff_snf_pct', 'SNF', (r) => r.diff_snf_pct, 2),
  ];

  return (
    <Page>
      <PageHeader title={ta ? 'பி.எம்.சி வாரியான வரவு & இழப்பு' : 'BMC-wise Receipt and Loss'} subtitle={ta ? 'ஒவ்வொரு பி.எம்.சி-க்கும் அனுப்பப்பட்ட பால் vs ஒப்புக்கொள்ளப்பட்ட பால் மற்றும் இழப்பு சதவீதம்.' : 'For each BMC: milk sent on its invoices against milk acknowledged, with the loss in litres, fat and SNF and as a percentage. Only acknowledged loads count towards the difference.'} />
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      <DataTable
        rows={data?.rows ?? []}
        columns={columns}
        getRowKey={(r) => `${r.code}-${r.name}`}
        loading={loading}
        paginate={false}
        dense
        showTotalsRow
        headerGroups={[{ label: '', span: 4 }, { label: 'Sent (invoice)', span: 3 }, { label: 'Received (acknowledged)', span: 3 }, { label: 'Difference', span: 3 }, { label: 'Difference %', span: 3 }]}
        emptyMessage={ta ? 'இந்த காலத்தில் டேங்கர் சுமைகள் இல்லை.' : 'No tanker loads in this period.'}
        filters={[
          { key: 'from', label: ta ? 'தொடக்கம்' : 'From', type: 'date', value: from, max: to, onChange: (v) => v && setFrom(v) },
          { key: 'to', label: ta ? 'முடிவு' : 'To', type: 'date', value: to, min: from, max: today, onChange: (v) => v && setTo(v) },
        ]}
        filterActions={<button type="button" className="rp-pdf" disabled={busy} onClick={() => void download()}>{busy ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'Excel பதிவிறக்கம்' : 'Download Excel')}</button>}
      />
    </Page>
  );
}
