import { useCallback, useEffect, useMemo, useState } from 'react';
import { cachedGet } from '../../lib/cachedGet';
import { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload, ddmmyyyy, addDaysIso as addDays } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { StatCard } from '../../components/StatCard';
import { Page, PageHeader } from '../../components/PageLayout';
import { useTranslation } from '../../context/LanguageContext';

interface ReceiptRow {
  sno: number | null;
  date: string;
  team: string;
  cc_code: number | null;
  name: string;
  capacity: number;
  ob: number;
  am: number;
  pm: number;
  total: number;
  to_send: number;
  cb: number;
  loaded: number;
  act_cb: number;
  diff: number;
  util: number;
  flag: '' | 'CB';
}
interface ReceiptDay { date: string; rows: ReceiptRow[]; total: ReceiptRow }

const MAX_VIEW_DAYS = 31;
const MAX_DOWNLOAD_DAYS = 366;
const spanDays = (from: string, to: string) =>
  from && to ? Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1 : 0;

const nf = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 0 });

const HEAD = ['S.NO', 'Date', 'Team', 'CC Code', 'BMC', 'Capacity (Lts)', 'O/B', 'AM', 'PM', 'Total', 'To be sent', 'C/B (book)', 'Loaded Qty', 'ACT-CB', 'Diff', 'Cap. %', ''];


export default function AdminBmcReceipts() {
  const today = getLocalTodayIso();
  const [from, setFrom] = useState(() => addDays(today, -6));
  const [to, setTo] = useState(today);
  const [days, setDays] = useState<ReceiptDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  const span = spanDays(from, to);
  const invalid = !from || !to || from > to;
  const tooLongToView = !invalid && span > MAX_VIEW_DAYS;
  const tooLongToDownload = !invalid && span > MAX_DOWNLOAD_DAYS;

  const load = useCallback(async () => {
    if (invalid) return;
    if (tooLongToView) {
      setDays([]);
      setError('');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await cachedGet<{ days: ReceiptDay[] }>('/receipts/bmc', { from, to });
      setDays(res.data.days ?? []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the report.'));
      setDays([]);
    } finally {
      setLoading(false);
    }
  }, [from, to, invalid, tooLongToView]);

  useEffect(() => { void load(); }, [load]);

  const download = async () => {
    setDownloading(true);
    setError('');
    try {
      await triggerBlobDownload('/receipts/bmc/xlsx', { from, to }, `BMC_Receipts_${from}_to_${to}.xlsx`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    } finally {
      setDownloading(false);
    }
  };

  const downloadPdf = async () => {
    setDownloading(true);
    setError('');
    try {
      const receiptDays = !tooLongToView && days.length > 0
        ? days
        : ((await cachedGet<{ days: ReceiptDay[] }>('/receipts/bmc', { from, to })).data.days ?? []);
      const rows = receiptDays.flatMap((d) => [
        ...d.rows.map((r) => [
          r.sno ?? '',
          ddmmyyyy(d.date),
          r.team,
          r.cc_code ?? '',
          r.name,
          nf(r.capacity),
          nf(r.ob),
          nf(r.am),
          nf(r.pm),
          nf(r.total),
          nf(r.to_send),
          nf(r.cb),
          nf(r.loaded),
          nf(r.act_cb),
          nf(r.diff),
          `${r.util}%`,
          r.flag,
        ]),
        [
          '',
          `Total ${ddmmyyyy(d.date)}`,
          '',
          '',
          d.total.name || 'Total',
          nf(d.total.capacity),
          nf(d.total.ob),
          nf(d.total.am),
          nf(d.total.pm),
          nf(d.total.total),
          nf(d.total.to_send),
          nf(d.total.cb),
          nf(d.total.loaded),
          nf(d.total.act_cb),
          nf(d.total.diff),
          `${d.total.util}%`,
          d.total.flag,
        ],
      ]);
      downloadTableAsPdf({
        title: 'BMC Receipts & Dispatch Report',
        subtitle: `Period: ${ddmmyyyy(from)} to ${ddmmyyyy(to)}`,
        headers: HEAD,
        rows,
        filename: `BMC_Receipts_${from}_to_${to}.pdf`,
      });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    } finally {
      setDownloading(false);
    }
  };

  // One row per BMC per day (latest day first); the per-day TOTAL rows become the totals at the foot of the table.
  type FlatRow = ReceiptRow;
  const flat: FlatRow[] = useMemo(() => days.slice().reverse().flatMap((d) => d.rows), [days]);
  const sum = (k: 'am' | 'pm' | 'loaded') => flat.reduce((t, r) => t + (r[k] ?? 0), 0);
  const first = days[0]?.total;
  const last = days[days.length - 1]?.total;
  const columns: DataColumn<FlatRow>[] = [
    { key: 'date', header: 'Date', sortValue: (r) => r.date, render: (r) => ddmmyyyy(r.date) },
    { key: 'team', header: 'Team', sortValue: (r) => r.team, searchValue: (r) => r.team, render: (r) => r.team },
    { key: 'cc', header: 'CC Code', sortValue: (r) => r.cc_code ?? 0, render: (r) => r.cc_code ?? '' },
    { key: 'name', header: 'BMC', sortValue: (r) => r.name, searchValue: (r) => r.name, render: (r) => r.name },
    { key: 'cap', header: 'Capacity (Lts)', align: 'right', sortValue: (r) => r.capacity, render: (r) => nf(r.capacity) },
    { key: 'ob', header: 'O/B', align: 'right', sortValue: (r) => r.ob, render: (r) => nf(r.ob) },
    { key: 'am', header: 'AM', align: 'right', sortValue: (r) => r.am, render: (r) => nf(r.am), footerCell: nf(sum('am')) },
    { key: 'pm', header: 'PM', align: 'right', sortValue: (r) => r.pm, render: (r) => nf(r.pm), footerCell: nf(sum('pm')) },
    { key: 'total', header: 'Total', align: 'right', sortValue: (r) => r.total, render: (r) => <strong>{nf(r.total)}</strong>, footerCell: nf(sum('am') + sum('pm')) },
    { key: 'send', header: 'To be sent', align: 'right', sortValue: (r) => r.to_send, render: (r) => nf(r.to_send) },
    { key: 'cb', header: 'C/B (book)', align: 'right', sortValue: (r) => r.cb, render: (r) => nf(r.cb) },
    { key: 'loaded', header: 'Loaded Qty', align: 'right', sortValue: (r) => r.loaded, render: (r) => nf(r.loaded), footerCell: nf(sum('loaded')) },
    { key: 'actcb', header: 'ACT-CB', align: 'right', sortValue: (r) => r.act_cb, render: (r) => nf(r.act_cb) },
    { key: 'diff', header: 'Diff', align: 'right', sortValue: (r) => r.diff, render: (r) => <span style={{ color: r.diff !== 0 ? 'var(--danger)' : undefined }}>{nf(r.diff)}</span> },
    { key: 'util', header: 'Cap. %', align: 'right', sortValue: (r) => r.util, render: (r) => r.util },
    { key: 'flag', header: '', render: (r) => <span style={{ color: 'var(--danger)', fontWeight: 700 }}>{r.flag}</span> },
  ];

  const { lang } = useTranslation();
  const ta = lang === 'ta';
  return (
    <Page>
      <PageHeader title={ta ? 'பி.எம்.சி வரவுகள்' : 'BMC Receipts'} subtitle={ta ? 'தினமும் சேகரிக்கப்பட்ட பால் (காலை/மாலை), டேங்கரில் ஏற்றப்பட்டது மற்றும் மீதமுள்ள இருப்பு.' : 'Milk collected (AM / PM), what the tanker took and the balance left at each BMC, day by day. The morning and evening figures come from the portal (synced from the BMC Abstract Report).'} />

      <div className="rf-bar">
        <label className="rf-field">
          {ta ? 'தொடக்கம்' : 'From'}
          <input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} className="rf-input" />
        </label>
        <label className="rf-field">
          {ta ? 'முடிவு' : 'To'}
          <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="rf-input" />
        </label>
        <button type="button" className="rp-pdf" onClick={download} disabled={invalid || downloading || tooLongToDownload}>
          {downloading ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'Excel பதிவிறக்கம்' : 'Download Excel')}
        </button>
        <button type="button" className="rp-pdf" onClick={() => void downloadPdf()} disabled={invalid || downloading || tooLongToDownload}>
          {downloading ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'PDF பதிவிறக்கம்' : 'Download PDF')}
        </button>
        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{ta ? 'பதிவிறக்கம் 1 ஆண்டு வரை. அட்டவணை 31 நாட்கள் வரை காண்பிக்கும்.' : 'Downloads can cover up to a year. The table below shows up to 31 days.'}</span>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {invalid && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{ta ? 'தொடக்க தேதி முடிவு தேதிக்கு முன் இருக்க வேண்டும்.' : 'The From date must be on or before the To date.'}</p>}
      {tooLongToDownload && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{ta ? 'ஒரு நேரத்தில் அதிகபட்சம் 1 ஆண்டு (366 நாட்கள்) தேர்வு செய்யவும்.' : 'Choose at most a year (366 days) at a time.'}</p>}
      {tooLongToView && !tooLongToDownload && <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{ta ? '31 நாட்களுக்கு மேல் உள்ளதால் அட்டவணை காட்டப்படவில்லை. மேலே Excel பதிவிறக்கம் செய்யவும்.' : 'This range is longer than 31 days, so the table is not shown. Use Download Excel above.'}</p>}
      {loading && <PageLoader />}
      {!loading && !error && !invalid && !tooLongToView && days.length === 0 && <p style={{ color: 'var(--text-muted)' }}>{ta ? 'அறிக்கைக்கான பி.எம்.சி தகவல்கள் இல்லை.' : 'No BMCs with a CC code to report.'}</p>}

      {!loading && !invalid && !tooLongToView && first && last && (
        <>
          <div className="stats-grid stats-grid-row">
            <StatCard label={ta ? 'ஆரம்ப இருப்பு' : 'Opening balance'} value={`${nf(first.ob)} L`} sub={ta ? `${ddmmyyyy(first.date)} அன்று (O/B)` : `O/B on ${ddmmyyyy(first.date)}`} />
            <StatCard label={ta ? 'காலை சேகரிப்பு' : 'Collected AM'} value={`${nf(sum('am'))} L`} sub={ta ? 'காலை, போர்டல் தகவல்' : 'Morning, from the portal'} />
            <StatCard label={ta ? 'மாலை சேகரிப்பு' : 'Collected PM'} value={`${nf(sum('pm'))} L`} sub={ta ? 'மாலை, போர்டல் தகவல்' : 'Evening, from the portal'} />
            <StatCard label={ta ? 'மொத்த சேகரிப்பு' : 'Total collected'} value={`${nf(sum('am') + sum('pm'))} L`} sub={ta ? 'காலை + மாலை' : 'AM + PM'} />
            <StatCard label={ta ? 'டேங்கரில் ஏற்றப்பட்டது' : 'Loaded on tankers'} value={`${nf(sum('loaded'))} L`} />
            {/* a balance is a point in time: the last day of the range, never the days added up */}
            <StatCard label={ta ? 'இறுதி இருப்பு' : 'Closing balance'} value={`${nf(last.act_cb)} L`} sub={ta ? `${ddmmyyyy(last.date)} அன்று (ACT-CB) · புத்தக இருப்பு ${nf(last.cb)} L` : `ACT-CB as on ${ddmmyyyy(last.date)} · Book C/B ${nf(last.cb)} L`} />
          </div>
          <DataTable<FlatRow>
            rows={flat}
            columns={columns}
            getRowKey={(r) => `${r.date}-${r.cc_code ?? r.name}`}
            getRowClassName={(r) => (r.flag === 'CB' ? 'row-warn' : '')}
            searchPlaceholder={ta ? 'பி.எம்.சி அல்லது குழு தேடு…' : 'Search BMC or team…'}
            pageSize={50}
            showTotalsRow
            emptyMessage={ta ? 'அறிக்கைக்கான பி.எம்.சி தகவல்கள் இல்லை.' : 'No BMCs with a CC code to report.'}
          />
        </>
      )}

    </Page>
  );
}
