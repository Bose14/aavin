import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../../lib/api';
import { ddmmyyyy, getLocalTodayIso, triggerBlobDownload, formatNumber as n } from '../../lib/format';
import { ConfirmDialog, ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Field, FormBar, GridCard } from '../../components/FormKit';
import { Page, PageHeader } from '../../components/PageLayout';

interface FieldDef { key: string; label: string; type: 'text' | 'number' | 'choice'; required?: boolean; options?: string[] }
type Values = Record<string, string | number>;
interface Entry { id: number; entry_date: string; name: string; data: Values; cancelled: boolean; created_by_name: string | null }
interface Register {
  title: string; name: string; fields: FieldDef[]; entries: Entry[];
  summary: Values[]; summary_columns: Array<[string, string]>; known: Array<{ name: string; data: Values }>;
}
type Line = Record<string, string>;

const SUBTITLES: Record<string, string> = {
  consumables: 'Films, pouches, acids and other items used each day. A record only: it does not change stock.',
  crates: 'Curd crates sent and returned by each market vehicle, with the penalty amount.',
  attendance: 'Who came, who was absent and who was on leave.',
};
/** What is carried from a name's last entry into a new line; figures of the day are typed afresh. */
const CARRIED = ['unit', 'route', 'designation'];

/** One page for the daily registers: the fields come from the server. */
function RegisterPage({ kind }: { kind: string }) {
  const today = getLocalTodayIso();
  const [date, setDate] = useState(today);
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [data, setData] = useState<Register | null>(null);
  const [lines, setLines] = useState<Line[] | null>(null);
  const [cancel, setCancel] = useState<Entry | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setData((await api.get<Register>(`/mfg/registers/${kind}`, { params: { from, to } })).data); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the register.')); }
  }, [kind, from, to]);
  useEffect(() => { void load(); }, [load]);

  // attendance and consumables start with the names used before and not yet entered for the date; crates with one blank line
  const done = new Set((data?.entries ?? []).filter((e) => !e.cancelled && e.entry_date === date).map((e) => e.name.toLowerCase()));
  const starting = (): Line[] => {
    const known = kind === 'crates' ? [] : (data?.known ?? []).filter((k) => !done.has(k.name.toLowerCase()))
      .map((k) => ({ name: k.name, ...Object.fromEntries(CARRIED.filter((c) => k.data[c] !== undefined).map((c) => [c, String(k.data[c])])) }));
    return known.length ? known : [{ name: '' }];
  };
  const rows = lines ?? starting();
  const change = (i: number, key: string, value: string) => setLines(rows.map((r, x) => (x === i ? { ...r, [key]: value } : r)));
  /** A line counts once something of the day is typed in it: a name offered from before and left alone is not saved. */
  const typed = rows.filter((r) => (data?.fields ?? []).some((f) => !CARRIED.includes(f.key) && (r[f.key] ?? '') !== ''));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError(''); setNotice(''); setBusy(true);
    try {
      await api.post(`/mfg/registers/${kind}`, { entry_date: date, rows: typed });
      setNotice(`Saved ${typed.length} line(s) for ${ddmmyyyy(date)}.`); setLines(null); await load();
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save.')); } finally { setBusy(false); }
  };
  const doCancel = async () => {
    const id = cancel!.id;
    setCancel(null); setError(''); setNotice('');
    try { await api.post(`/mfg/registers/${kind}/${id}/cancel`); await load(); } catch (err) { setError(getApiErrorMessage(err, 'Could not cancel.')); }
  };
  const download = async () => {
    setError('');
    try { await triggerBlobDownload(`/mfg/registers/${kind}/xlsx`, { from, to }, `${kind}_${from}_${to}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); }
  };

  const show = (v: string | number | undefined) => (typeof v === 'number' ? n(v, Number.isInteger(v) ? 0 : 2) : v ?? '');
  const columns: DataColumn<Entry>[] = [
    { key: 'date', header: 'Date', render: (r) => ddmmyyyy(r.entry_date) },
    { key: 'name', header: data?.name ?? 'Name', render: (r) => r.name },
    ...(data?.fields ?? []).map((f): DataColumn<Entry> => ({ key: f.key, header: f.label, align: f.type === 'number' ? 'right' : undefined, render: (r) => show(r.data[f.key]) })),
    { key: 'by', header: 'By', render: (r) => r.created_by_name ?? '' },
    { key: 'action', header: 'Action', render: (r) => (r.cancelled ? 'Cancelled' : <button type="button" className="btn" onClick={() => setCancel(r)}>Cancel</button>) },
  ];

  return (
    <Page>
      <PageHeader title={data?.title ?? 'Register'} subtitle={SUBTITLES[kind]}>
        <button type="button" className="btn" disabled={!data} onClick={() => void download()}>Download Excel</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      {notice && <div className="card form-bar" role="status">{notice}</div>}
      {data && (
        <form onSubmit={save}>
          <GridCard title="New entry">
            <div style={{ margin: 12 }}>
              <Field label="Date"><input type="date" className="field-input" style={{ width: 'auto' }} value={date} max={today} onChange={(e) => { setDate(e.target.value); setLines(null); }} /></Field>
            </div>
            <table className="data-grid">
              <thead><tr><th className="l">{data.name}</th>{data.fields.map((f) => <th key={f.key}>{f.label}</th>)}<th /></tr></thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i}>
                    <td className="l"><input className="cell-input" list="register-names" value={row.name} aria-label={`${data.name} ${i + 1}`} onChange={(e) => change(i, 'name', e.target.value)} /></td>
                    {data.fields.map((f) => (
                      <td key={f.key}>
                        {f.type === 'choice' ? (
                          <select className="cell-input" value={row[f.key] ?? ''} aria-label={`${f.label} ${i + 1}`} onChange={(e) => change(i, f.key, e.target.value)}>
                            <option value="">-</option>
                            {f.options!.map((o) => <option key={o} value={o}>{o}</option>)}
                          </select>
                        ) : <input className="cell-input" inputMode={f.type === 'number' ? 'decimal' : undefined} value={row[f.key] ?? ''} aria-label={`${f.label} ${i + 1}`} onChange={(e) => change(i, f.key, e.target.value)} />}
                      </td>
                    ))}
                    <td><button type="button" className="btn" onClick={() => setLines(rows.filter((_, x) => x !== i))}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <datalist id="register-names">{data.known.map((k) => <option key={k.name} value={k.name} />)}</datalist>
            <div style={{ display: 'flex', gap: 8, margin: 12 }}>
              <button type="button" className="btn" onClick={() => setLines([...rows, { name: '' }])}>+ Add line</button>
              <button type="submit" className="btn btn-primary" disabled={busy || !typed.length}>{busy ? 'Saving...' : 'Save'}</button>
            </div>
          </GridCard>
        </form>
      )}
      <FormBar onSubmit={(e) => e.preventDefault()}>
        <Field label="From"><input type="date" className="field-input" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="field-input" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} /></Field>
      </FormBar>
      <DataTable rows={data?.summary ?? []} getRowKey={(r) => `${r.name}-${r.unit ?? ''}`} dense searchable={false} paginate={false} emptyMessage="Nothing entered in this period."
        columns={(data?.summary_columns ?? [['name', 'Name']]).map(([key, label]): DataColumn<Values> => ({ key, header: label, render: (r) => show(r[key]) }))} />
      <DataTable rows={data?.entries ?? []} columns={columns} getRowKey={(r) => String(r.id)} dense emptyMessage="Nothing entered in this period." />
      <ConfirmDialog open={!!cancel} title="Cancel line" message={`Cancel the line of ${cancel?.name ?? ''}? It stays on record, marked as cancelled.`} confirmLabel="Cancel line" cancelLabel="Keep" danger
        onCancel={() => setCancel(null)} onConfirm={() => void doCancel()} />
    </Page>
  );
}

export default function DailyRegister() {
  const { kind = '' } = useParams();
  // a fresh page per register: nothing typed in one carries to another
  return <RegisterPage key={kind} kind={kind} />;
}
