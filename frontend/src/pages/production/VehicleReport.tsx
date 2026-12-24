import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload, formatNumber as n } from '../../lib/format';
import { ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';

interface MarketingRow { shift: 'DAY' | 'NIGHT'; vehicle_no: string; route: string; crates: number; crate_kg: number; empty_kg: number; load_kg: number; nett_kg: number; milk_kg: number; diff_kg: number; ticket_no: string; signed_by: string }
interface TankerRow { time: string; tanker_no: string; direction: string; milk_type: string; bmc: string; invoice_no: string; invoice_qty: number; load_kg: number; empty_kg: number; nett_kg: number; ticket_no: string; signed_by: string }
interface Report { date: string; title: string; marketing: MarketingRow[]; tankers: TankerRow[] }

const sum = <T,>(rows: ReadonlyArray<T>, f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);

/** Day report of vehicle weighments: marketing (sachet) vehicles by shift and the raw milk tankers weighed in, as the plant's weighment workbook. */
export default function VehicleReport() {
  const [date, setDate] = useState(getLocalTodayIso());
  const [rep, setRep] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setRep(null);
    try { setRep((await api.get<Report>('/vehicle-trips/report', { params: { date } })).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the report.')); }
  }, [date]);
  useEffect(() => { void load(); }, [load]);
  const download = async () => {
    setBusy(true); setError('');
    try { await triggerBlobDownload('/vehicle-trips/report/xlsx', { date }, `MKT_TANKER_VEHICLE_${date}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); } finally { setBusy(false); }
  };

  const mk = (shift: 'DAY' | 'NIGHT'): DataColumn<MarketingRow>[] => {
    const rows = (rep?.marketing ?? []).filter((m) => m.shift === shift);
    const col = (key: string, header: string, get: (m: MarketingRow) => number, dp = 0, total = true): DataColumn<MarketingRow> => ({ key, header, align: 'right', render: (m) => n(get(m), dp), sortValue: get, footerCell: total ? <strong>{n(sum(rows, get), dp)}</strong> : undefined });
    return [
      { key: 'veh', header: 'Vehicle no', render: (m) => m.vehicle_no, sortValue: (m) => m.vehicle_no, footerCell: <strong>Total</strong> },
      { key: 'route', header: 'Route name', render: (m) => m.route, sortValue: (m) => m.route },
      col('crates', 'No of crt', (m) => m.crates), col('crtwt', 'Crt. wt', (m) => m.crate_kg, 1), col('empty', 'Empty wt', (m) => m.empty_kg, 0, false), col('load', 'Load wt', (m) => m.load_kg, 0, false),
      col('nett', 'Nett wt', (m) => m.nett_kg, 0), col('milk', 'Milk qty wt-kg', (m) => m.milk_kg, 1), col('diff', 'Diff', (m) => m.diff_kg, 1),
      { key: 'tkt', header: 'Trip ID', render: (m) => m.ticket_no || '-' }, { key: 'sign', header: 'Name & sign', render: (m) => m.signed_by },
    ];
  };
  const tankerCols: DataColumn<TankerRow>[] = [
    { key: 'time', header: 'Time', render: (t) => t.time, sortValue: (t) => t.time },
    { key: 'tanker', header: 'Tanker no', render: (t) => t.tanker_no, sortValue: (t) => t.tanker_no, footerCell: <strong>Total</strong> },
    { key: 'rd', header: 'Rec/Dis', render: (t) => t.direction }, { key: 'type', header: 'Type of milk', render: (t) => t.milk_type },
    { key: 'bmc', header: 'BMC/CC', render: (t) => t.bmc, sortValue: (t) => t.bmc }, { key: 'inv', header: 'Invoice no', render: (t) => t.invoice_no },
    { key: 'iq', header: 'Invoice qty', align: 'right', render: (t) => n(t.invoice_qty), footerCell: <strong>{n(sum(rep?.tankers ?? [], (t) => t.invoice_qty))}</strong> },
    { key: 'load', header: 'Load wt', align: 'right', render: (t) => n(t.load_kg) }, { key: 'empty', header: 'Empty wt', align: 'right', render: (t) => (t.empty_kg ? n(t.empty_kg) : '-') },
    { key: 'nett', header: 'Nett wt', align: 'right', render: (t) => (t.nett_kg ? n(t.nett_kg) : '-'), footerCell: <strong>{n(sum(rep?.tankers ?? [], (t) => t.nett_kg))}</strong> },
    { key: 'tkt', header: 'Tkt no', render: (t) => t.ticket_no || '-' }, { key: 'sign', header: 'Name & sign', render: (t) => t.signed_by },
  ];
  const table = (title: string, node: React.ReactNode) => (<><h3 style={{ margin: '16px 0 6px', fontSize: '1rem' }}>{title}</h3>{node}</>);

  return (
    <Page>
      <PageHeader title="Vehicle Weighment Report" subtitle="The day's marketing (sachet) vehicles by shift and the raw milk tankers weighed in, as the plant's weighment workbook. Download gives the same two sheets in Excel.">
        <button className="btn btn-primary" disabled={busy || !rep} onClick={() => void download()}>{busy ? 'Preparing...' : 'Download Excel'}</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      {(['DAY', 'NIGHT'] as const).map((shift) => table(`Sachet milk - ${shift === 'DAY' ? 'Day shift (6 AM - 12 noon)' : 'Night shift (12:01 PM onwards)'}`, (
        <DataTable
          key={shift}
          filters={shift === 'DAY' ? [{ key: 'date', label: 'Date', type: 'date', value: date, onChange: (v) => v && setDate(v) }] : undefined}
          loading={!rep && !error} rows={(rep?.marketing ?? []).filter((m) => m.shift === shift)} columns={mk(shift)} getRowKey={(m) => `${m.vehicle_no}-${m.ticket_no}-${m.load_kg}`}
          searchable={false} paginate={false} dense showTotalsRow emptyMessage="No vehicle weighed in this shift."
        />
      )))}
      {table('Raw milk tankers weighed in', (
        <DataTable loading={!rep && !error} rows={rep?.tankers ?? []} columns={tankerCols} getRowKey={(t) => `${t.tanker_no}-${t.time}`} searchable={false} paginate={false} dense showTotalsRow emptyMessage="No tanker weighed in on this date." />
      ))}
    </Page>
  );
}
