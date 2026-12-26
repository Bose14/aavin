import { useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { getLocalTodayIso, triggerBlobDownload, formatNumber as n } from '../lib/format';
import { ErrorBanner } from './UiPrimitives';
import { DataTable } from './DataTable';
import type { DataColumn } from './DataTable';

interface Row { key: string; particulars: string; kind: 'product' | 'line' | 'total'; amount: { qty: number; fat: number; snf: number } | null }

/** Receipt and disposal statement of every product for a month, a year or any period up to a year. */
export function PeriodStatementView({ period }: { period?: { from: string; to: string } } = {}) {
  const [ownFrom, setFrom] = useState(`${getLocalTodayIso().slice(0, 8)}01`);
  const [ownTo, setTo] = useState(getLocalTodayIso());
  // a period given by the page (the audit's financial year) replaces the date filters
  const from = period?.from ?? ownFrom;
  const to = period?.to ?? ownTo;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setRows(null); setError('');
    api.get<{ rows: Row[] }>('/mfg/period-statement', { params: { from, to } })
      .then((r) => { if (live) setRows(r.data.rows); })
      .catch((err) => { if (live) setError(getApiErrorMessage(err, 'Could not load the statement.')); });
    return () => { live = false; };
  }, [from, to]);
  const download = async () => {
    setBusy(true); setError('');
    try { await triggerBlobDownload('/mfg/period-statement/xlsx', { from, to }, `Statement_${from}_${to}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); } finally { setBusy(false); }
  };

  const num = (key: 'qty' | 'fat' | 'snf', header: string): DataColumn<Row> => ({
    key, header, align: 'right', render: (r) => (r.amount ? (r.kind === 'total' ? <strong>{n(r.amount[key], 2)}</strong> : n(r.amount[key], 2)) : ''),
  });
  const columns: DataColumn<Row>[] = [
    { key: 'particulars', header: 'Particulars', render: (r) => (r.kind === 'line' ? r.particulars : <strong>{r.particulars}</strong>) },
    num('qty', 'Quantity'), num('fat', 'Fat KG'), num('snf', 'SNF KG'),
  ];

  return (
    <>
      {error && <ErrorBanner message={error} />}
      <DataTable
        rows={rows ?? []} columns={columns} getRowKey={(r) => r.key} loading={!rows && !error}
        searchable={false} paginate={false} dense emptyMessage="No stock or movement in this period."
        filters={period ? undefined : [
          { key: 'from', label: 'From', type: 'date', value: from, onChange: (v) => v && setFrom(v) },
          { key: 'to', label: 'To', type: 'date', value: to, onChange: (v) => v && setTo(v) },
        ]}
        filterActions={<button className="btn btn-primary" disabled={busy || !rows} onClick={() => void download()}>{busy ? 'Preparing...' : 'Download Excel'}</button>}
      />
    </>
  );
}
