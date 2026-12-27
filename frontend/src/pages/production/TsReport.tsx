import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, formatNumber, getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import { Field, FormBar } from '../../components/FormKit';

interface Side { sno: number | null; label: string; kind: string; l: number | null; kg: number | null; fat: number | null; snf: number | null; sg: number | null; kg_fat: number | null; kg_snf: number | null }
interface Row { left: Side; right: Side }
interface Report { union_name: string; rows: Row[] }
interface Line extends Row { n: number }

const FIELDS: Array<[keyof Side, string, number]> = [
  ['l', 'Milk (Lit)', 0], ['kg', 'Milk (Kg)', 0], ['fat', 'Avg Fat %', 2], ['snf', 'Avg SNF %', 2], ['sg', 'Sp. Gr', 3], ['kg_fat', 'Kg Fat', 3], ['kg_snf', 'Kg SNF', 3],
];
const text = (x: Side, key: keyof Side, dp: number) => (x[key] == null ? '' : formatNumber(Number(x[key]), dp));
const show = (x: Side, value: string) => (x.kind === 'line' ? value : <strong>{value}</strong>);

const columns = (half: 'left' | 'right', header: string): DataColumn<Line>[] => [
  { key: `${half}-sno`, header: 'S.no', render: (r) => r[half].sno ?? '' },
  { key: `${half}-label`, header, render: (r) => show(r[half], r[half].label) },
  ...FIELDS.map(([key, title, dp]): DataColumn<Line> => ({ key: `${half}-${key}`, header: title, align: 'right', render: (r) => show(r[half], text(r[half], key, dp)) })),
];
const COLUMNS = [...columns('left', 'Arrival'), ...columns('right', 'Disposal')];

export interface TsSheet { title: string; subtitle: string; heading: string; endpoint: string; file: string }
const TS: TsSheet = { title: 'TS Report', subtitle: 'Daily milk solid balance for one day, laid out as the TS sheet.', heading: 'DAILY-MILK SOLID BALANCE', endpoint: '/mfg/ts', file: 'TS' };

/** A TS sheet for one day: arrivals against disposals, with the loss or gain. The TS and MODEL TS pages differ only by config. */
export default function TsReport({ sheet = TS }: { sheet?: TsSheet }) {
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
    if (!rep) return;
    const heads = FIELDS.map((f) => f[1]);
    const cells = (x: Side) => [x.sno ?? '', x.label, ...FIELDS.map(([key, , dp]) => text(x, key, dp))];
    downloadTableAsPdf({
      title: `${sheet.file} ${formatDateDDMMYYYY(date)}`,
      heading: [rep.union_name, `${sheet.heading} - ${formatDateDDMMYYYY(date)}`],
      headers: ['S.no', 'Arrival', ...heads, 'S.no', 'Disposal', ...heads],
      rows: rep.rows.map((r) => [...cells(r.left), ...cells(r.right)]),
      filename: `${sheet.file}_${date}.pdf`,
    });
  };

  return (
    <Page>
      <PageHeader title={sheet.title} subtitle={sheet.subtitle}>
        <button className="btn btn-secondary" disabled={busy || !rep} onClick={() => void excel()}>{busy ? 'Preparing...' : 'Download Excel'}</button>
        <button className="btn btn-primary" disabled={!rep} onClick={pdf}>Download PDF</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <FormBar onSubmit={(e) => { e.preventDefault(); void load(); }}>
        <Field label="Date" size="sm"><input type="date" className="field-input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      </FormBar>
      {rep && <div style={{ textAlign: 'center', fontWeight: 700, margin: '14px 0 6px' }}>{rep.union_name}<br />{sheet.heading}</div>}
      {rep && <DataTable rows={rep.rows.map((r, n) => ({ ...r, n }))} columns={COLUMNS} getRowKey={(r) => String(r.n)} searchable={false} paginate={false} dense />}
    </Page>
  );
}

const MODEL_TS: TsSheet = { title: 'Model TS', subtitle: 'Total solids details for one day, laid out as the MODEL TS sheet.', heading: 'TOTAL SOLIDS DETAILS', endpoint: '/mfg/model-ts', file: 'MODEL_TS' };
export function ModelTsReport() {
  return <TsReport key="model" sheet={MODEL_TS} />;
}
