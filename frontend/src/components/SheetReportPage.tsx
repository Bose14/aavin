import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { cachedGet } from '../lib/cachedGet';
import { getApiErrorMessage } from '../lib/api';
import { getLocalTodayIso, triggerBlobDownload, ddmmyyyy, formatNumber } from '../lib/format';
import { downloadTableAsPdf } from '../lib/pdfExport';
import { ErrorBanner } from './UiPrimitives';
import { PageLoader } from './LoadingSpinner';
import { DataTable } from './DataTable';
import type { DataColumn } from './DataTable';
import { Page, PageHeader } from './PageLayout';
import { MAX_DOWNLOAD_DAYS, MAX_VIEW_DAYS, PERIODS, currentPeriod, periodRange, spanDays } from '../lib/reportPeriods';
import type { PeriodKey } from '../lib/reportPeriods';
import { useTranslation } from '../context/LanguageContext';

const BY = [['date', 'Date', 'தேதி'], ['month', 'Month', 'மாதம்'], ['year', 'Year', 'ஆண்டு']] as const;

/** A column of numbers read from the row by key, shown with a fixed number of decimals. */
export type NumKey<R> = [key: Extract<keyof R, string>, decimals: number];

export interface SheetReportConfig<R extends { name: string }> {
  title: { en: string; ta: string };
  /** No 1-10 / 11-20 / full month buttons: the person picks dates, a month or a year. */
  customOnly?: boolean;
  subtitle: { en: string; ta: string };
  /** GET endpoint returning { rows, total } for ?from&to. */
  endpoint: string;
  xlsxEndpoint: string;
  xlsxFilename: (from: string, to: string) => string;
  pdf: { title: string; filename: (from: string, to: string) => string; headers: string[]; row: (r: R, label?: string) => string[] };
  /** Left-hand label columns of the on-screen table (after S.No), e.g. BMC, or Team / Code / BMC. */
  labelColumns: Array<{ header: string; value: (r: R) => ReactNode }>;
  groups: Array<[label: string, span: number]>;
  head: string[];
  keys: Array<NumKey<R>>;
  /** Row key. */
  rowKey: (r: R) => string;
  /** Red figures: which number columns turn red when negative. */
  isDiffKey: (key: string) => boolean;
  /** Line under the period bar when the report has something to flag (e.g. milk not acknowledged yet). */
  notice?: (total: R) => string | null;
  footnote: string;
  /** Search box hint when the rows are not BMCs. */
  searchPlaceholder?: { en: string; ta: string };
  noRows: { en: (from: string, to: string) => string; ta: (from: string, to: string) => string };
}

/** What the GET endpoint returns; `heading` is printed above the table, on screen and in the PDF. */
type SheetData<R> = { rows: R[]; total: R; heading?: string[] };

/**
 * Period report laid out like the Excel sheet: a month / week / custom period bar, Excel and PDF downloads,
 * a two-row grouped header, a totals row. The two DMR reports differ only by the config they pass in.
 */
export function SheetReportPage<R extends { name: string }>({ cfg }: { cfg: SheetReportConfig<R> }) {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const today = getLocalTodayIso();
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [period, setPeriod] = useState<PeriodKey>(currentPeriod(today));
  const [customFrom, setCustomFrom] = useState(`${today.slice(0, 7)}-01`);
  const [customTo, setCustomTo] = useState(today);
  const [by, setBy] = useState<'date' | 'month' | 'year'>('month');
  const [year, setYear] = useState(() => today.slice(0, 4));
  const [report, setReport] = useState<SheetData<R> | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const range = useMemo(() => {
    if (cfg.customOnly) return by === 'date' ? { from: customFrom, to: customTo } : periodRange(by === 'month' ? month : `${year}-01`, by);
    return period === 'custom' ? { from: customFrom, to: customTo } : periodRange(month, period);
  }, [cfg.customOnly, by, year, period, month, customFrom, customTo]);
  const span = spanDays(range.from, range.to);
  const invalid = !range.from || !range.to || range.from > range.to;
  const tooLongToView = !invalid && span > MAX_VIEW_DAYS;
  const tooLongToDownload = !invalid && span > MAX_DOWNLOAD_DAYS;

  const fetchReport = useCallback(
    async () => (await cachedGet<SheetData<R>>(cfg.endpoint, { from: range.from, to: range.to })).data,
    [cfg.endpoint, range.from, range.to],
  );

  const load = useCallback(async () => {
    if (invalid) return;
    if (tooLongToView) { setReport(null); setError(''); setLoading(false); return; }
    setLoading(true);
    setError('');
    try {
      setReport(await fetchReport());
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the report.'));
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [fetchReport, invalid, tooLongToView]);
  useEffect(() => { void load(); }, [load]);

  const downloadExcel = async () => {
    setBusy('current');
    setError('');
    try {
      await triggerBlobDownload(cfg.xlsxEndpoint, { from: range.from, to: range.to }, cfg.xlsxFilename(range.from, range.to));
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    } finally {
      setBusy('');
    }
  };

  const downloadPdf = async () => {
    setBusy('pdf');
    setError('');
    try {
      const data = !tooLongToView && report ? report : await fetchReport();
      downloadTableAsPdf({
        title: cfg.pdf.title,
        heading: data.heading,
        subtitle: `Period: ${ddmmyyyy(range.from)} to ${ddmmyyyy(range.to)}`,
        headers: cfg.pdf.headers,
        headerGroups: [{ label: '', span: cfg.labelColumns.length }, ...cfg.groups.map(([label, span]) => ({ label, span }))],
        rows: [...data.rows.map((r) => cfg.pdf.row(r)), cfg.pdf.row(data.total, 'TOTAL')],
        filename: cfg.pdf.filename(range.from, range.to),
      });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    } finally {
      setBusy('');
    }
  };

  const notice = report ? cfg.notice?.(report.total) : null;
  const t = (x: { en: string; ta: string }) => (ta ? x.ta : x.en);
  const hasRows = !loading && report && report.rows.length > 0;
  const dates = (
    <>
      <input type="date" value={customFrom} max={customTo || today} onChange={(e) => setCustomFrom(e.target.value)} className="rf-input" aria-label={ta ? 'தொடக்கம்' : 'From'} />
      <input type="date" value={customTo} min={customFrom} max={today} onChange={(e) => setCustomTo(e.target.value)} className="rf-input" aria-label={ta ? 'முடிவு' : 'To'} />
    </>
  );

  return (
    <Page>
      <PageHeader title={t(cfg.title)} subtitle={t(cfg.subtitle)} />

      <div className="rf-bar">
        {cfg.customOnly ? (
          <>
            {BY.map(([key, en, tamil]) => (
              <button key={key} type="button" className={`rp-chip${by === key ? ' active' : ''}`} onClick={() => setBy(key)}>{ta ? tamil : en}</button>
            ))}
            {by === 'date' && dates}
            {by === 'month' && <input type="month" value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} className="rf-input" aria-label={ta ? 'மாதம்' : 'Month'} />}
            {by === 'year' && (
              <select value={year} onChange={(e) => setYear(e.target.value)} className="rf-input" aria-label={ta ? 'ஆண்டு' : 'Year'}>
                {Array.from({ length: 6 }, (_, n) => String(Number(today.slice(0, 4)) - n)).map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            )}
          </>
        ) : (
          <>
            <label className="rf-field">
              {ta ? 'மாதம்' : 'Month'}
              <input type="month" value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} className="rf-input" />
            </label>
            {PERIODS.map((p) => (
              <button key={p.key} type="button" className={`rp-chip${period === p.key ? ' active' : ''}`} onClick={() => setPeriod(p.key)}>{p.label}</button>
            ))}
            <button type="button" className={`rp-chip${period === 'custom' ? ' active' : ''}`} onClick={() => setPeriod('custom')}>{ta ? 'தேதி தேர்வு' : 'Custom'}</button>
            {period === 'custom' && dates}
          </>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button type="button" className="rp-pdf" disabled={!!busy || invalid || tooLongToDownload} onClick={() => void downloadExcel()}>
            {busy === 'current' ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'Excel பதிவிறக்கம்' : 'Download Excel')}
          </button>
          <button type="button" className="rp-pdf" disabled={!!busy || invalid || tooLongToDownload} onClick={() => void downloadPdf()}>
            {busy === 'pdf' ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'PDF பதிவிறக்கம்' : 'Download PDF')}
          </button>
        </div>
      </div>
      <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '0 0 12px' }}>
        {ta ? 'பதிவிறக்கங்கள் 1 ஆண்டு வரை இருக்கலாம். கீழே உள்ள அட்டவணை 31 நாட்கள் வரை காண்பிக்கும்.' : 'Downloads can cover up to a year. The table below shows up to 31 days (not shown for a whole year).'}
      </p>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {invalid && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{ta ? 'தொடக்க தேதி முடிவு தேதிக்கு முன் இருக்க வேண்டும்.' : 'The From date must be on or before the To date.'}</p>}
      {tooLongToDownload && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{ta ? 'ஒரு நேரத்தில் அதிகபட்சம் 1 ஆண்டு (366 நாட்கள்) தேர்வு செய்யவும்.' : 'Choose at most a year (366 days) at a time.'}</p>}
      {tooLongToView && !tooLongToDownload && <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{ta ? '31 நாட்களுக்கு மேல் உள்ளதால் அட்டவணை காட்டப்படவில்லை. மேலே Excel பதிவிறக்கம் செய்யவும்.' : 'This range is longer than 31 days, so the table is not shown. Use Download Excel above.'}</p>}
      {loading && <PageLoader />}
      {!loading && !error && !invalid && !tooLongToView && report && report.rows.length === 0 && (
        <p style={{ color: 'var(--text-muted)' }}>{ta ? cfg.noRows.ta(ddmmyyyy(range.from), ddmmyyyy(range.to)) : cfg.noRows.en(ddmmyyyy(range.from), ddmmyyyy(range.to))}</p>
      )}
      {!loading && notice && <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{notice}</p>}

      {hasRows && report?.heading && (
        <div style={{ textAlign: 'center', fontWeight: 700, margin: '0 0 10px' }}>
          {report.heading.map((line) => <div key={line}>{line}</div>)}
        </div>
      )}

      {hasRows && report && (
        <DataTable
          rows={report.rows}
          columns={[
            { key: 'sno', header: 'S.No', render: (r) => report.rows.indexOf(r) + 1, footerCell: '' },
            ...cfg.labelColumns.map((c): DataColumn<R> => ({ key: `label-${c.header}`, header: c.header, render: (r) => c.value(r), searchValue: (r) => String(c.value(r) ?? ''), footerCell: c.value(report.total) })),
            ...cfg.keys.map(([k, dp], i): DataColumn<R> => {
              const red = (r: R) => (cfg.isDiffKey(k) && Number((r as Record<string, unknown>)[k]) < 0 ? 'var(--danger)' : undefined);
              return {
                key: `${k}-${i}`,
                header: cfg.head[i],
                align: 'right',
                render: (r) => <span style={{ color: red(r) }}>{formatNumber(Number((r as Record<string, unknown>)[k]), dp)}</span>,
                footerCell: <span style={{ color: red(report.total) }}>{formatNumber(Number((report.total as Record<string, unknown>)[k]), dp)}</span>,
              };
            }),
          ]}
          getRowKey={cfg.rowKey}
          searchPlaceholder={cfg.searchPlaceholder ? t(cfg.searchPlaceholder) : ta ? 'பி.எம்.சி, குறியீடு அல்லது குழு தேடு…' : 'Search BMC, code or team…'}
          paginate={false}
          dense
          showTotalsRow
          headerGroups={[{ label: '', span: 1 + cfg.labelColumns.length }, ...cfg.groups.map(([label, span]) => ({ label, span }))]}
        />
      )}
      {hasRows && <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{cfg.footnote}</p>}
    </Page>
  );
}
