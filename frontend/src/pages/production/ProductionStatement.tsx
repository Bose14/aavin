import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload, ddmmyyyy } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';
import { useTranslation } from '../../context/LanguageContext';

interface Day {
  date: string; trips: number; litres: number; fat_pct: number; snf_pct: number; kg_fat: number; kg_snf: number;
  whole_milk_ob: number | null; whole_milk_cb: number | null;
}

const fmt = (v: number | null, dp = 0) => (v == null ? '' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));

/** Screen headers (English / Tamil); the PDF uses the English ones. The last two only show when the plant keeps a whole-milk stock. */
const COLUMNS: Array<{ en: string; ta: string }> = [
  { en: 'Date', ta: 'தேதி' },
  { en: 'Loads', ta: 'லோடுகள்' },
  { en: 'Milk received (L)', ta: 'பெறப்பட்ட பால் (லி)' },
  { en: 'Fat %', ta: 'கொழுப்பு %' },
  { en: 'SNF %', ta: 'SNF %' },
  { en: 'Fat (kg)', ta: 'கொழுப்பு (கிலோ)' },
  { en: 'SNF (kg)', ta: 'SNF (கிலோ)' },
];
const STOCK_COLUMNS: Array<{ en: string; ta: string }> = [
  { en: 'Whole milk O/B (L)', ta: 'முழு பால் தொடக்க இருப்பு (லி)' },
  { en: 'Whole milk C/B (L)', ta: 'முழு பால் இறுதி இருப்பு (லி)' },
];

export default function ProductionStatement() {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const today = getLocalTodayIso();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [days, setDays] = useState<Day[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const range = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
  }, [month]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get<{ days: Day[] }>('/production/statement', { params: range });
      setDays(res.data.days);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the statement.'));
      setDays([]);
    } finally {
      setLoading(false);
    }
  }, [range]);
  useEffect(() => { void load(); }, [load]);

  const download = async () => {
    setBusy(true);
    setError('');
    try {
      await triggerBlobDownload('/production/statement/xlsx', range, `Daily_Statement_${month}.xlsx`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    } finally {
      setBusy(false);
    }
  };

  const total = days.reduce((a, d) => ({
    trips: a.trips + d.trips, litres: a.litres + d.litres, kg_fat: a.kg_fat + d.kg_fat, kg_snf: a.kg_snf + d.kg_snf,
  }), { trips: 0, litres: 0, kg_fat: 0, kg_snf: 0 });
  const pct = (kg: number) => (total.litres ? Math.round((kg / total.litres) * 10000) / 100 : 0);
  const showStock = days.some((d) => d.whole_milk_ob != null);
  const columns = showStock ? [...COLUMNS, ...STOCK_COLUMNS] : COLUMNS;

  // One list of cells per row, shared by the screen and the PDF
  const dayCells = (d: Day): string[] => [
    ddmmyyyy(d.date),
    d.trips ? String(d.trips) : '',
    d.litres ? fmt(d.litres) : '',
    d.litres ? fmt(d.fat_pct, 2) : '',
    d.litres ? fmt(d.snf_pct, 2) : '',
    d.litres ? fmt(d.kg_fat, 1) : '',
    d.litres ? fmt(d.kg_snf, 1) : '',
    ...(showStock ? [fmt(d.whole_milk_ob), fmt(d.whole_milk_cb)] : []),
  ];
  const totalCells = (label: string): string[] => [
    label,
    String(total.trips),
    fmt(total.litres),
    fmt(pct(total.kg_fat), 2),
    fmt(pct(total.kg_snf), 2),
    fmt(total.kg_fat, 1),
    fmt(total.kg_snf, 1),
    ...(showStock ? ['', ''] : []),
  ];

  const downloadPdf = () => {
    downloadTableAsPdf({
      title: 'Daily Production Statement',
      subtitle: `Month: ${month}`,
      headers: columns.map((c) => c.en),
      rows: [...days.map(dayCells), totalCells('Total')],
      filename: `Daily_Statement_${month}.pdf`,
    });
  };

  return (
    <Page>
      <PageHeader title={ta ? 'தினசரி பால் & திடப்பொருள் அறிக்கை' : 'Daily Milk & Solids Statement'} subtitle={ta ? 'ஒவ்வொரு நாளும் பி.எம்.சி-களிலிருந்து பெறப்பட்ட பால், கொழுப்பு மற்றும் SNF.' : 'Milk received from the BMCs each day with its fat and SNF. Filled in automatically from the acknowledged quantity (Milk ACK), not the invoice quantity.'} />
      <div className="rf-bar">
        <label className="rf-field">
          {ta ? 'மாதம்' : 'Month'}
          <input type="month" value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} className="rf-input" />
        </label>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button type="button" className="rp-pdf" disabled={busy} onClick={() => void download()}>{busy ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'Excel பதிவிறக்கம்' : 'Download Excel')}</button>
          <button type="button" className="rp-pdf" disabled={busy || loading || days.length === 0} onClick={downloadPdf}>{ta ? 'PDF பதிவிறக்கம்' : 'Download PDF'}</button>
        </div>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading ? (
        <PageLoader />
      ) : (
        <div className="table-scroll" style={{ border: '1px solid var(--border)', borderRadius: 6, background: 'var(--white)' }}>
          <table className="data-grid data-grid--tight">
            <thead>
              <tr>
                {columns.map((c, i) => <th key={c.en} className={i === 0 ? 'l' : undefined}>{ta ? c.ta : c.en}</th>)}
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.date}>
                  {dayCells(d).map((v, i) => <td key={columns[i].en} className={i === 0 ? 'l' : undefined}>{v}</td>)}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                {totalCells(ta ? 'மொத்தம்' : 'Total').map((v, i) => <td key={columns[i].en} className={i === 0 ? 'l' : undefined}>{v}</td>)}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Page>
  );
}
