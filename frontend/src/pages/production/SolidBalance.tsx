import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload, formatNumber as n, isShort } from '../../lib/format';
import { ErrorBanner, StatusBadge, Loss } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';

interface Line { section: string; label: string; l: number; kg: number; fat_pct: number; snf_pct: number; sg: number | null; kg_fat: number; kg_snf: number }
interface Report {
  closed: boolean; arrivals: Line[]; disposals: Line[]; arrival_total: Line; disposal_total: Line;
  loss_fat: number; loss_snf: number; loss_fat_pct: number; loss_snf_pct: number; norm_pct: number;
}

/** The day's milk solid balance, as the plant's TS sheet: arrivals against disposals, with the loss or gain. */
export default function SolidBalance() {
  const [date, setDate] = useState(getLocalTodayIso());
  const [rep, setRep] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setRep(null);
    try { setRep((await api.get<Report>('/mfg/solid-balance', { params: { date } })).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the report.')); }
  }, [date]);
  useEffect(() => { void load(); }, [load]);
  const download = async () => {
    setBusy(true); setError('');
    try { await triggerBlobDownload('/mfg/solid-balance/xlsx', { date }, `Solid_Balance_${date}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); } finally { setBusy(false); }
  };

  const columns = (total: Line | undefined): DataColumn<Line>[] => {
    const col = (key: string, header: string, get: (x: Line) => number | null, dp: number, sum = true): DataColumn<Line> => ({
      key, header, align: 'right', render: (x) => (get(x) == null ? '-' : n(get(x) as number, dp)),
      footerCell: sum && total ? <strong>{n(get(total) as number, dp)}</strong> : undefined,
    });
    return [
      { key: 'section', header: 'Head', render: (x) => x.section },
      { key: 'label', header: 'Particulars', render: (x) => x.label, footerCell: <strong>G. Total</strong> },
      col('l', 'Lit', (x) => x.l, 0), col('kg', 'KG', (x) => x.kg, 0), col('fat', 'Fat %', (x) => x.fat_pct, 2, false), col('snf', 'SNF %', (x) => x.snf_pct, 2, false),
      col('sg', 'Sp. Gr', (x) => x.sg, 4, false), col('kgfat', 'Kg Fat', (x) => x.kg_fat, 1), col('kgsnf', 'Kg SNF', (x) => x.kg_snf, 1),
    ];
  };
  const side = (title: string, rows: Line[] | undefined, total: Line | undefined, withDate: boolean) => (
    <>
      <h3 style={{ margin: '16px 0 6px', fontSize: '1rem' }}>{title}</h3>
      <DataTable
        rows={rows ?? []} columns={columns(total)} getRowKey={(x) => `${x.section}-${x.label}`} loading={!rep && !error}
        searchable={false} paginate={false} dense showTotalsRow emptyMessage="No entries on this date."
        filters={withDate ? [{ key: 'date', label: 'Date', type: 'date', value: date, onChange: (v) => v && setDate(v) }] : undefined}
      />
    </>
  );

  return (
    <Page>
      <PageHeader title="Solid Balance" subtitle="Opening stock and receipts against despatch, sales, other disposals and closing stock, with fat and SNF. The difference is the loss or gain.">
        {rep && <StatusBadge tone={rep.closed ? 'green' : 'amber'}>{rep.closed ? 'day closed' : 'day open'}</StatusBadge>}
        <button className="btn btn-primary" disabled={busy || !rep} onClick={() => void download()}>{busy ? 'Preparing...' : 'Download Excel'}</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      {side('Arrival', rep?.arrivals, rep?.arrival_total, true)}
      {side('Disposal', rep?.disposals, rep?.disposal_total, false)}
      {rep && (
        <div className="card" style={{ padding: 12, marginTop: 16 }}>
          <strong>Loss / gain:</strong> fat <Loss on={isShort(rep.loss_fat)}>{n(rep.loss_fat, 2)} KG ({n(rep.loss_fat_pct, 2)}%)</Loss>, SNF <Loss on={isShort(rep.loss_snf)}>{n(rep.loss_snf, 2)} KG ({n(rep.loss_snf_pct, 2)}%)</Loss>.
          {' '}CMPDD loss norm: {n(rep.norm_pct, 2)}%.
        </div>
      )}
    </Page>
  );
}
