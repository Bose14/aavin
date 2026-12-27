import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, formatNumber, getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner, Loss } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import { Field, FormBar } from '../../components/FormKit';

const PRODUCTS = ['WH.Milk', 'DLT.Milk', 'FC. Milk', 'STD.Milk', 'DT.Milk(POUCH)', 'DT.Milk(CUP)', 'SKIM. Milk', 'CREAM', 'BUTTER', 'BUTTER- Oil', 'BUTTER. Milk', 'R.Con.Milk', 'SMP', 'Water'];
interface Row { label: string; kind: string; values: Array<number | null> }
interface Report { title: string; rows: Row[]; separation: Array<[string, number | null]> }
interface Line { n: number; row: Row; sep?: [string, number | null] }

const num = (v: number | null | undefined) => (v == null ? '' : formatNumber(v, Number.isInteger(v) ? 0 : 2));
const strong = (row: Row) => ['opening', 'total', 'closing', 'head'].includes(row.kind);
const cell = (row: Row, text: string) => (strong(row) ? <strong>{text}</strong> : text);

// difference is the book closing less the counted stock: above zero is a shortage
const short = (row: Row, c: number) => row.kind === 'difference' && (row.values[c] ?? 0) > 0.0005;

/** The plant's STMT sheet for one day: each product's stock, receipts and disposals, with the separation details. */
export default function StmtReport() {
  const [date, setDate] = useState(getLocalTodayIso());
  const [rep, setRep] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setRep(null);
    try { setRep((await api.get<Report>('/mfg/stmt', { params: { date } })).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the report.')); }
  }, [date]);
  useEffect(() => { const t = setTimeout(() => void load(), 300); return () => clearTimeout(t); }, [load]);

  const lines: Line[] = rep ? rep.rows.map((row, n) => ({ n, row, sep: rep.separation[n] })) : [];
  const columns: DataColumn<Line>[] = [
    { key: 'label', header: 'Particulars', render: (l) => cell(l.row, l.row.label) },
    ...PRODUCTS.map((header, c): DataColumn<Line> => ({ key: `p${c}`, header, align: 'right', render: (l) => <Loss on={short(l.row, c)}>{cell(l.row, num(l.row.values[c]))}</Loss> })),
    { key: 'sep', header: 'Details of Separation', render: (l) => l.sep?.[0] ?? '' },
    { key: 'sepv', header: '', align: 'right', render: (l) => num(l.sep?.[1]) },
  ];

  const excel = async () => {
    setBusy(true); setError('');
    try { await triggerBlobDownload('/mfg/stmt/xlsx', { date }, `STMT_${date}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); } finally { setBusy(false); }
  };
  const pdf = () => {
    if (!rep) return;
    const table = lines.map((l) => [l.row.label, ...l.row.values.map(num), l.sep?.[0] ?? '', num(l.sep?.[1])]);
    downloadTableAsPdf({
      isRed: (row, c) => { const l = lines[table.indexOf(row as string[])]; return !!l && c >= 1 && c <= PRODUCTS.length && short(l.row, c - 1); },
      title: `STMT ${formatDateDDMMYYYY(date)}`,
      heading: [rep.title, `DATE: ${formatDateDDMMYYYY(date)}    SHIFT:`],
      headers: ['Particulars', ...PRODUCTS, 'Details of Separation', ''],
      rows: table,
      filename: `STMT_${date}.pdf`,
    });
  };

  return (
    <Page>
      <PageHeader title="STMT Report" subtitle="Milk and cream stock statement for one day, laid out as the STMT sheet.">
        <button className="btn btn-secondary" disabled={busy || !rep} onClick={() => void excel()}>{busy ? 'Preparing...' : 'Download Excel'}</button>
        <button className="btn btn-primary" disabled={!rep} onClick={pdf}>Download PDF</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <FormBar onSubmit={(e) => { e.preventDefault(); void load(); }}>
        <Field label="Date" size="sm"><input type="date" className="field-input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      </FormBar>
      {rep && <div style={{ textAlign: 'center', fontWeight: 700, margin: '14px 0 6px' }}>{rep.title}</div>}
      {rep && <DataTable rows={lines} columns={columns} getRowKey={(l) => String(l.n)} searchable={false} paginate={false} dense />}
    </Page>
  );
}
