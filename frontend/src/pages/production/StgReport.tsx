import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, formatNumber, getLocalTodayIso, triggerBlobDownload, beyondNorm } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner, Loss } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import { Field, FormBar } from '../../components/FormKit';
import { LINE_FIELDS, SolidsStg, lineText, lossRed, type SolidBlock, type SolidLine } from './stg/SolidsStg';

interface Line { label: string; l: number | null; kg: number | null; fat: number | null; snf: number | null; sg: number | null; kg_fat: number | null; kg_snf: number | null }
interface Section { key: string; title: string; receipts: Line[]; disposals: Line[] }
interface Report { union_name: string; sections: Section[]; solids: SolidBlock[] }
interface Pair { n: number; r?: Line; d?: Line }

const FIELDS: Array<[keyof Line, string, number]> = [
  ['l', 'Lit', 0], ['kg', 'Kg', 0], ['fat', 'Fat %', 2], ['snf', 'SNF %', 2], ['sg', 'SP.G', 4], ['kg_fat', 'Kg Fat', 3], ['kg_snf', 'Kg SNF', 3],
];
const text = (x: Line | undefined, key: keyof Line, dp: number) => (x?.[key] == null ? '' : formatNumber(Number(x[key]), dp));
/** Red only for a loss past the block's norm, in the quantity, kg fat or kg SNF of its Loss/Gain lines. */
const short = (s: Section, x: Line | undefined, key: keyof Line) => {
  if (!x || !x.label.startsWith('Loss/Gain') || !(['l', 'kg', 'kg_fat', 'kg_snf'] as Array<keyof Line>).includes(key)) return false;
  const norm = s.disposals.find((r) => r.label === 'CMPDD Norms %')?.kg_fat ?? 0;
  return beyondNorm(x[key], x.label === 'Loss/Gain %' ? 100 : s.receipts.find((r) => r.label === 'Grand Total')?.[key], norm);
};
const pairs = (s: Section): Pair[] => Array.from({ length: Math.max(s.receipts.length, s.disposals.length) }, (_, n) => ({ n, r: s.receipts[n], d: s.disposals[n] }));

const side = (s: Section, prefix: 'r' | 'd', header: string): DataColumn<Pair>[] => [
  { key: `${prefix}-label`, header, render: (p) => p[prefix]?.label ?? '' },
  ...FIELDS.map(([key, title, dp]): DataColumn<Pair> => ({ key: `${prefix}-${key}`, header: title, align: 'right', render: (p) => <Loss on={short(s, p[prefix], key)}>{text(p[prefix], key, dp)}</Loss> })),
];
const columnsOf = (s: Section) => [...side(s, 'r', 'Receipt'), ...side(s, 'd', 'Disposal')];

const TABS = [['statement', 'STG statement'], ['solids', 'Solids STG']] as const;
/** How often the open report is read again, so entries made elsewhere show up. */
const REFRESH_MS = 30_000;

/** The plant's STG sheet for one day: each product's receipt against its disposal, in full or as fat and SNF only. */
export default function StgReport() {
  const [date, setDate] = useState(getLocalTodayIso());
  const [rep, setRep] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [updated, setUpdated] = useState('');
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'solids' ? 'solids' : 'statement';
  const asked = useRef(0);
  const load = useCallback(async (quiet = false) => {
    const mine = ++asked.current;
    if (!quiet) setRep(null);
    try {
      const { data } = await api.get<Report>('/mfg/stg', { params: { date } });
      if (mine !== asked.current) return;
      setRep(data); setError(''); setUpdated(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    } catch (err) { if (mine === asked.current) setError(getApiErrorMessage(err, 'Could not load the report.')); }
  }, [date]);
  useEffect(() => { const t = setTimeout(() => void load(), 300); return () => clearTimeout(t); }, [load]);
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') void load(true); };
    const timer = setInterval(again, REFRESH_MS);
    window.addEventListener('focus', again);
    return () => { clearInterval(timer); window.removeEventListener('focus', again); };
  }, [load]);

  const excel = async () => {
    setBusy(true); setError('');
    const solids = tab === 'solids';
    try { await triggerBlobDownload(solids ? '/mfg/stg/solids/xlsx' : '/mfg/stg/xlsx', { date }, `${solids ? 'STG_solids' : 'STG'}_${date}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); } finally { setBusy(false); }
  };
  const solidsPdf = (r: Report) => {
    const headers = ['', ...LINE_FIELDS.map((f) => f[1])];
    const blank = (label: string) => [label, ...LINE_FIELDS.map(() => '')];
    const red = new Map<unknown, number[]>();
    const cells = (x: SolidLine) => [x.label, ...LINE_FIELDS.map(([key, , dp]) => lineText(x, key, dp))];
    const line = (b: SolidBlock, x: SolidLine) => {
      const row = cells(x);
      red.set(row, LINE_FIELDS.flatMap(([key], i) => (lossRed(b, x, key) ? [i + 1] : [])));
      return row;
    };
    downloadTableAsPdf({
      isRed: (row, c) => !!red.get(row)?.includes(c),
      title: `Solids STG ${formatDateDDMMYYYY(date)}`,
      heading: [r.union_name, `SOLIDS STG - ${formatDateDDMMYYYY(date)}`],
      headers,
      rows: r.solids.flatMap((b) => [blank(b.title), blank('Receipt'), ...b.receipts.map((x) => line(b, x)), blank('Disposal'), ...b.disposals.map((x) => line(b, x))]),
      filename: `STG_solids_${date}.pdf`,
    });
  };
  const pdf = () => {
    if (!rep) return;
    if (tab === 'solids') { solidsPdf(rep); return; }
    const headers = ['Receipt', ...FIELDS.map((f) => f[1]), 'Disposal', ...FIELDS.map((f) => f[1])];
    const cells = (x: Line | undefined) => [x?.label ?? '', ...FIELDS.map(([key, , dp]) => text(x, key, dp))];
    const red = new Map<unknown, number[]>(); // row of the file -> its columns to print red
    const body = rep.sections.flatMap((sec) => [
      [sec.title, ...Array(headers.length - 1).fill('')],
      ...pairs(sec).map((p) => {
        const row = [...cells(p.r), ...cells(p.d)];
        red.set(row, [p.r, p.d].flatMap((x, half) => FIELDS.flatMap(([key], i) => (short(sec, x, key) ? [half * (FIELDS.length + 1) + 1 + i] : []))));
        return row;
      }),
    ]);
    downloadTableAsPdf({
      isRed: (row, c) => !!red.get(row)?.includes(c),
      title: `STG ${formatDateDDMMYYYY(date)}`,
      heading: [rep.union_name, `SOLID BALANCE DETAILS - ${formatDateDDMMYYYY(date)}`],
      headers,
      rows: body,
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
      </FormBar>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
        <div className="tab-bar" role="tablist" style={{ margin: 0 }}>
          {TABS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`btn ${tab === k ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setParams({ tab: k }, { replace: true })}>{label}</button>)}
        </div>
        {updated && <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>Live · updated {updated}</span>}
      </div>
      {rep && <div style={{ textAlign: 'center', fontWeight: 700, margin: '14px 0 0' }}>{rep.union_name}</div>}
      {rep && tab === 'solids' && <SolidsStg key={date} blocks={rep.solids} />}
      {tab === 'statement' && rep?.sections.map((s) => (
        <div key={s.key}>
          <h3 style={{ margin: '16px 0 6px', fontSize: '1rem' }}>{s.title} - Receipt and Disposal</h3>
          <DataTable rows={pairs(s)} columns={columnsOf(s)} getRowKey={(p) => String(p.n)} searchable={false} paginate={false} dense />
        </div>
      ))}
    </Page>
  );
}
