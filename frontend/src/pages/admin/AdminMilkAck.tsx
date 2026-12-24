import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { cachedGet } from '../../lib/cachedGet';
import { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload, ddmmyyyy } from '../../lib/format';
import { useTranslation } from '../../context/LanguageContext';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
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

/** Every descriptive column can be filtered; the keys are the API's query parameters. */
const FILTERS = [
  { key: 'shift', label: 'Shift' }, { key: 'kind', label: 'BMC / CC' }, { key: 'route', label: 'Route' }, { key: 'milk_type', label: 'Milk type' },
  { key: 'team', label: 'Team' }, { key: 'code', label: 'Code' }, { key: 'name', label: 'BMC / CC name' }, { key: 'dest', label: 'Destination' },
  { key: 'tanker', label: 'Tanker' }, { key: 'inv_no', label: 'Inv no.' },
] as const;
type Filters = Record<string, string>;
interface AckResponse { days: AckDay[]; options?: Record<string, string[]> }

interface AckRow {
  is_total: boolean;
  date: string;
  shift: string;
  dest: string;
  route: string;
  code: number | null;
  name: string;
  tanker: string;
  inv_no: string;
  qty: number; fat: number; snf: number; kg: number;
  acked: boolean;
  ack_qty: number | null; ack_fat: number | null; ack_snf: number | null; ack_kg: number | null;
  qty_diff: number | null; diff_fat_kg: number | null; diff_snf_kg: number | null;
  above_fat: number | null; above_snf: number | null;
  loss_fat: number | null; loss_snf: number | null;
}
interface AckDay { date: string; rows: AckRow[] }

const fmt = (v: number | null, dp = 0) => (v == null ? '' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));

const HEAD = ['Shift', 'Route', 'Code', 'BMC / CC', 'Dest', 'Tanker', 'Inv no.', 'Sent L', 'Fat %', 'SNF %', 'Sent kg', 'Ack L', 'Ack Fat %', 'Ack SNF %', 'Ack kg', 'Qty diff L', 'Fat diff kg', 'SNF diff kg', 'Net loss Fat', 'Net loss SNF', 'Excess/Short Fat', 'Excess/Short SNF'];

const signed = (v: number | null, dp = 2) => ((v ?? 0) > 0 ? `+${fmt(v, dp)}` : fmt(v, dp));
const neg = (v: number | null) => ((v ?? 0) < 0 ? 'var(--danger)' : undefined);
const textCol = (i: number, get: (r: AckRow) => string | number): DataColumn<AckRow> => ({ key: HEAD[i], header: HEAD[i], render: (r) => get(r) });
const numCol = (i: number, get: (r: AckRow) => number | null, dp: number, red = false): DataColumn<AckRow> => ({
  key: HEAD[i], header: HEAD[i], align: 'right', render: (r) => (red ? <span style={{ color: neg(get(r)) }}>{fmt(get(r), dp)}</span> : fmt(get(r), dp)),
});
const excessCol = (i: number, get: (r: AckRow) => number | null): DataColumn<AckRow> => ({
  key: HEAD[i], header: HEAD[i], align: 'right', render: (r) => <span style={{ color: neg(get(r)) }}>{signed(get(r), 1)}</span>,
});
const ACK_COLUMNS: DataColumn<AckRow>[] = [
  textCol(0, (r) => r.shift), textCol(1, (r) => r.route), textCol(2, (r) => r.code ?? ''), textCol(3, (r) => r.name), textCol(4, (r) => r.dest), textCol(5, (r) => r.tanker), textCol(6, (r) => r.inv_no),
  numCol(7, (r) => r.qty, 0), numCol(8, (r) => r.fat, 2), numCol(9, (r) => r.snf, 2), numCol(10, (r) => r.kg, 0),
  numCol(11, (r) => r.ack_qty, 0), numCol(12, (r) => r.ack_fat, 2), numCol(13, (r) => r.ack_snf, 2), numCol(14, (r) => r.ack_kg, 0),
  numCol(15, (r) => r.qty_diff, 1, true), numCol(16, (r) => r.diff_fat_kg, 1), numCol(17, (r) => r.diff_snf_kg, 1),
  numCol(18, (r) => r.loss_fat, 1, true), numCol(19, (r) => r.loss_snf, 1, true),
  excessCol(20, (r) => r.above_fat), excessCol(21, (r) => r.above_snf),
];



export default function AdminMilkAck() {
  const { t, lang } = useTranslation();
  const today = getLocalTodayIso();
  // ?from=&to= (the View button on Tanker Records) opens that range
  const [params] = useSearchParams();
  const linkFrom = params.get('from');
  const linkTo = params.get('to');
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [selection, setSelection] = useState<Selection>(linkFrom && linkTo ? { mode: 'custom' } : { mode: 'period', period: currentPeriod(today) });
  const [customFrom, setCustomFrom] = useState(linkFrom || `${today.slice(0, 7)}-01`);
  const [customTo, setCustomTo] = useState(linkTo || today);
  const [filters, setFilters] = useState<Filters>({});
  const [options, setOptions] = useState<Record<string, string[]>>({});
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
      const res = await cachedGet<AckResponse>('/receipts/ack', { from: range.from, to: range.to, ...filters });
      setDays(res.data.days ?? []);
      setOptions(res.data.options ?? {});
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the report.'));
      setDays([]);
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to, filters, invalid, tooLongToView]);

  useEffect(() => { void load(); }, [load]);

  const download = async (key: string, from: string, to: string) => {
    setBusy(key);
    setError('');
    try {
      await triggerBlobDownload('/receipts/ack/xlsx', { from, to, ...filters }, `Milk_Ack_${from}_to_${to}.xlsx`);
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
      const res = await cachedGet<{ title?: string; columns?: string[]; widths?: number[]; rows?: (string | number | null)[][] }>(
        '/receipts/ack/xlsx',
        { from: range.from, to: range.to, format: 'json', ...filters },
      );
      if (Array.isArray(res.data?.columns) && Array.isArray(res.data?.rows)) {
        downloadTableAsPdf({
          title: res.data.title || `MILK DISPOSAL AND ACKNOWLEDGEMENT STATEMENT ${range.from} TO ${range.to}`,
          headers: res.data.columns,
          colWidths: res.data.widths,
          rows: res.data.rows,
          filename: `Milk_Ack_${range.from}_to_${range.to}.pdf`,
        });
        return;
      }
      // Fallback if backend has not been restarted yet for /receipts/ack/xlsx?format=json
      const ackDays = !tooLongToView && days.length > 0
        ? days
        : ((await cachedGet<AckResponse>('/receipts/ack', { from: range.from, to: range.to, ...filters })).data.days ?? []);
      const rows = ackDays.flatMap((d) =>
        d.rows.map((r) => [
          r.is_total ? `TOTAL ${ddmmyyyy(d.date)}` : r.shift,
          r.route, r.code ?? '', r.name, r.dest, r.tanker, r.inv_no,
          fmt(r.qty), fmt(r.fat, 1), fmt(r.snf, 2), fmt(r.kg, 1),
          r.acked ? fmt(r.ack_qty) : '', r.acked ? fmt(r.ack_fat, 1) : '', r.acked ? fmt(r.ack_snf, 2) : '', r.acked ? fmt(r.ack_kg, 1) : '',
          fmt(r.qty_diff), fmt(r.diff_fat_kg, 2), fmt(r.diff_snf_kg, 2), signed(r.above_fat), signed(r.above_snf),
        ]),
      );
      downloadTableAsPdf({
        title: `MILK DISPOSAL AND ACKNOWLEDGEMENT STATEMENT ${range.from} TO ${range.to}`,
        // downloads leave out Net Loss and keep Excess (+) / Short (-)
        headers: [...HEAD.slice(0, -4), ...HEAD.slice(-2)],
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

      <div className="rf-bar">
        <label className="rf-field">
          {lang === 'ta' ? 'மாதம்' : 'Month'}
          <input
            type="month"
            value={month}
            max={today.slice(0, 7)}
            onChange={(e) => {
              if (!e.target.value) return;
              setMonth(e.target.value);
              if (selection.mode !== 'period') setSelection({ mode: 'period', period: '1-10' });
            }} className="rf-input"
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
              <input type="date" value={customFrom} max={customTo || today} onChange={(e) => setCustomFrom(e.target.value)} className="rf-input" aria-label={lang === 'ta' ? 'தொடக்கம்' : 'From'} />
              <input type="date" value={customTo} min={customFrom} max={today} onChange={(e) => setCustomTo(e.target.value)} className="rf-input" aria-label={lang === 'ta' ? 'முடிவு' : 'To'} />
            </>
          )}
        </div>
      </div>
      <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '0 0 12px' }}>
        {lang === 'ta' ? 'பதிவிறக்கங்கள் 1 ஆண்டு வரை இருக்கலாம். கீழே உள்ள அட்டவணை 31 நாட்கள் வரை காண்பிக்கும்.' : 'Downloads can cover up to a year. The table below shows up to 31 days (not shown for Full year).'}
      </p>

      <div className="rf-bar">
        {FILTERS.map((f) => (
          <label key={f.key} className="rf-field">
            {f.label}
            <select className="rf-input" value={filters[f.key] ?? ''} onChange={(e) => setFilters(({ [f.key]: _old, ...rest }) => (e.target.value ? { ...rest, [f.key]: e.target.value } : rest))}>
              <option value="">All</option>
              {[...new Set([...(options[f.key] ?? []), ...(filters[f.key] ? [filters[f.key]] : [])])].map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
        ))}
        {Object.keys(filters).length > 0 && <button type="button" className="rp-chip" onClick={() => setFilters({})}>Clear filters</button>}
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {invalid && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{lang === 'ta' ? 'தொடக்க தேதி முடிவு தேதிக்கு முன் இருக்க வேண்டும்.' : 'The From date must be on or before the To date.'}</p>}
      {tooLongToDownload && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{lang === 'ta' ? 'ஒரு நேரத்தில் அதிகபட்சம் 1 ஆண்டு (366 நாட்கள்) தேர்வு செய்யவும்.' : 'Choose at most a year (366 days) at a time.'}</p>}
      {tooLongToView && !tooLongToDownload && <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{lang === 'ta' ? '31 நாட்களுக்கு மேல் உள்ளதால் அட்டவணை காட்டப்படவில்லை. மேலே Excel பதிவிறக்கம் செய்யவும்.' : 'This range is longer than 31 days, so the table is not shown. Use Download Excel above.'}</p>}
      {loading && <PageLoader />}
      {!loading && !error && !invalid && !tooLongToView && days.length === 0 && Object.keys(filters).length > 0 && <p style={{ color: 'var(--text-muted)' }}>No lines match these filters.</p>}
      {!loading && !error && !invalid && !tooLongToView && days.length === 0 && Object.keys(filters).length === 0 && <p style={{ color: 'var(--text-muted)' }}>{lang === 'ta' ? `${ddmmyyyy(range.from)} – ${ddmmyyyy(range.to)} காலத்திற்கு டேங்கர் அனுப்புதல் இல்லை.` : `No tanker dispatches for ${ddmmyyyy(range.from)} – ${ddmmyyyy(range.to)}.`}</p>}

      {!loading && days.map((day) => (
        <section key={day.date} style={{ marginBottom: 24 }}>
          <h3 style={{ fontSize: '0.95rem', margin: '0 0 6px' }}>{ddmmyyyy(day.date)}</h3>
          <DataTable
            rows={day.rows}
            columns={ACK_COLUMNS}
            getRowKey={(r) => `${r.date}-${day.rows.indexOf(r)}`}
            getRowClassName={(r) => (r.is_total ? 'dt-row-total' : '')}
            searchable={false}
            paginate={false}
            dense
          />
        </section>
      ))}
      {!loading && days.length > 0 && (
        <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>The Excel file carries every column of the MILK ACK sheet (kg, specific gravity, norms and loss).</p>
      )}
    </Page>
  );
}
