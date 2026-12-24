import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, formatNumber, getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import { Field, FormBar } from '../../components/FormKit';

interface Line { label: string; l: number | null; kg: number | null; fat: number | null; snf: number | null; sg: number | null; kg_fat: number | null; kg_snf: number | null }
interface Section { key: string; title: string; receipts: Line[]; disposals: Line[] }
interface Report { union_name: string; adj_fat: number; adj_snf: number; sections: Section[] }
interface Pair { n: number; r?: Line; d?: Line }

const FIELDS: Array<[keyof Line, string, number]> = [
  ['l', 'Lit', 0], ['kg', 'Kg', 0], ['fat', 'Fat %', 2], ['snf', 'SNF %', 2], ['sg', 'SP.G', 4], ['kg_fat', 'Kg Fat', 3], ['kg_snf', 'Kg SNF', 3],
];
const text = (x: Line | undefined, key: keyof Line, dp: number) => (x?.[key] == null ? '' : formatNumber(Number(x[key]), dp));
const pairs = (s: Section): Pair[] => Array.from({ length: Math.max(s.receipts.length, s.disposals.length) }, (_, n) => ({ n, r: s.receipts[n], d: s.disposals[n] }));

const side = (prefix: 'r' | 'd', header: string): DataColumn<Pair>[] => [
  { key: `${prefix}-label`, header, render: (p) => p[prefix]?.label ?? '' },
  ...FIELDS.map(([key, title, dp]): DataColumn<Pair> => ({ key: `${prefix}-${key}`, header: title, align: 'right', render: (p) => text(p[prefix], key, dp) })),
];
const COLUMNS = [...side('r', 'Receipt'), ...side('d', 'Disposal')];

/** The plant's STG sheet for one day: each product's receipt against its disposal. */
export default function StgReport() {
  const [date, setDate] = useState(getLocalTodayIso());
  const [adj, setAdj] = useState({ fat: '8.5', snf: '3' });
  const [rep, setRep] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const params = useCallback(() => ({ date, adj_fat: adj.fat, adj_snf: adj.snf }), [date, adj]);
  const load = useCallback(async () => {
    setRep(null);
    try { setRep((await api.get<Report>('/mfg/stg', { params: params() })).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the report.')); }
  }, [params]);
  useEffect(() => { const t = setTimeout(() => void load(), 300); return () => clearTimeout(t); }, [load]);

  const excel = async () => {
    setBusy(true); setError('');
    try { await triggerBlobDownload('/mfg/stg/xlsx', params(), `STG_${date}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); } finally { setBusy(false); }
  };
  const pdf = () => {
    if (!rep) return;
    const headers = ['Receipt', ...FIELDS.map((f) => f[1]), 'Disposal', ...FIELDS.map((f) => f[1])];
    const cells = (x: Line | undefined) => [x?.label ?? '', ...FIELDS.map(([key, , dp]) => text(x, key, dp))];
    downloadTableAsPdf({
      title: `STG ${formatDateDDMMYYYY(date)}`,
      heading: [rep.union_name, `SOLID BALANCE DETAILS - ${formatDateDDMMYYYY(date)}`],
      headers,
      rows: rep.sections.flatMap((s) => [
        [s.title, ...Array(headers.length - 1).fill('')],
        ...pairs(s).map((p) => [...cells(p.r), ...cells(p.d)]),
      ]),
      filename: `STG_${date}.pdf`,
    });
  };

  return (
    <Page>
      <PageHeader title="STG Report" subtitle="Receipt and disposal statement of each product for one day, worked as the STG sheet.">
        <button className="btn btn-secondary" disabled={busy || !rep} onClick={() => void excel()}>{busy ? 'Preparing...' : 'Download Excel'}</button>
        <button className="btn btn-primary" disabled={!rep} onClick={pdf}>Download PDF</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <FormBar onSubmit={(e) => { e.preventDefault(); void load(); }}>
        <Field label="Date" size="sm"><input type="date" className="field-input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
        <Field label="Separation adjustment, Kg Fat" size="sm"><input type="number" step="any" className="field-input" value={adj.fat} onChange={(e) => setAdj((x) => ({ ...x, fat: e.target.value }))} /></Field>
        <Field label="Separation adjustment, Kg SNF" size="sm"><input type="number" step="any" className="field-input" value={adj.snf} onChange={(e) => setAdj((x) => ({ ...x, snf: e.target.value }))} /></Field>
      </FormBar>
      {rep && <div style={{ textAlign: 'center', fontWeight: 700, margin: '14px 0 0' }}>{rep.union_name}</div>}
      {rep?.sections.map((s) => (
        <div key={s.key}>
          <h3 style={{ margin: '16px 0 6px', fontSize: '1rem' }}>{s.title} - Receipt and Disposal</h3>
          <DataTable rows={pairs(s)} columns={COLUMNS} getRowKey={(p) => String(p.n)} searchable={false} paginate={false} dense />
        </div>
      ))}
    </Page>
  );
}
