import { useCallback, useEffect, useMemo, useState } from 'react';
import { cachedGet } from '../../lib/cachedGet';
import { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { useTranslation } from '../../context/LanguageContext';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner } from '../../components/UiPrimitives';
import { AckRecalc } from '../../components/AckRecalc';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';
import { MAX_DOWNLOAD_DAYS, MAX_VIEW_DAYS, PERIODS, currentPeriod, periodRange, spanDays } from '../../lib/reportPeriods';
import type { PeriodKey } from '../../lib/reportPeriods';

type DateRangePreset = 'today' | 'yesterday' | 'this_week' | 'last_week' | 'this_month' | 'last_month';
type Selection =
  | { mode: 'period'; period: Exclude<PeriodKey, 'custom'> }
  | { mode: 'preset'; preset: DateRangePreset }
  | { mode: 'custom' };

const DATE_RANGE_PRESETS: Array<{ key: DateRangePreset; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'this_week', label: 'This week' },
  { key: 'last_week', label: 'Last week' },
  { key: 'this_month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
];

const shiftIsoDate = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

function presetDateRange(today: string, preset: DateRangePreset): { from: string; to: string } {
  if (preset === 'today') return { from: today, to: today };
  if (preset === 'yesterday') {
    const y = shiftIsoDate(today, -1);
    return { from: y, to: y };
  }
  if (preset === 'this_week') {
    const d = new Date(`${today}T00:00:00Z`);
    const sinceMonday = (d.getUTCDay() + 6) % 7;
    return { from: shiftIsoDate(today, -sinceMonday), to: today };
  }
  if (preset === 'last_week') {
    const d = new Date(`${today}T00:00:00Z`);
    const sinceMonday = (d.getUTCDay() + 6) % 7;
    const thisMonday = shiftIsoDate(today, -sinceMonday);
    return { from: shiftIsoDate(thisMonday, -7), to: shiftIsoDate(thisMonday, -1) };
  }
  if (preset === 'this_month') {
    return { from: `${today.slice(0, 7)}-01`, to: today };
  }
  const [y, m] = today.slice(0, 7).split('-').map(Number);
  const firstOfThisMonth = new Date(Date.UTC(y, m - 1, 1));
  const lastOfPrevMonth = new Date(firstOfThisMonth.getTime() - 86_400_000);
  const prevYm = lastOfPrevMonth.toISOString().slice(0, 7);
  return { from: `${prevYm}-01`, to: lastOfPrevMonth.toISOString().slice(0, 10) };
}

interface AckRow {
  is_total: boolean;
  date: string;
  shift: string;
  route: string;
  code: number | null;
  name: string;
  tanker: string;
  inv_no: string;
  qty: number; fat: number; snf: number; kg: number;
  acked: boolean;
  ack_qty: number | null; ack_fat: number | null; ack_snf: number | null; ack_kg: number | null;
  qty_diff: number | null; diff_fat_kg: number | null; diff_snf_kg: number | null;
  loss_fat: number | null; loss_snf: number | null;
}
interface AckDay { date: string; rows: AckRow[] }

const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const fmt = (v: number | null, dp = 0) => (v == null ? '' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));

const HEAD = ['Shift', 'Route', 'Code', 'BMC / CC', 'Tanker', 'Inv no.', 'Sent L', 'Fat %', 'SNF %', 'Sent kg', 'Ack L', 'Ack Fat %', 'Ack SNF %', 'Ack kg', 'Qty diff L', 'Fat diff kg', 'SNF diff kg', 'Net loss Fat', 'Net loss SNF'];

const cell = { padding: '4px 8px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' as const, textAlign: 'right' as const };
const left = { ...cell, textAlign: 'left' as const };

export default function AdminMilkAck() {
  const { t, lang } = useTranslation();
  const today = getLocalTodayIso();
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [selection, setSelection] = useState<Selection>({ mode: 'period', period: currentPeriod(today) });
  const [customFrom, setCustomFrom] = useState(`${today.slice(0, 7)}-01`);
  const [customTo, setCustomTo] = useState(today);
  const [days, setDays] = useState<AckDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const range = useMemo(() => {
    if (selection.mode === 'custom') return { from: customFrom, to: customTo };
    if (selection.mode === 'preset') return presetDateRange(today, selection.preset);
    return periodRange(month, selection.period);
  }, [selection, month, today, customFrom, customTo]);
  const span = spanDays(range.from, range.to);
  const invalid = !range.from || !range.to || range.from > range.to;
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
      const res = await cachedGet<{ days: AckDay[] }>('/receipts/ack', { from: range.from, to: range.to });
      setDays(res.data.days ?? []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the report.'));
      setDays([]);
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to, invalid, tooLongToView]);

  useEffect(() => { void load(); }, [load]);

  const download = async (key: string, from: string, to: string) => {
    setBusy(key);
    setError('');
    try {
      await triggerBlobDownload('/receipts/ack/xlsx', { from, to }, `Milk_Ack_${from}_to_${to}.xlsx`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    } finally {
      setBusy('');
    }
  };

  const input = { height: 32, padding: '2px 6px', fontSize: '0.85rem', borderRadius: 4, border: '1px solid #cbd5e1' };

  const downloadPdf = async () => {
    setBusy('pdf');
    setError('');
    try {
      const ackDays = !tooLongToView && days.length > 0
        ? days
        : ((await cachedGet<{ days: AckDay[] }>('/receipts/ack', { from: range.from, to: range.to })).data.days ?? []);
      const rows = ackDays.flatMap((d) =>
        d.rows.map((r) => [
          r.is_total ? `TOTAL ${ddmmyyyy(d.date)}` : r.shift,
          r.route,
          r.code ?? '',
          r.name,
          r.tanker,
          r.inv_no,
          fmt(r.qty),
          fmt(r.fat, 1),
          fmt(r.snf, 2),
          fmt(r.kg, 1),
          r.acked ? fmt(r.ack_qty) : '',
          r.acked ? fmt(r.ack_fat, 1) : '',
          r.acked ? fmt(r.ack_snf, 2) : '',
          r.acked ? fmt(r.ack_kg, 1) : '',
          fmt(r.qty_diff),
          fmt(r.diff_fat_kg, 2),
          fmt(r.diff_snf_kg, 2),
          fmt(r.loss_fat, 2),
          fmt(r.loss_snf, 2),
        ]),
      );
      downloadTableAsPdf({
        title: 'Milk Ack Report',
        subtitle: `Period: ${ddmmyyyy(range.from)} to ${ddmmyyyy(range.to)}`,
        headers: HEAD,
        rows,
        filename: `Milk_Ack_${range.from}_to_${range.to}.pdf`,
      });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    } finally {
      setBusy('');
    }
  };

  return (
    <Page>
      <PageHeader title={t('navMilkAckReport')} subtitle={lang === 'ta' ? 'ஒவ்வொரு பி.எம்.சி-யும் டேங்கரில் அனுப்பிய பால், பண்ணை ஒப்புதல் அளித்தது மற்றும் விதிமுறைகளின்படி இழப்பு.' : 'What each BMC sent on the tanker, what the union acknowledged, and the loss against the allowed norms.'} />
      <AckRecalc />

      <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', margin: '12px 0 8px' }}>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          {lang === 'ta' ? 'மாதம்' : 'Month'}
          <input
            type="month"
            value={month}
            max={today.slice(0, 7)}
            onChange={(e) => {
              if (!e.target.value) return;
              setMonth(e.target.value);
              if (selection.mode !== 'period') setSelection({ mode: 'period', period: '1-10' });
            }}
            style={input}
          />
        </label>
        {PERIODS.map((p) => {
          const active = selection.mode === 'period' && selection.period === p.key;
          return (
            <button
              key={p.key}
              type="button"
              className={`rp-chip${active ? ' active' : ''}`}
              onClick={() => setSelection({ mode: 'period', period: p.key as Exclude<PeriodKey, 'custom'> })}
            >
              {p.label}
            </button>
          );
        })}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="rp-pdf"
            disabled={!!busy || invalid || tooLongToDownload}
            onClick={() => void download('current', range.from, range.to)}
          >
              {busy === 'current' ? (lang === 'ta' ? 'தயாராகிறது…' : 'Preparing…') : (lang === 'ta' ? 'Excel பதிவிறக்கம்' : 'Download Excel')}
          </button>
          <button
            type="button"
            className="rp-pdf"
            disabled={!!busy || invalid || tooLongToDownload}
            onClick={() => void downloadPdf()}
          >
            {busy === 'pdf' ? (lang === 'ta' ? 'தயாராகிறது…' : 'Preparing…') : (lang === 'ta' ? 'PDF பதிவிறக்கம்' : 'Download PDF')}
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gap: 6, margin: '4px 0 8px' }}>
        <span style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
          {lang === 'ta' ? 'தேதி வரம்பு' : 'DATE RANGE'}
        </span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {DATE_RANGE_PRESETS.map((p) => {
            const active = selection.mode === 'preset' && selection.preset === p.key;
            return (
              <button
                key={p.key}
                type="button"
                className={`rp-chip${active ? ' active' : ''}`}
                onClick={() => setSelection({ mode: 'preset', preset: p.key })}
              >
                {p.label}
              </button>
            );
          })}
          <button
            type="button"
            className={`rp-chip${selection.mode === 'custom' ? ' active' : ''}`}
            onClick={() => setSelection({ mode: 'custom' })}
          >
            {lang === 'ta' ? 'தேதி தேர்வு' : 'Custom'}
          </button>
          {selection.mode === 'custom' && (
            <>
              <input type="date" value={customFrom} max={customTo || today} onChange={(e) => setCustomFrom(e.target.value)} style={input} aria-label={lang === 'ta' ? 'தொடக்கம்' : 'From'} />
              <input type="date" value={customTo} min={customFrom} max={today} onChange={(e) => setCustomTo(e.target.value)} style={input} aria-label={lang === 'ta' ? 'முடிவு' : 'To'} />
            </>
          )}
        </div>
      </div>
      <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '0 0 12px' }}>
        {lang === 'ta' ? 'பதிவிறக்கங்கள் 1 ஆண்டு வரை இருக்கலாம். கீழே உள்ள அட்டவணை 31 நாட்கள் வரை காண்பிக்கும்.' : 'Downloads can cover up to a year. The table below shows up to 31 days (not shown for Full year).'}
      </p>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {invalid && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{lang === 'ta' ? 'தொடக்க தேதி முடிவு தேதிக்கு முன் இருக்க வேண்டும்.' : 'The From date must be on or before the To date.'}</p>}
      {tooLongToDownload && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{lang === 'ta' ? 'ஒரு நேரத்தில் அதிகபட்சம் 1 ஆண்டு (366 நாட்கள்) தேர்வு செய்யவும்.' : 'Choose at most a year (366 days) at a time.'}</p>}
      {tooLongToView && !tooLongToDownload && <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{lang === 'ta' ? '31 நாட்களுக்கு மேல் உள்ளதால் அட்டவணை காட்டப்படவில்லை. மேலே Excel பதிவிறக்கம் செய்யவும்.' : 'This range is longer than 31 days, so the table is not shown. Use Download Excel above.'}</p>}
      {loading && <PageLoader />}
      {!loading && !error && !invalid && !tooLongToView && days.length === 0 && <p style={{ color: 'var(--text-muted)' }}>{lang === 'ta' ? `${ddmmyyyy(range.from)} – ${ddmmyyyy(range.to)} காலத்திற்கு டேங்கர் அனுப்புதல் இல்லை.` : `No tanker dispatches for ${ddmmyyyy(range.from)} – ${ddmmyyyy(range.to)}.`}</p>}

      {!loading && days.map((day) => (
        <section key={day.date} style={{ marginBottom: 24 }}>
          <h3 style={{ fontSize: '0.95rem', margin: '0 0 6px' }}>{ddmmyyyy(day.date)}</h3>
          <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--white)' }}>
            <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: '0.8rem' }}>
              <thead>
                <tr style={{ background: 'var(--bg)' }}>
                  {HEAD.map((h, i) => (
                    <th key={h} style={{ ...cell, textAlign: i >= 6 ? 'right' : 'left', fontWeight: 600, whiteSpace: 'normal' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {day.rows.map((r, idx) => (
                  <tr key={`${r.date}-${idx}`} style={{ fontWeight: r.is_total ? 700 : 400, background: r.is_total ? 'var(--primary-light)' : undefined }}>
                    <td style={left}>{r.shift}</td>
                    <td style={left}>{r.route}</td>
                    <td style={left}>{r.code ?? ''}</td>
                    <td style={left}>{r.name}</td>
                    <td style={left}>{r.tanker}</td>
                    <td style={left}>{r.inv_no}</td>
                    <td style={cell}>{fmt(r.qty)}</td>
                    <td style={cell}>{fmt(r.fat, 2)}</td>
                    <td style={cell}>{fmt(r.snf, 2)}</td>
                    <td style={cell}>{fmt(r.kg)}</td>
                    <td style={cell}>{fmt(r.ack_qty)}</td>
                    <td style={cell}>{fmt(r.ack_fat, 2)}</td>
                    <td style={cell}>{fmt(r.ack_snf, 2)}</td>
                    <td style={cell}>{fmt(r.ack_kg)}</td>
                    <td style={{ ...cell, color: (r.qty_diff ?? 0) < 0 ? 'var(--danger)' : undefined }}>{fmt(r.qty_diff, 1)}</td>
                    <td style={cell}>{fmt(r.diff_fat_kg, 1)}</td>
                    <td style={cell}>{fmt(r.diff_snf_kg, 1)}</td>
                    <td style={{ ...cell, color: (r.loss_fat ?? 0) < 0 ? 'var(--danger)' : undefined }}>{fmt(r.loss_fat, 1)}</td>
                    <td style={{ ...cell, color: (r.loss_snf ?? 0) < 0 ? 'var(--danger)' : undefined }}>{fmt(r.loss_snf, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {!loading && days.length > 0 && (
        <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>The Excel file carries every column of the MILK ACK sheet (kg, specific gravity, norms and loss).</p>
      )}
    </Page>
  );
}
