import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, getLocalTodayIso, formatNumber as n } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Field, FormBar } from '../../components/FormKit';
import { Page, PageHeader } from '../../components/PageLayout';

interface Lot { litres: string; fat_pct: string; snf_pct: string }
interface Calc {
  milk_kg: number; milk_kg_fat: number; cream_l: number; cream_kg: number; cream_kg_fat: number; cream_kg_snf: number;
  skim_l: number; skim_kg: number; skim_kg_fat: number; skim_kg_snf: number; skim_fat_pct: number; skim_snf_pct: number; fat_loss_kg: number; cream_snf_pct: number[];
  check_milk_l: number; check_skim_l: number; norm_fat_loss_kg: number; check_milk_with_loss_l: number; errors: string[];
}
interface Sep {
  id: number; sep_no: string; entry_date: string; milk_l: number; milk_fat_pct: number; milk_snf_pct: number; cream_lots: { litres: number; fat_pct: number; snf_pct: number | null }[];
  cream_l: number; cream_kg_fat: number; skim_l: number; skim_kg_fat: number; status: string; remarks: string | null;
}
const LOTS = 3;
const blankLots = (): Lot[] => Array.from({ length: LOTS }, () => ({ litres: '', fat_pct: '', snf_pct: '' }));
const blank = () => ({ entry_date: getLocalTodayIso(), milk_l: '', milk_fat_pct: '', milk_snf_pct: '', remarks: '' });

/** Separation act chart: whole milk goes through the separator and comes out as skim milk and cream. */
export default function MfgSeparation() {
  const [rows, setRows] = useState<Sep[]>([]);
  const [f, setF] = useState(blank());
  const [lots, setLots] = useState<Lot[]>(blankLots());
  const [editId, setEditId] = useState<number | null>(null);
  const [calc, setCalc] = useState<Calc | null>(null);
  const [stock, setStock] = useState<{ milk_l: number; milk_fat_pct: number | null; milk_snf_pct: number | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try { setRows((await api.get<Sep[]>('/mfg/separations')).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the separations.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // the whole milk's fat and SNF come from the stock (Milk ACK and Stock page); they can still be changed
  useEffect(() => {
    api.get<{ milk_l: number; milk_fat_pct: number | null; milk_snf_pct: number | null }>('/mfg/separation/defaults').then((r) => {
      setStock(r.data);
      setF((cur) => ({ ...cur, milk_fat_pct: cur.milk_fat_pct || (r.data.milk_fat_pct == null ? '' : String(r.data.milk_fat_pct)), milk_snf_pct: cur.milk_snf_pct || (r.data.milk_snf_pct == null ? '' : String(r.data.milk_snf_pct)) }));
    }).catch(() => setStock(null));
  }, []);

  const body = useCallback(() => ({ ...f, cream_lots: lots.filter((l) => Number(l.litres) > 0) }), [f, lots]);
  useEffect(() => {
    if (!(Number(f.milk_l) > 0) || !lots.some((l) => Number(l.litres) > 0)) { setCalc(null); return; }
    const t = setTimeout(() => { api.post<Calc>('/mfg/separation/preview', body()).then((r) => setCalc(r.data)).catch(() => setCalc(null)); }, 300);
    return () => clearTimeout(t);
  }, [f, lots, body]);

  const run = async (fn: () => Promise<unknown>, msg: string) => { setBusy(true); try { await fn(); setError(''); await load(); } catch (err) { setError(getApiErrorMessage(err, msg)); } finally { setBusy(false); } };
  const reset = () => { setF({ ...blank(), milk_fat_pct: stock?.milk_fat_pct == null ? '' : String(stock.milk_fat_pct), milk_snf_pct: stock?.milk_snf_pct == null ? '' : String(stock.milk_snf_pct) }); setLots(blankLots()); setEditId(null); setCalc(null); };
  const save = () => run(async () => {
    if (editId) await api.put(`/mfg/separations/${editId}`, body()); else await api.post('/mfg/separations', body());
    reset();
  }, 'Could not save.');
  const edit = (r: Sep) => {
    setEditId(r.id);
    setF({ entry_date: r.entry_date, milk_l: String(r.milk_l), milk_fat_pct: String(r.milk_fat_pct), milk_snf_pct: String(r.milk_snf_pct), remarks: r.remarks ?? '' });
    setLots(Array.from({ length: LOTS }, (_, i) => { const l = r.cream_lots[i]; return l ? { litres: String(l.litres), fat_pct: String(l.fat_pct), snf_pct: l.snf_pct == null ? '' : String(l.snf_pct) } : { litres: '', fat_pct: '', snf_pct: '' }; }));
  };
  // the calculation returns the SNF of the lots that have litres, in order
  const creamSnfOf = (i: number) => {
    if (!calc || !(Number(lots[i]?.litres) > 0)) return '';
    const v = calc.cream_snf_pct[lots.slice(0, i + 1).filter((l) => Number(l.litres) > 0).length - 1];
    return v > 0 ? n(v, 2) : '';
  };
  const setLot = (i: number, k: keyof Lot, v: string) => setLots((cur) => cur.map((l, j) => (j === i ? { ...l, [k]: v } : l)));

  const columns: DataColumn<Sep>[] = [
    { key: 'no', header: 'Separation', sortValue: (r) => r.id, render: (r) => r.sep_no },
    { key: 'date', header: 'Date', sortValue: (r) => r.entry_date, render: (r) => formatDateDDMMYYYY(r.entry_date) },
    { key: 'milk', header: 'Whole milk Lit', align: 'right', render: (r) => n(r.milk_l, 1) },
    { key: 'cream', header: 'Cream Lit', align: 'right', render: (r) => n(r.cream_l, 1) },
    { key: 'cfat', header: 'Cream fat KG', align: 'right', render: (r) => n(r.cream_kg_fat, 2) },
    { key: 'skim', header: 'Skim Lit', align: 'right', render: (r) => n(r.skim_l, 1) },
    { key: 'loss', header: 'Fat loss KG', align: 'right', render: (r) => n(r.skim_kg_fat, 2) },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={r.status === 'confirmed' ? 'green' : 'amber'}>{r.status}</StatusBadge> },
    {
      key: 'act', header: '', render: (r) => (r.status === 'open' ? (
        <>
          <button className="btn btn-secondary" onClick={() => edit(r)}>Edit</button>{' '}
          <button className="btn btn-primary" disabled={busy} onClick={() => void run(() => api.post(`/mfg/separations/${r.id}/confirm`), 'Could not post.')}>Post to stock</button>
        </>
      ) : null),
    },
  ];
  const input = (k: keyof ReturnType<typeof blank>) => <input className="field-input" inputMode="decimal" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />;

  return (
    <Page>
      <PageHeader title="Separation" subtitle="Whole milk goes through the separator and comes out as skim milk and cream. Posting takes the whole milk out of stock and adds the skim milk and cream." />
      {error && <ErrorBanner message={error} />}
      {loading ? <PageLoader /> : (
        <>
          <FormBar onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <Field label="Date"><input className="field-input" type="date" value={f.entry_date} onChange={(e) => setF({ ...f, entry_date: e.target.value })} /></Field>
            <Field label={stock ? `Whole milk used (Lit) · in stock ${n(stock.milk_l, 1)}` : 'Whole milk used (Lit)'}>{input('milk_l')}</Field>
            <Field label="Milk fat %">{input('milk_fat_pct')}</Field>
            <Field label="Milk SNF %">{input('milk_snf_pct')}</Field>
            <Field label="Remarks" size="grow">{input('remarks')}</Field>
          </FormBar>
          <div className="card table-scroll">
            <table className="data-grid">
              <thead><tr><th className="l">Cream</th><th>Litres</th><th>Fat %</th><th>SNF % (formula)</th></tr></thead>
              <tbody>
                {lots.map((l, i) => (
                  <tr key={i}>
                    <td className="l">Cream {i + 1}</td>
                    {(['litres', 'fat_pct'] as const).map((k) => <td key={k}><input className="cell-input" inputMode="decimal" value={l[k]} onChange={(e) => setLot(i, k, e.target.value)} /></td>)}
                    <td title="Cream SNF = (100 - fat) / 11">{creamSnfOf(i)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {calc && (
            <div className="card form-bar" style={{ lineHeight: 1.7 }}>
              {calc.errors.length > 0 ? <span style={{ color: '#b91c1c' }}>{calc.errors[0]}</span> : (
                <span>
                  Skim milk <strong>{n(calc.skim_l, 1)} Lit</strong> ({n(calc.skim_kg, 1)} KG, fat {n(calc.skim_fat_pct, 3)}%, SNF {n(calc.skim_snf_pct, 2)}%)
                  {' · '}Cream <strong>{n(calc.cream_l, 1)} Lit</strong> ({n(calc.cream_kg_fat, 2)} KG fat, {n(calc.cream_kg_snf, 2)} KG SNF)
                  {' · '}Whole milk fat <strong>{n(calc.milk_kg_fat, 2)} KG</strong>
                  {' · '}Fat loss (left in skim) <strong>{n(calc.fat_loss_kg, 2)} KG</strong>
                  <br />Fat check (as the act chart): the cream's fat points to <strong>{n(calc.check_milk_l, 0)} Lit</strong> whole milk (skim {n(calc.check_skim_l, 0)} Lit); with the fat loss norm ({n(calc.norm_fat_loss_kg, 2)} KG) <strong>{n(calc.check_milk_with_loss_l, 0)} Lit</strong>. Whole milk entered: {n(Number(f.milk_l) || 0, 0)} Lit, difference {n((Number(f.milk_l) || 0) - calc.check_milk_with_loss_l, 0)} Lit.
                </span>
              )}
            </div>
          )}
          <div className="form-bar">
            <button className="btn btn-primary" disabled={busy || !calc || calc.errors.length > 0} onClick={() => void save()}>{editId ? 'Update' : 'Save'}</button>
            {editId && <button className="btn btn-secondary" onClick={reset}>Cancel</button>}
          </div>
          <DataTable rows={rows} columns={columns} getRowKey={(r) => String(r.id)} searchable={false} emptyMessage="No separations yet." />
        </>
      )}
    </Page>
  );
}
