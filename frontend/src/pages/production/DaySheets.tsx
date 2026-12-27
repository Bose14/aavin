import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, formatNumber, getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner, Loss } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import { Field, FormBar } from '../../components/FormKit';

type Cell = string | number | null;
interface Block { title: string; heads: string[]; rows: Array<{ cells: Cell[]; bold?: boolean }> }
interface Report { union_name: string; title: string; blocks: Block[] }
interface Line { n: number; cells: Cell[]; bold?: boolean }

export interface DaySheet { title: string; subtitle: string; endpoint: string; file: string; empty: string }

// whole numbers stay whole; other figures show up to three decimals (specific gravity keeps four)
const show = (v: Cell) => (typeof v !== 'number' ? v ?? '' : formatNumber(v, Number.isInteger(v) ? 0 : v > 0.9 && v < 1.5 ? 4 : 3));

const isLossRow = (cells: unknown[]) => String(cells[0]).startsWith('Fat loss');

const columns = (heads: string[]): DataColumn<Line>[] => heads.map((header, c) => ({
  key: `c${c}`, header, align: c === 0 ? 'left' : 'right',
  render: (r) => <Loss on={c > 0 && isLossRow(r.cells)}>{r.bold ? <strong>{show(r.cells[c])}</strong> : show(r.cells[c])}</Loss>,
}));

/** A day sheet made of several small tables. The preparation chart and separation ACT pages differ only by config. */
function DaySheetPage({ sheet }: { sheet: DaySheet }) {
  const [date, setDate] = useState(getLocalTodayIso());
  const [rep, setRep] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setRep(null);
    try { setRep((await api.get<Report>(sheet.endpoint, { params: { date } })).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the report.')); }
  }, [date, sheet.endpoint]);
  useEffect(() => { const t = setTimeout(() => void load(), 300); return () => clearTimeout(t); }, [load]);

  const excel = async () => {
    setBusy(true); setError('');
    try { await triggerBlobDownload(`${sheet.endpoint}/xlsx`, { date }, `${sheet.file}_${date}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); } finally { setBusy(false); }
  };
  const pdf = () => {
    if (!rep?.blocks.length) return;
    const [first, ...rest] = rep.blocks.map((b) => ({ title: b.title, headers: b.heads, rows: b.rows.map((r) => r.cells.map(show)) }));
    downloadTableAsPdf({
      isRed: (row, c) => c > 0 && isLossRow(row),
      title: `${rep.title} ${formatDateDDMMYYYY(date)}`,
      heading: [rep.union_name, `${rep.title} - ${formatDateDDMMYYYY(date)}`, first.title],
      headers: first.headers,
      rows: first.rows,
      extraTables: rest,
      filename: `${sheet.file}_${date}.pdf`,
    });
  };

  return (
    <Page>
      <PageHeader title={sheet.title} subtitle={sheet.subtitle}>
        <button className="btn btn-secondary" disabled={busy || !rep?.blocks.length} onClick={() => void excel()}>{busy ? 'Preparing...' : 'Download Excel'}</button>
        <button className="btn btn-primary" disabled={!rep?.blocks.length} onClick={pdf}>Download PDF</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <FormBar onSubmit={(e) => { e.preventDefault(); void load(); }}>
        <Field label="Date" size="sm"><input type="date" className="field-input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      </FormBar>
      {rep && !rep.blocks.length && <p>{sheet.empty}</p>}
      {rep?.blocks.map((b) => (
        <section key={b.title}>
          <h3>{b.title}</h3>
          <DataTable rows={b.rows.map((r, n) => ({ ...r, n }))} columns={columns(b.heads)} getRowKey={(r) => String(r.n)} searchable={false} paginate={false} dense />
        </section>
      ))}
    </Page>
  );
}

const PREP: DaySheet = { title: 'Preparation Chart Report', subtitle: 'The day\'s preparation charts with target, difference and ingredient totals.', endpoint: '/mfg/prep-report', file: 'STD_CALCULATION', empty: 'No preparation chart on this date.' };
const SEP: DaySheet = { title: 'Separation ACT', subtitle: 'Whole milk worked back from the cream of each separation.', endpoint: '/mfg/sep-act', file: 'SEPARATION_ACT', empty: 'No separation on this date.' };
export function PrepReport() { return <DaySheetPage key="prep" sheet={PREP} />; }
export function SepActReport() { return <DaySheetPage key="sep" sheet={SEP} />; }
