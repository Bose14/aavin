import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';
import { useTranslation } from '../../context/LanguageContext';

interface Day {
  date: string; trips: number; litres: number; fat_pct: number; snf_pct: number; kg_fat: number; kg_snf: number;
  whole_milk_ob: number | null; whole_milk_cb: number | null;
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const fmt = (v: number | null, dp = 0) => (v == null ? '' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
const cell = { padding: '4px 8px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' as const, textAlign: 'right' as const };
const left = { ...cell, textAlign: 'left' as const };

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
  const input = { height: 32, padding: '2px 6px', fontSize: '0.85rem', borderRadius: 4, border: '1px solid #cbd5e1' };

  const downloadPdf = () => {
    const headers = [
      'Date',
      'Loads',
      'Milk received (L)',
      'Fat %',
      'SNF %',
      'Fat (kg)',
      'SNF (kg)',
      ...(showStock ? ['Whole milk O/B (L)', 'Whole milk C/B (L)'] : []),
    ];
    const rows = [
      ...days.map((d) => [
        ddmm(d.date),
        d.trips || '',
        d.litres ? fmt(d.litres) : '',
        d.litres ? fmt(d.fat_pct, 2) : '',
        d.litres ? fmt(d.snf_pct, 2) : '',
        d.litres ? fmt(d.kg_fat, 1) : '',
        d.litres ? fmt(d.kg_snf, 1) : '',
        ...(showStock ? [fmt(d.whole_milk_ob), fmt(d.whole_milk_cb)] : []),
      ]),
      [
        'Total',
        total.trips,
        fmt(total.litres),
        fmt(pct(total.kg_fat), 2),
        fmt(pct(total.kg_snf), 2),
        fmt(total.kg_fat, 1),
        fmt(total.kg_snf, 1),
        ...(showStock ? ['', ''] : []),
      ],
    ];
    downloadTableAsPdf({
      title: 'Daily Production Statement',
      subtitle: `Month: ${month}`,
      headers,
      rows,
      filename: `Daily_Statement_${month}.pdf`,
    });
  };

  return (
    <Page>
      <PageHeader title={ta ? 'தினசரி பால் & திடப்பொருள் அறிக்கை' : 'Daily Milk & Solids Statement'} subtitle={ta ? 'ஒவ்வொரு நாளும் பி.எம்.சி-களிலிருந்து பெறப்பட்ட பால், கொழுப்பு மற்றும் SNF.' : 'Milk received from the BMCs each day with its fat and SNF. Filled in automatically from the acknowledged quantity (Milk ACK), not the invoice quantity.'} />
      <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', margin: '12px 0' }}>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          {ta ? 'மாதம்' : 'Month'}
          <input type="month" value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} style={input} />
        </label>
        <button type="button" className="rp-pdf" disabled={busy} onClick={() => void download()}>{busy ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'Excel பதிவிறக்கம்' : 'Download Excel')}</button>
        <button type="button" className="rp-pdf" disabled={busy || loading || days.length === 0} onClick={downloadPdf}>{ta ? 'PDF பதிவிறக்கம்' : 'Download PDF'}</button>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading ? (
        <PageLoader />
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', fontSize: '0.85rem' }}>
            <thead>
              <tr>
                {['Date', 'Loads', 'Milk received (L)', 'Fat %', 'SNF %', 'Fat (kg)', 'SNF (kg)', ...(showStock ? ['Whole milk O/B (L)', 'Whole milk C/B (L)'] : [])].map((h, i) => (
                  <th key={h} style={{ ...(i === 0 ? left : cell), fontWeight: 600, background: 'var(--surface-2, #f1f5f9)' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.date}>
                  <td style={left}>{ddmm(d.date)}</td>
                  <td style={cell}>{d.trips || ''}</td>
                  <td style={cell}>{d.litres ? fmt(d.litres) : ''}</td>
                  <td style={cell}>{d.litres ? fmt(d.fat_pct, 2) : ''}</td>
                  <td style={cell}>{d.litres ? fmt(d.snf_pct, 2) : ''}</td>
                  <td style={cell}>{d.litres ? fmt(d.kg_fat, 1) : ''}</td>
                  <td style={cell}>{d.litres ? fmt(d.kg_snf, 1) : ''}</td>
                  {showStock && <><td style={cell}>{fmt(d.whole_milk_ob)}</td><td style={cell}>{fmt(d.whole_milk_cb)}</td></>}
                </tr>
              ))}
              <tr style={{ fontWeight: 700 }}>
                <td style={left}>Total</td>
                <td style={cell}>{total.trips}</td>
                <td style={cell}>{fmt(total.litres)}</td>
                <td style={cell}>{fmt(pct(total.kg_fat), 2)}</td>
                <td style={cell}>{fmt(pct(total.kg_snf), 2)}</td>
                <td style={cell}>{fmt(total.kg_fat, 1)}</td>
                <td style={cell}>{fmt(total.kg_snf, 1)}</td>
                {showStock && <><td style={cell} /><td style={cell} /></>}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
