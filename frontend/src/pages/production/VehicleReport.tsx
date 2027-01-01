import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getShiftDateIso, triggerBlobDownload, formatNumber as n } from '../../lib/format';
import { ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';

interface MarketingRow { vehicle_no: string; route: string; crates: number; crate_kg: number; empty_kg: number; load_kg: number; nett_kg: number; milk_kg: number; diff_kg: number; ticket_no: string; signed_by: string }
interface Report { date: string; title: string; marketing: MarketingRow[] }

const sum = <T,>(rows: ReadonlyArray<T>, f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);

/** Day report of the marketing (sachet) vehicle weighments of one shift (6 AM to 6 AM), as the plant's weighment sheet. Tankers are in Plant Operations. */
export default function VehicleReport() {
  const [date, setDate] = useState(getShiftDateIso());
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
    try { await triggerBlobDownload('/vehicle-trips/report/xlsx', { date }, `MKT_VEHICLE_${date}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); } finally { setBusy(false); }
  };

  const rows = rep?.marketing ?? [];
  const col = (key: string, header: string, get: (m: MarketingRow) => number, dp = 0, total = true): DataColumn<MarketingRow> => ({ key, header, align: 'right', render: (m) => n(get(m), dp), sortValue: get, footerCell: total ? <strong>{n(sum(rows, get), dp)}</strong> : undefined });
  const columns: DataColumn<MarketingRow>[] = [
    { key: 'veh', header: 'Vehicle no', render: (m) => m.vehicle_no, sortValue: (m) => m.vehicle_no, footerCell: <strong>Total</strong> },
    { key: 'route', header: 'Route name', render: (m) => m.route, sortValue: (m) => m.route },
    col('crates', 'No of crt', (m) => m.crates), col('crtwt', 'Crt. wt', (m) => m.crate_kg, 1), col('empty', 'Empty wt', (m) => m.empty_kg, 0, false), col('load', 'Load wt', (m) => m.load_kg, 0, false),
    col('nett', 'Nett wt', (m) => m.nett_kg, 0), col('milk', 'Milk qty wt-kg', (m) => m.milk_kg, 1), col('diff', 'Diff', (m) => m.diff_kg, 1),
    { key: 'tkt', header: 'Trip ID', render: (m) => m.ticket_no || '-' }, { key: 'sign', header: 'Name & sign', render: (m) => m.signed_by },
  ];

  return (
    <Page>
      <PageHeader title="Vehicle Weighment Report" subtitle="The marketing (sachet) vehicles of one shift, 6 AM to 6 AM the next day, as the plant's weighment sheet. Download gives the same sheet in Excel.">
        <button className="btn btn-primary" disabled={busy || !rep} onClick={() => void download()}>{busy ? 'Preparing...' : 'Download Excel'}</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <DataTable
        filters={[{ key: 'date', label: 'Shift date (6 AM - 6 AM)', type: 'date', value: date, onChange: (v) => v && setDate(v) }]}
        loading={!rep && !error} rows={rows} columns={columns} getRowKey={(m) => `${m.vehicle_no}-${m.ticket_no}-${m.load_kg}`}
        searchable={false} paginate={false} dense showTotalsRow emptyMessage="No vehicle weighed in this shift."
      />
    </Page>
  );
}
