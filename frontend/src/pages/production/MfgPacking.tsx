import { DeliteBack } from '../../components/DeliteBack';
import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, getLocalTodayIso } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface Tpl { id: number; name: string; pack_ml: number; pouches_per_crate: number; film_std_kg_per_1000: number | null }
interface Run { id: number; run_no: string; entry_date: string; template_id: number; milk_l: number; pouches_packed: number; burst_pouches: number; spilled_l: number; film_kg: number; crates_used: number; film_std_kg: number | null; crates_std: number | null; unaccounted_l: number; reason: string | null; status: string }
const cell = { padding: '8px 10px', borderBottom: '1px solid var(--border)', textAlign: 'right' as const, whiteSpace: 'nowrap' as const };
const left = { ...cell, textAlign: 'left' as const };
const inp = { height: 34, padding: '0 8px', border: '1px solid var(--border)', borderRadius: 6, width: 110, textAlign: 'right' as const };
const n = (v: number | null | undefined, dp = 0) => (v == null ? '-' : Number(v).toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
const blank = { entry_date: getLocalTodayIso(), milk_l: '', pouches_packed: '', burst_pouches: '0', spilled_l: '0', film_kg: '', crates_used: '', reason: '' };

/** Step 8: packing. Milk taken from stock becomes pouches; film and crates are the consumables. */
export default function MfgPacking() {
  const [tpls, setTpls] = useState<Tpl[]>([]);
  const [rows, setRows] = useState<Run[]>([]);
  const [tplId, setTplId] = useState<number | null>(null);
  const [f, setF] = useState(blank);
  const [editId, setEditId] = useState<number | null>(null);
  const [std, setStd] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const tpl = tpls.find((t) => t.id === tplId) ?? null;
  const load = useCallback(async () => {
    try {
      const t = (await api.get<{ templates: Tpl[] }>('/mfg/pack-templates')).data.templates;
      setTpls(t); setTplId((cur) => cur ?? t[0]?.id ?? null);
      setRows((await api.get<Run[]>('/mfg/packing')).data); setError('');
    } catch (err) { setError(getApiErrorMessage(err, 'Could not load packing.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setStd(tpl?.film_std_kg_per_1000 == null ? '' : String(tpl.film_std_kg_per_1000)); }, [tpl]);
  const milk = Number(f.milk_l) || 0; const packed = Number(f.pouches_packed) || 0; const burst = Number(f.burst_pouches) || 0; const spill = Number(f.spilled_l) || 0;
  const packL = (tpl?.pack_ml ?? 0) / 1000;
  const unacc = milk - (packed + burst) * packL - spill;
  const cratesStd = tpl && tpl.pouches_per_crate > 0 ? Math.ceil(packed / tpl.pouches_per_crate) : 0;
  const filmStd = tpl?.film_std_kg_per_1000 == null ? null : ((packed + burst) / 1000) * tpl.film_std_kg_per_1000;
  const run = async (fn: () => Promise<unknown>, msg: string) => { setBusy(true); try { await fn(); setError(''); await load(); } catch (err) { setError(getApiErrorMessage(err, msg)); } finally { setBusy(false); } };
  const save = () => run(async () => {
    const body = { ...f, template_id: tplId };
    if (editId) await api.put(`/mfg/packing/${editId}`, body); else await api.post('/mfg/packing', body);
    setF(blank); setEditId(null);
  }, 'Could not save.');
  const edit = (r: Run) => { setEditId(r.id); setTplId(r.template_id); setF({ entry_date: r.entry_date, milk_l: String(r.milk_l), pouches_packed: String(r.pouches_packed), burst_pouches: String(r.burst_pouches), spilled_l: String(r.spilled_l), film_kg: String(r.film_kg), crates_used: String(r.crates_used), reason: r.reason ?? '' }); };
  const field = (k: keyof typeof blank, label: string) => (
    <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.78rem', gap: 2 }}>{label}
      <input style={inp} inputMode="decimal" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </label>
  );
  return (
    <Page><DeliteBack />
      <PageHeader title="Packing" subtitle="Milk taken from stock, pouches packed, burst pouches and the film and crates used." />
      {error && <ErrorBanner message={error} />}
      {loading ? <LoadingSpinner /> : (
        <>
          <div className="card" style={{ padding: 12, marginBottom: 16 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.78rem', gap: 2 }}>Pack
                <select style={{ ...inp, width: 170, textAlign: 'left' }} value={tplId ?? ''} onChange={(e) => setTplId(Number(e.target.value))}>{tpls.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.78rem', gap: 2 }}>Date<input style={{ ...inp, textAlign: 'left' }} type="date" value={f.entry_date} onChange={(e) => setF({ ...f, entry_date: e.target.value })} /></label>
              {field('milk_l', 'Milk taken (Lit)')}{field('pouches_packed', 'Pouches packed')}{field('burst_pouches', 'Burst pouches')}{field('spilled_l', 'Spilled (Lit)')}{field('film_kg', 'Film used (KG)')}{field('crates_used', 'Crates used')}
              <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.78rem', gap: 2 }}>Reason (if any loss)<input style={{ ...inp, width: 200, textAlign: 'left' }} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
              <button className="btn btn-primary" disabled={busy || !tplId || !f.milk_l} onClick={() => void save()}>{editId ? 'Update' : 'Save'}</button>
              {editId && <button className="btn btn-secondary" onClick={() => { setEditId(null); setF(blank); }}>Cancel</button>}
            </div>
            <div style={{ marginTop: 10, fontSize: '0.85rem', lineHeight: 1.6 }}>
              Milk not accounted for: <strong style={{ color: Math.abs(unacc) > 0.5 ? '#b91c1c' : undefined }}>{n(unacc, 1)} Lit</strong>
              {' · '}Crates as per standard: <strong>{n(cratesStd)}</strong> (used {n(Number(f.crates_used) || 0)})
              {' · '}Film as per standard: <strong>{filmStd == null ? 'standard not set' : `${n(filmStd, 2)} KG`}</strong> (used {n(Number(f.film_kg) || 0, 2)})
            </div>
            {tpl && (
              <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.82rem' }}>
                Film standard (KG per 1000 pouches):
                <input style={{ ...inp, width: 90 }} inputMode="decimal" value={std} onChange={(e) => setStd(e.target.value)} />
                <button className="btn btn-secondary" disabled={busy} onClick={() => void run(() => api.put(`/mfg/pack-templates/${tpl.id}`, { film_std_kg_per_1000: std }), 'Could not save the standard.')}>Set</button>
                <span>Pouches per crate: {tpl.pouches_per_crate}</span>
              </div>
            )}
          </div>
          <div className="card" style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
              <thead><tr style={{ background: '#f8fafc' }}>{['Run', 'Date', 'Milk Lit', 'Packed', 'Burst', 'Unaccounted Lit', 'Film KG (std)', 'Crates (std)', 'Status', ''].map((h, i) => <th key={h + i} style={{ ...(i < 2 ? left : cell), fontWeight: 700 }}>{h}</th>)}</tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td style={left} colSpan={10}>No packing runs yet.</td></tr>}
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td style={left}>{r.run_no}</td><td style={left}>{formatDateDDMMYYYY(r.entry_date)}</td><td style={cell}>{n(r.milk_l, 1)}</td><td style={cell}>{n(r.pouches_packed)}</td><td style={cell}>{n(r.burst_pouches)}</td>
                    <td style={cell}>{n(r.unaccounted_l, 1)}</td><td style={cell}>{n(r.film_kg, 2)} ({n(r.film_std_kg, 2)})</td><td style={cell}>{n(r.crates_used)} ({n(r.crates_std)})</td>
                    <td style={cell}><StatusBadge tone={r.status === 'confirmed' ? 'green' : 'amber'}>{r.status}</StatusBadge></td>
                    <td style={cell}>{r.status === 'open' && <><button className="btn btn-secondary" onClick={() => edit(r)}>Edit</button>{' '}<button className="btn btn-primary" disabled={busy} onClick={() => void run(() => api.post(`/mfg/packing/${r.id}/confirm`), 'Could not post.')}>Post to stock</button></>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Page>
  );
}
