import { useCallback, useEffect, useState } from 'react';
import { cachedGet } from '../lib/cachedGet';
import { getApiErrorMessage } from '../lib/api';
import { triggerBlobDownload, formatNumber, getLocalTodayIso } from '../lib/format';
import { downloadTableAsPdf } from '../lib/pdfExport';
import { ErrorBanner } from './UiPrimitives';
import { PageLoader } from './LoadingSpinner';
import { DataTable } from './DataTable';
import type { DataColumn } from './DataTable';
import { useTranslation } from '../context/LanguageContext';

interface Avg { litres: number; util: number }
interface Row { sno: number | null; team: string; cc_code: number | null; name: string; capacity: number; months: Avg[]; year: Avg }
interface Averages { months: { month: string; days: number }[]; year_days: number; rows: Row[]; total: Row | null }

/** April–March years, newest first, from the first year with portal milk. */
const FIRST_YEAR = 2026;
const currentYear = () => { const [y, m] = getLocalTodayIso().split('-').map(Number); return m >= 4 ? y : y - 1; };
const yearName = (y: number) => `${y}-${String(y + 1).slice(2)}`;
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Per BMC monthly and yearly average of the utilisation report. */
export function UtilisationAverage() {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const [year, setYear] = useState(currentYear);
  const [data, setData] = useState<Averages | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setData(null);
    setError('');
    try {
      setData((await cachedGet<Averages>('/receipts/utilisation/average', { fy: year })).data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the report.'));
    }
  }, [year]);
  useEffect(() => { void load(); }, [load]);

  const groups = data ? [...data.months.map((m) => `${monthName(m.month)} (${m.days} days)`), `Year avg (${data.year_days} days)`] : [];
  const head = ['S.NO', 'Name of the team', 'CC-Code', 'BMCs', 'Capacity (Lts)'];
  const cells = (r: Row) => [
    String(r.sno ?? ''), r.team, String(r.cc_code ?? ''), r.sno === null ? 'TOTAL' : r.name, formatNumber(r.capacity, 0),
    ...[...r.months, r.year].flatMap((a) => [formatNumber(a.litres, 0), formatNumber(a.util, 2)]),
  ];
  const headers = [...head, ...groups.flatMap(() => ['Avg Lts/day', 'Utilization %'])];
  const columns: DataColumn<Row>[] = headers.map((header, i) => ({
    key: `c${i}`, header, align: i >= 4 ? 'right' : undefined, render: (r) => cells(r)[i], searchValue: (r) => cells(r)[i],
  }));
  const headerGroups = [{ label: '', span: head.length }, ...groups.map((label) => ({ label, span: 2 }))];
  const rows = data?.total ? [...data.rows, data.total] : [];
  const file = `BMC_Utilisation_Average_${yearName(year)}`;

  const excel = async () => {
    setBusy(true);
    setError('');
    try {
      await triggerBlobDownload('/receipts/utilisation/average/xlsx', { fy: String(year) }, `${file}.xlsx`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    } finally {
      setBusy(false);
    }
  };
  const pdf = () => downloadTableAsPdf({
    title: 'BMC Capacity Utilisation - Monthly and Yearly Average',
    subtitle: `Year: ${yearName(year)}`,
    // short headings and a wide name column: a full year is 31 columns on one page
    headers: [...head, ...groups.flatMap(() => ['Lts/day', 'Util %'])], // group headings have room for a short form only
    headerGroups: headerGroups.map((g) => ({ ...g, label: g.label.replace(' days)', 'd)') })),
    colWidths: [4, 6, 5, 18, 7, ...groups.flatMap(() => [6, 6])],
    rows: rows.map(cells), filename: `${file}.pdf`,
  });

  return (
    <>
      <div className="rf-bar">
        <label className="rf-field">{ta ? 'ஆண்டு (ஏப்ரல் – மார்ச்)' : 'Year (April – March)'}
          <select className="rf-input" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {Array.from({ length: currentYear() - FIRST_YEAR + 1 }, (_, i) => currentYear() - i).map((y) => <option key={y} value={y}>{yearName(y)}</option>)}
          </select>
        </label>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button type="button" className="rp-pdf" disabled={busy || !rows.length} onClick={() => void excel()}>{ta ? 'Excel பதிவிறக்கம்' : 'Download Excel'}</button>
          <button type="button" className="rp-pdf" disabled={!rows.length} onClick={pdf}>{ta ? 'PDF பதிவிறக்கம்' : 'Download PDF'}</button>
        </div>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {!data && !error && <PageLoader />}
      {data && (
        <DataTable
          rows={rows}
          columns={columns}
          getRowKey={(r) => (r.sno === null ? 'total' : `${r.cc_code}-${r.name}`)}
          getRowClassName={(r) => (r.sno === null ? 'dt-row-total' : '')}
          headerGroups={headerGroups}
          searchPlaceholder={ta ? 'பி.எம்.சி அல்லது குழு தேடு…' : 'Search BMC or team…'}
          paginate={false}
          dense
          tableOnMobile
          emptyMessage={ta ? 'இந்த ஆண்டுக்குத் தகவல் இல்லை.' : 'Nothing to report for this year.'}
        />
      )}
    </>
  );
}
