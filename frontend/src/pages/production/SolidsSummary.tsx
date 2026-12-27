import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, formatNumber, getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner, Loss } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import { Field, FormBar } from '../../components/FormKit';

interface Row { label: string; kind: string; l: number | null; kg: number | null; fat_pct: number | null; snf_pct: number | null; sg: number | null; kg_fat: number | null; kg_snf: number | null }
interface Amount { l: number; kg: number; fat: number; snf: number }
interface Entry { line: string; label: string; kg_only: boolean; qty: string; fat_pct: string; snf_pct: string; book_qty: number }
interface Report {
  date: string; from: string; union_name: string; opening_from: string; entry_ready: boolean; closing_entered: boolean; closing_entry: Entry[];
  inflow: Row[]; outflow: Row[];
  summary: { inflow: Amount; outflow: Amount | null; variance: Amount | null; fat_pct: number | null; snf_pct: number | null };
}
interface Line { n: number; left?: Row; right?: Row }
type Half = 'left' | 'right';

const FIELDS: Array<[keyof Row, string, number]> = [
  ['l', 'Milk (Lit)', 0], ['kg', 'Milk (Kg)', 0], ['fat_pct', 'Avg Fat %', 2], ['snf_pct', 'Avg SNF %', 2], ['sg', 'Sp. Gr', 3], ['kg_fat', 'Kg Fat', 3], ['kg_snf', 'Kg SNF', 3],
];
const text = (x: Row | undefined, key: keyof Row, dp: number) => (x?.[key] == null ? '' : formatNumber(Number(x[key]), dp));
const show = (x: Row | undefined, value: string) => (!x || x.kind === 'line' ? value : <strong>{value}</strong>);
const columns = (half: Half, header: string): DataColumn<Line>[] => [
  { key: `${half}-label`, header, render: (r) => show(r[half], r[half]?.label ?? '') },
  ...FIELDS.map(([key, title, dp]): DataColumn<Line> => ({ key: `${half}-${key}`, header: title, align: 'right', render: (r) => show(r[half], text(r[half], key, dp)) })),
];
const COLUMNS = [...columns('left', 'Inflow'), ...columns('right', 'Outflow')];
const TITLE = 'MILK TOTAL SOLIDS REPORT';

/** The union's total solids sheet: opening and receipts against sales, disposals and closing stock, for a day or the month so far. */
export default function SolidsSummary() {
  const [date, setDate] = useState(getLocalTodayIso());
  const [period, setPeriod] = useState('day');
  const [rep, setRep] = useState<Report | null>(null);
  const [entry, setEntry] = useState<Entry[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setRep(null);
    try {
      const data = (await api.get<Report>('/mfg/solids', { params: { date, period } })).data;
      setRep(data); setEntry(data.closing_entry); setError('');
    } catch (err) { setError(getApiErrorMessage(err, 'Could not load the report.')); }
  }, [date, period]);
  useEffect(() => { const t = setTimeout(() => void load(), 300); return () => clearTimeout(t); }, [load]);

  const set = (line: string, key: 'qty' | 'fat_pct' | 'snf_pct', value: string) => {
    setNote(''); setEntry((all) => all.map((e) => (e.line === line ? { ...e, [key]: value } : e)));
  };
  const save = async () => {
    setBusy(true); setError(''); setNote('');
    try {
      await api.put(`/mfg/solids/closing/${date}`, { lines: entry });
      await load();
      setNote('Closing stock saved.');
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save the closing stock.')); } finally { setBusy(false); }
  };
  const excel = async () => {
    setBusy(true); setError('');
    try { await triggerBlobDownload('/mfg/solids/xlsx', { date, period }, `Total_Solids_${date}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); } finally { setBusy(false); }
  };

  const lines: Line[] = rep ? Array.from({ length: Math.max(rep.inflow.length, rep.outflow.length) }, (_, n) => ({ n, left: rep.inflow[n], right: rep.outflow[n] })) : [];
  const dates = rep ? (rep.from === rep.date ? formatDateDDMMYYYY(rep.date) : `${formatDateDDMMYYYY(rep.from)} to ${formatDateDDMMYYYY(rep.date)}`) : '';
  const reconciliation = rep ? ([['Total Inflow', rep.summary.inflow], ['Total Outflow', rep.summary.outflow], ['Variance / Gain (Outflow - Inflow)', rep.summary.variance]] as const)
    .map(([label, a]) => ({ label: label as string, cells: a ? [formatNumber(a.l, 0), formatNumber(a.kg, 0), formatNumber(a.fat, 3), formatNumber(a.snf, 3)] : ['', '', '', ''] })) : [];
  if (rep) reconciliation.push({ label: 'Variance %', cells: ['', '', rep.summary.fat_pct == null ? '' : formatNumber(rep.summary.fat_pct, 3), rep.summary.snf_pct == null ? '' : formatNumber(rep.summary.snf_pct, 3)] });

  // gain or loss is outflow less inflow, so a figure below zero is a loss
  const isLoss = (label: unknown) => String(label).startsWith('Variance');
  const pdf = () => {
    if (!rep) return;
    const heads = FIELDS.map((f) => f[1]);
    const cells = (x?: Row) => [x?.label ?? '', ...FIELDS.map(([key, , dp]) => text(x, key, dp))];
    downloadTableAsPdf({
      isRed: (row, c) => isLoss(row[0]) && String(row[c]).startsWith('-'),
      title: `Total Solids ${formatDateDDMMYYYY(rep.date)}`,
      heading: [rep.union_name, `${TITLE} - ${dates}`],
      headers: ['Inflow', ...heads, 'Outflow', ...heads],
      rows: [...lines.map((r) => [...cells(r.left), ...cells(r.right)]), ...reconciliation.map((r) => [r.label, ...r.cells])],
      filename: `Total_Solids_${rep.date}.pdf`,
    });
  };

  return (
    <Page>
      <PageHeader title="Total Solids Summary" subtitle="Opening stock and receipts against sales, disposals and closing stock.">
        <button className="btn btn-secondary" disabled={busy || !rep} onClick={() => void excel()}>Download Excel</button>
        <button className="btn btn-primary" disabled={!rep} onClick={pdf}>Download PDF</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <FormBar onSubmit={(e) => { e.preventDefault(); void load(); }}>
        <Field label="Date" size="sm"><input type="date" className="field-input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
        <Field label="Period" size="sm">
          <select className="field-input" value={period} onChange={(e) => setPeriod(e.target.value)}>
            <option value="day">Day</option>
            <option value="month">Month up to date</option>
          </select>
        </Field>
      </FormBar>
      {note && <p>{note}</p>}
      {rep && !rep.closing_entered && <p><strong>Closing stock for {formatDateDDMMYYYY(rep.date)} is not entered, so gain or loss is not shown.</strong></p>}
      {rep && rep.opening_from === 'book' && <p>Opening balance is taken from the stock ledger, because no closing stock was entered for the day before.</p>}
      {rep && <div style={{ textAlign: 'center', fontWeight: 700, margin: '14px 0 6px' }}>{rep.union_name}<br />{TITLE} - {dates}</div>}
      {rep && <DataTable rows={lines} columns={COLUMNS} getRowKey={(r) => String(r.n)} searchable={false} paginate={false} dense />}
      {rep && (
        <DataTable rows={reconciliation} getRowKey={(r) => r.label} searchable={false} paginate={false} dense
          columns={[{ key: 'label', header: 'Reconciliation', render: (r) => r.label }, ...['Milk (Lit)', 'Milk (Kg)', 'Kg Fat', 'Kg SNF'].map((h, i) => ({ key: h, header: h, align: 'right' as const, render: (r: (typeof reconciliation)[number]) => <Loss on={isLoss(r.label) && r.cells[i].startsWith('-')}>{r.cells[i]}</Loss> }))]} />
      )}
      {rep && (
        <>
          <h3>Closing stock on {formatDateDDMMYYYY(rep.date)}</h3>
          {!rep.entry_ready && <p>Entry is not set up yet: the database change for it has to be run first.</p>}
          <table className="data-grid">
            <thead><tr><th>Stock</th><th>Stock ledger</th><th>Closing quantity</th><th>Fat %</th><th>SNF %</th></tr></thead>
            <tbody>
              {entry.map((e) => (
                <tr key={e.line}>
                  <td>{e.label} ({e.kg_only ? 'Kg' : 'Lit'})</td>
                  <td>{formatNumber(e.book_qty, 0)}</td>
                  {(['qty', 'fat_pct', 'snf_pct'] as const).map((key) => (
                    <td key={key}><input type="number" min="0" step="any" className="field-input" aria-label={`${e.label} ${key}`} value={e[key]} onChange={(ev) => set(e.line, key, ev.target.value)} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn btn-primary" disabled={busy || !rep.entry_ready} onClick={() => void save()}>Save closing stock</button>
        </>
      )}
    </Page>
  );
}
