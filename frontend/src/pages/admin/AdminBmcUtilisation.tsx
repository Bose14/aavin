import { useCallback, useEffect, useState } from 'react';
import { cachedGet } from '../../lib/cachedGet';
import { getApiErrorMessage } from '../../lib/api';
import { triggerBlobDownload, ddmmyyyy, formatNumber } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import { DateRangeFields } from '../../components/DateRange';
import { useDateRange } from '../../lib/useDateRange';
import { MAX_DOWNLOAD_DAYS, MAX_VIEW_DAYS, spanDays } from '../../lib/reportPeriods';
import { useTranslation } from '../../context/LanguageContext';
import { UtilisationAverage } from '../../components/UtilisationAverage';

interface UtilRow { sno: number | null; date: string; team: string; cc_code: number | null; name: string; capacity: number; am: number; pm: number; total: number; util: number }
interface UtilDay { date: string; rows: UtilRow[]; total: UtilRow }

const HEAD = ['S.NO', 'Date', 'Name of the team', 'CC-Code', 'BMCs', 'Capacity (Lts)', 'AM', 'PM', 'Total', 'Capacity Utilization %'];
const GROUPS = [{ label: '', span: 6 }, { label: 'Receipts', span: 2 }, { label: '', span: 2 }];
/** One printed line; a day's TOTAL line has no serial number. */
const cells = (r: UtilRow) => [
  String(r.sno ?? ''), ddmmyyyy(r.date), r.team, String(r.cc_code ?? ''), r.name,
  formatNumber(r.capacity, 0), formatNumber(r.am, 0), formatNumber(r.pm, 0), formatNumber(r.total, 0), formatNumber(r.util, 2),
];
const COLUMNS: DataColumn<UtilRow>[] = HEAD.map((header, i) => ({
  key: header, header, align: i >= 5 ? 'right' : undefined, render: (r) => cells(r)[i], searchValue: (r) => cells(r)[i],
}));

export default function AdminBmcUtilisation() {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const dateRange = useDateRange({ by: 'month' });
  const { from, to } = dateRange.range;
  const [view, setView] = useState<'daily' | 'average'>('daily');
  const [days, setDays] = useState<UtilDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const span = spanDays(from, to);
  const invalid = !from || !to || from > to;
  const tooLongToView = !invalid && span > MAX_VIEW_DAYS;
  const tooLongToDownload = !invalid && span > MAX_DOWNLOAD_DAYS;

  const fetchDays = useCallback(async () => (await cachedGet<{ days: UtilDay[] }>('/receipts/utilisation', { from, to })).data.days ?? [], [from, to]);
  const load = useCallback(async () => {
    if (invalid) return;
    if (tooLongToView) { setDays([]); setError(''); setLoading(false); return; }
    setLoading(true);
    setError('');
    try {
      setDays(await fetchDays());
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the report.'));
      setDays([]);
    } finally {
      setLoading(false);
    }
  }, [fetchDays, invalid, tooLongToView]);
  useEffect(() => { void load(); }, [load]);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await job();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    } finally {
      setBusy(false);
    }
  };
  const excel = () => run(() => triggerBlobDownload('/receipts/utilisation/xlsx', { from, to }, `BMC_Utilisation_${from}_to_${to}.xlsx`));
  // a PDF is drawn here, so it covers what can be shown on screen (a month)
  const pdf = () => run(async () => {
    const data = days.length ? days : await fetchDays();
    downloadTableAsPdf({
      title: 'BMC Capacity Utilisation Report',
      subtitle: `Period: ${ddmmyyyy(from)} to ${ddmmyyyy(to)}`,
      headers: HEAD,
      headerGroups: GROUPS,
      rows: data.flatMap((d) => [...d.rows, d.total].map(cells)),
      filename: `BMC_Utilisation_${from}_to_${to}.pdf`,
    });
  });

  const rows = days.flatMap((d) => [...d.rows, d.total]);
  return (
    <Page>
      <PageHeader title={ta ? 'பி.எம்.சி பயன்பாட்டு அறிக்கை' : 'BMC Utilisation Report'} subtitle={ta ? 'ஒவ்வொரு பி.எம்.சி-யின் காலை + மாலை பால், அதன் கொள்ளளவில் எத்தனை சதவீதம்.' : 'Morning plus evening milk of each BMC as a percentage of its capacity, day by day. The milk figures come from the portal.'} />
      <div className="tab-bar">
        {(['daily', 'average'] as const).map((v) => (
          <button key={v} type="button" className={`tab${view === v ? ' active' : ''}`} onClick={() => setView(v)}>
            {v === 'daily' ? (ta ? 'தினசரி' : 'Daily') : (ta ? 'மாத & ஆண்டு சராசரி' : 'Monthly & Yearly Average')}
          </button>
        ))}
      </div>
      {view === 'average' ? <UtilisationAverage /> : (
        <>
        <div className="rf-bar">
          <DateRangeFields value={dateRange} />
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
            <button type="button" className="rp-pdf" disabled={busy || invalid || tooLongToDownload} onClick={() => void excel()}>{ta ? 'Excel பதிவிறக்கம்' : 'Download Excel'}</button>
            <button type="button" className="rp-pdf" disabled={busy || invalid || tooLongToView} onClick={() => void pdf()}>{ta ? 'PDF பதிவிறக்கம்' : 'Download PDF'}</button>
          </div>
        </div>
        {error && <ErrorBanner message={error} onRetry={() => void load()} />}
        {invalid && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{ta ? 'தொடக்க தேதி முடிவு தேதிக்கு முன் இருக்க வேண்டும்.' : 'The From date must be on or before the To date.'}</p>}
        {tooLongToDownload && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{ta ? 'ஒரு நேரத்தில் அதிகபட்சம் 1 ஆண்டு (366 நாட்கள்) தேர்வு செய்யவும்.' : 'Choose at most a year (366 days) at a time.'}</p>}
        {tooLongToView && !tooLongToDownload && <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{ta ? '31 நாட்களுக்கு மேல் உள்ளதால் அட்டவணை காட்டப்படவில்லை. மேலே Excel பதிவிறக்கம் செய்யவும்.' : 'This range is longer than 31 days, so the table is not shown. Use Download Excel above.'}</p>}
        {loading && <PageLoader />}
        {!loading && !error && !invalid && !tooLongToView && (
          <DataTable
            rows={rows}
            columns={COLUMNS}
            getRowKey={(r) => `${r.date}-${r.cc_code ?? r.name}`}
            getRowClassName={(r) => (r.sno === null ? 'dt-row-total' : '')}
            headerGroups={GROUPS}
            searchPlaceholder={ta ? 'பி.எம்.சி அல்லது குழு தேடு…' : 'Search BMC or team…'}
            paginate={false}
            dense
            emptyMessage={ta ? 'இந்தத் தேதிகளுக்குத் தகவல் இல்லை.' : 'Nothing to report for these dates.'}
          />
        )}
        </>
      )}
    </Page>
  );
}
