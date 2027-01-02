import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, formatNumber, getLocalTodayIso, triggerBlobDownload, beyondNorm } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner, Loss } from '../../components/UiPrimitives';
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

/** Red only for a fat or SNF loss past the norm. The norm and the arrival total are rows of the sheet itself. */
const redRule = (rows: Row[]) => {
  const arrived = rows.find((r) => r.left.kind === 'grand')?.left;
  const norm = rows.find((r) => r.right.kind === 'norm')?.right.kg_fat ?? 0;
  return (x: Side, key: keyof Side) => (x.kind === 'loss' || x.kind === 'pct') && (key === 'kg_fat' || key === 'kg_snf')
    && beyondNorm(x[key], x.kind === 'pct' ? 100 : arrived?.[key], norm);
};
type Short = ReturnType<typeof redRule>;
const columns = (short: Short, half: 'left' | 'right', header: string): DataColumn<Line>[] => [
  { key: `${half}-sno`, header: 'S.no', render: (r) => r[half].sno ?? '' },
  { key: `${half}-label`, header, render: (r) => show(r[half], r[half].label) },
  ...FIELDS.map(([key, title, dp]): DataColumn<Line> => ({ key: `${half}-${key}`, header: title, align: 'right', render: (r) => <Loss on={short(r[half], key)}>{show(r[half], text(r[half], key, dp))}</Loss> })),
];
const columnsOf = (short: Short) => [...columns(short, 'left', 'Arrival'), ...columns(short, 'right', 'Disposal')];

const TITLE = 'DAILY-MILK SOLID BALANCE';

/** The plant's TS sheet for one day: arrivals against disposals, with the loss or gain. */
export default function TsReport() {
  const [date, setDate] = useState(getLocalTodayIso());
  const [rep, setRep] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setRep(null);
    try { setRep((await api.get<Report>('/mfg/ts', { params: { date } })).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the report.')); }
  }, [date]);
  useEffect(() => { const t = setTimeout(() => void load(), 300); return () => clearTimeout(t); }, [load]);

  const excel = async () => {
    setBusy(true); setError('');
    try { await triggerBlobDownload('/mfg/ts/xlsx', { date }, `TS_${date}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); } finally { setBusy(false); }
  };
  const pdf = () => {
    if (!rep) return;
    const heads = FIELDS.map((f) => f[1]);
    const cells = (x: Side) => [x.sno ?? '', x.label, ...FIELDS.map(([key, , dp]) => text(x, key, dp))];
    const short = redRule(rep.rows);
    const red = new Map<unknown, number[]>(); // row of the file -> its columns to print red
    const body = rep.rows.map((r) => {
      const row = [...cells(r.left), ...cells(r.right)];
      red.set(row, [r.left, r.right].flatMap((x, half) => FIELDS.flatMap(([key], i) => (short(x, key) ? [half * (FIELDS.length + 2) + 2 + i] : []))));
      return row;
    });
    downloadTableAsPdf({
      isRed: (row, c) => !!red.get(row)?.includes(c),
      title: `TS ${formatDateDDMMYYYY(date)}`,
      heading: [rep.union_name, `${TITLE} - ${formatDateDDMMYYYY(date)}`],
      headers: ['S.no', 'Arrival', ...heads, 'S.no', 'Disposal', ...heads],
      rows: body,
      filename: `TS_${date}.pdf`,
    });
  };

  return (
    <Page>
      <PageHeader title="TS Report" subtitle="Daily milk solid balance for one day, laid out as the TS sheet.">
        <button className="btn btn-secondary" disabled={busy || !rep} onClick={() => void excel()}>{busy ? 'Preparing...' : 'Download Excel'}</button>
        <button className="btn btn-primary" disabled={!rep} onClick={pdf}>Download PDF</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <FormBar onSubmit={(e) => { e.preventDefault(); void load(); }}>
        <Field label="Date" size="sm"><input type="date" className="field-input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      </FormBar>
      {rep && <div style={{ textAlign: 'center', fontWeight: 700, margin: '14px 0 6px' }}>{rep.union_name}<br />{TITLE}</div>}
      {rep && <DataTable rows={rep.rows.map((r, n) => ({ ...r, n }))} columns={columnsOf(redRule(rep.rows))} getRowKey={(r) => String(r.n)} searchable={false} paginate={false} dense />}
    </Page>
  );
}
