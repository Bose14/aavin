import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, formatNumber, getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner, Loss } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import { Field, FormBar } from '../../components/FormKit';
import MilkRecEntriesForm from '../../components/MilkRecEntriesForm';
import type { Entries } from '../../components/MilkRecEntriesForm';

interface Cell { v: string | number | null; bold?: boolean; red?: boolean }
interface Block { title: string; from: number; to: number; cols: string[] }
interface Report { title: string; date: string; rows: number; cells: Record<string, Cell>; blocks: Block[]; counted: boolean; entries: Entries; entries_ready: boolean }

const COLS = Array.from({ length: 32 }, (_, i) => (i < 26 ? String.fromCharCode(65 + i) : `A${String.fromCharCode(39 + i)}`));
const show = (c?: Cell) => {
  if (!c || c.v == null) return '';
  return typeof c.v === 'number' ? formatNumber(c.v, Number.isInteger(c.v) ? 0 : 2) : c.v;
};

/** One table of the sheet. Its first row is the column headings unless that row already holds figures. */
function BlockTable({ rep, block }: { rep: Report; block: Block }) {
  const cell = (col: string, row: number) => rep.cells[`${col}${row}`];
  const headed = block.cols.every((c) => typeof cell(c, block.from)?.v !== 'number');
  const rows = Array.from({ length: block.to - block.from + 1 - (headed ? 1 : 0) }, (_, i) => block.from + i + (headed ? 1 : 0))
    .filter((row) => block.cols.some((c) => cell(c, row) && cell(c, row).v !== ''));
  const columns: DataColumn<number>[] = block.cols.map((col) => ({
    key: col,
    header: headed ? show(cell(col, block.from)) : '',
    align: rows.some((r) => typeof cell(col, r)?.v === 'number') ? 'right' : undefined,
    render: (r) => <Loss on={!!cell(col, r)?.red}>{cell(col, r)?.bold ? <strong>{show(cell(col, r))}</strong> : show(cell(col, r))}</Loss>,
  }));
  return (
    <section style={{ minWidth: 0 }}>
      <h3 style={{ fontSize: '0.9rem', margin: '0 0 6px' }}>{block.title}</h3>
      <DataTable rows={rows} columns={columns} getRowKey={(r) => String(r)} searchable={false} paginate={false} dense />
    </section>
  );
}

/** The plant's daily Milk Details & Disposal Account sheet, filled from the entries already made. */
export default function MilkRecReport() {
  const [date, setDate] = useState(getLocalTodayIso());
  const [rep, setRep] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setRep(null);
    try { setRep((await api.get<Report>('/mfg/milk-rec', { params: { date } })).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the report.')); }
  }, [date]);
  useEffect(() => { const t = setTimeout(() => void load(), 300); return () => clearTimeout(t); }, [load]);

  const excel = async () => {
    setBusy(true); setError('');
    try { await triggerBlobDownload('/mfg/milk-rec/xlsx', { date }, `MILK_REC_DIS_${date}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); } finally { setBusy(false); }
  };
  // the whole sheet as one grid, so the blocks keep their places
  const pdf = () => {
    if (!rep) return;
    const table = Array.from({ length: rep.rows - 5 }, (_, i) => COLS.map((c) => show(rep.cells[`${c}${i + 6}`])));
    downloadTableAsPdf({
      isRed: (row, c) => !!rep.cells[`${COLS[c]}${table.indexOf(row as string[]) + 6}`]?.red,
      title: `Milk Disposal Account ${formatDateDDMMYYYY(date)}`,
      heading: [rep.title, `DATE: ${formatDateDDMMYYYY(date)}`],
      headers: COLS.map((c) => show(rep.cells[`${c}5`])),
      rows: table,
      filename: `MILK_REC_DIS_${date}.pdf`,
    });
  };

  return (
    <Page>
      <PageHeader title="Milk Disposal Account" subtitle="Milk receipt, sales, stock and separation for one day, laid out as the MILK-REC-DIS sheet.">
        <button className="btn btn-secondary" disabled={busy || !rep} onClick={() => void excel()}>{busy ? 'Preparing...' : 'Download Excel'}</button>
        <button className="btn btn-primary" disabled={!rep} onClick={pdf}>Download PDF</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <FormBar onSubmit={(e) => { e.preventDefault(); void load(); }}>
        <Field label="Date" size="sm"><input type="date" className="field-input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      </FormBar>
      {rep && <div style={{ textAlign: 'center', fontWeight: 700, margin: '14px 0 6px' }}>{rep.title}</div>}
      {rep && !rep.counted && <p style={{ color: 'var(--text-muted)' }}>No day-close count for this date: stock is the book balance and gain / loss is left blank.</p>}
      {rep && (
        <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 460px), 1fr))', alignItems: 'start' }}>
          {rep.blocks.map((b) => <BlockTable key={b.title} rep={rep} block={b} />)}
        </div>
      )}
      {rep && <MilkRecEntriesForm key={rep.date} date={rep.date} saved={rep.entries} ready={rep.entries_ready} onSaved={() => void load()} />}
    </Page>
  );
}
