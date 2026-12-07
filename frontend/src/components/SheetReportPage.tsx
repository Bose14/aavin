import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { cachedGet } from '../lib/cachedGet';
import { getApiErrorMessage } from '../lib/api';
import { getLocalTodayIso, triggerBlobDownload, ddmmyyyy, formatNumber } from '../lib/format';
import { downloadTableAsPdf } from '../lib/pdfExport';
import { ErrorBanner } from './UiPrimitives';
import { PageLoader } from './LoadingSpinner';
import { Page, PageHeader } from './PageLayout';
import { MAX_DOWNLOAD_DAYS, MAX_VIEW_DAYS, PERIODS, currentPeriod, periodRange, spanDays } from '../lib/reportPeriods';
import type { PeriodKey } from '../lib/reportPeriods';
import { useTranslation } from '../context/LanguageContext';

/** A column of numbers read from the row by key, shown with a fixed number of decimals. */
export type NumKey<R> = [key: Extract<keyof R, string>, decimals: number];

export interface SheetReportConfig<R extends { name: string }> {
  title: { en: string; ta: string };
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
  noRows: { en: (from: string, to: string) => string; ta: (from: string, to: string) => string };
}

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
  const [report, setReport] = useState<{ rows: R[]; total: R } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const range = useMemo(
    () => (period === 'custom' ? { from: customFrom, to: customTo } : periodRange(month, period)),
    [period, month, customFrom, customTo],
  );
  const span = spanDays(range.from, range.to);
  const invalid = !range.from || !range.to || range.from > range.to;
  const tooLongToView = !invalid && span > MAX_VIEW_DAYS;
  const tooLongToDownload = !invalid && span > MAX_DOWNLOAD_DAYS;

  const fetchReport = useCallback(
    async () => (await cachedGet<{ rows: R[]; total: R }>(cfg.endpoint, { from: range.from, to: range.to })).data,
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
        subtitle: `Period: ${ddmmyyyy(range.from)} to ${ddmmyyyy(range.to)}`,
        headers: cfg.pdf.headers,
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

  return (
    <Page>
      <PageHeader title={t(cfg.title)} subtitle={t(cfg.subtitle)} />

      <div className="rf-bar">
        <label className="rf-field">
          {ta ? 'மாதம்' : 'Month'}
          <input type="month" value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} className="rf-input" />
        </label>
        {PERIODS.map((p) => (
          <button key={p.key} type="button" className={`rp-chip${period === p.key ? ' active' : ''}`} onClick={() => setPeriod(p.key)}>{p.label}</button>
        ))}
        <button type="button" className={`rp-chip${period === 'custom' ? ' active' : ''}`} onClick={() => setPeriod('custom')}>{ta ? 'தேதி தேர்வு' : 'Custom'}</button>
        {period === 'custom' && (
          <>
            <input type="date" value={customFrom} max={customTo || today} onChange={(e) => setCustomFrom(e.target.value)} className="rf-input" aria-label={ta ? 'தொடக்கம்' : 'From'} />
            <input type="date" value={customTo} min={customFrom} max={today} onChange={(e) => setCustomTo(e.target.value)} className="rf-input" aria-label={ta ? 'முடிவு' : 'To'} />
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
        {ta ? 'பதிவிறக்கங்கள் 1 ஆண்டு வரை இருக்கலாம். கீழே உள்ள அட்டவணை 31 நாட்கள் வரை காண்பிக்கும்.' : 'Downloads can cover up to a year. The table below shows up to 31 days (not shown for Full year).'}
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

      {hasRows && (
        <div className="table-scroll" style={{ border: '1px solid var(--border)', borderRadius: 6, background: 'var(--white)' }}>
          <table className="data-grid data-grid--tight" style={{ fontSize: '0.8rem' }}>
            <thead>
              <tr style={{ background: 'var(--bg)' }}>
                <th className="l" rowSpan={2}>S.No</th>
                {cfg.labelColumns.map((c) => <th key={c.header} className="l" rowSpan={2}>{c.header}</th>)}
                {cfg.groups.map(([g, n]) => <th key={g} colSpan={n} className="c">{g}</th>)}
              </tr>
              <tr style={{ background: 'var(--bg)' }}>
                {cfg.head.map((h, i) => <th key={`${h}-${i}`} style={{ whiteSpace: 'normal' }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {[...report.rows, report.total].map((r, idx) => {
                const isTotal = idx === report.rows.length;
                return (
                  <tr key={cfg.rowKey(r)} style={{ fontWeight: isTotal ? 700 : 400, background: isTotal ? 'var(--primary-light)' : undefined }}>
                    <td className="l">{isTotal ? '' : idx + 1}</td>
                    {cfg.labelColumns.map((c) => <td key={c.header} className="l">{c.value(r)}</td>)}
                    {cfg.keys.map(([k, dp]) => {
                      const v = Number((r as Record<string, unknown>)[k]);
                      return <td key={k} style={{ color: cfg.isDiffKey(k) && v < 0 ? 'var(--danger)' : undefined }}>{formatNumber(v, dp)}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {hasRows && <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{cfg.footnote}</p>}
    </Page>
  );
}
