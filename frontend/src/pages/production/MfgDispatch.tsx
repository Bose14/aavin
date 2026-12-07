import { DeliteBack } from '../../components/DeliteBack';
import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, getLocalTodayIso } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface Tpl { id: number; name: string; pack_ml: number }
interface D { id: number; dispatch_no: string; gate_pass_no: string; entry_date: string; template_id: number; vehicle_no: string | null; driver: string | null; destination: string | null; pouches: number; expected_kg: number; gross_kg: number | null; tare_kg: number | null; net_kg: number | null; diff_kg: number | null; reason: string | null; status: string }
const cell = { padding: '8px 10px', borderBottom: '1px solid var(--border)', textAlign: 'right' as const, whiteSpace: 'nowrap' as const };
const left = { ...cell, textAlign: 'left' as const };
const inp = { height: 34, padding: '0 8px', border: '1px solid var(--border)', borderRadius: 6, width: 110 };
const n = (v: number | null | undefined, dp = 0) => (v == null ? '-' : Number(v).toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
const blank = { entry_date: getLocalTodayIso(), vehicle_no: '', driver: '', destination: '', pouches: '', gross_kg: '', tare_kg: '', reason: '' };

/** Steps 9: dispatch with gate pass, and weighment. Net weight is gross less tare and is compared with the expected weight. */
export default function MfgDispatch() {
  const [tpls, setTpls] = useState<Tpl[]>([]);
  const [tol, setTol] = useState('');
  const [rows, setRows] = useState<D[]>([]);
  const [tplId, setTplId] = useState<number | null>(null);
  const [f, setF] = useState(blank);
  const [editId, setEditId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const t = (await api.get<{ templates: Tpl[]; weighment_tolerance_kg: number | null }>('/mfg/pack-templates')).data;
      setTpls(t.templates); setTplId((c) => c ?? t.templates[0]?.id ?? null); setTol(t.weighment_tolerance_kg == null ? '' : String(t.weighment_tolerance_kg));
      setRows((await api.get<D[]>('/mfg/dispatches')).data); setError('');
    } catch (err) { setError(getApiErrorMessage(err, 'Could not load dispatches.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>, msg: string) => { setBusy(true); try { await fn(); setError(''); await load(); } catch (err) { setError(getApiErrorMessage(err, msg)); } finally { setBusy(false); } };
  const net = f.gross_kg !== '' && f.tare_kg !== '' ? Number(f.gross_kg) - Number(f.tare_kg) : null;
  const text = (k: keyof typeof blank, label: string, w = 110, num = false) => (
    <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.78rem', gap: 2 }}>{label}
      <input style={{ ...inp, width: w, textAlign: num ? 'right' : 'left' }} inputMode={num ? 'decimal' : undefined} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </label>
  );
  const save = () => run(async () => {
    const body = { ...f, template_id: tplId };
    if (editId) await api.put(`/mfg/dispatches/${editId}`, body); else await api.post('/mfg/dispatches', body);
    setF(blank); setEditId(null);
  }, 'Could not save.');
  const edit = (r: D) => { setEditId(r.id); setTplId(r.template_id); setF({ entry_date: r.entry_date, vehicle_no: r.vehicle_no ?? '', driver: r.driver ?? '', destination: r.destination ?? '', pouches: String(r.pouches), gross_kg: r.gross_kg == null ? '' : String(r.gross_kg), tare_kg: r.tare_kg == null ? '' : String(r.tare_kg), reason: r.reason ?? '' }); };
  const gatePass = (r: D) => {
    const w = window.open('', '_blank', 'width=520,height=640');
    if (!w) return;
    const esc = (s: string | null | undefined) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));
    w.document.write(`<html><body style="font-family:sans-serif;padding:24px"><h2>Gate Pass ${esc(r.gate_pass_no)}</h2><table cellpadding="6">
      <tr><td>Date</td><td>${esc(formatDateDDMMYYYY(r.entry_date))}</td></tr><tr><td>Vehicle</td><td>${esc(r.vehicle_no)}</td></tr><tr><td>Driver</td><td>${esc(r.driver)}</td></tr>
      <tr><td>Destination</td><td>${esc(r.destination)}</td></tr><tr><td>Pouches</td><td>${r.pouches}</td></tr><tr><td>Gross</td><td>${n(r.gross_kg, 1)} KG</td></tr>
      <tr><td>Tare</td><td>${n(r.tare_kg, 1)} KG</td></tr><tr><td>Net</td><td>${n(r.net_kg, 1)} KG</td></tr></table><p style="margin-top:48px">Security ______________ &nbsp; Driver ______________</p></body></html>`);
    w.document.close(); w.print();
  };
  return (
    <Page><DeliteBack />
      <PageHeader title="Dispatch" subtitle="Gate pass and weighment. Net weight = gross - tare, checked against the expected weight." />
      {error && <ErrorBanner message={error} />}
      {loading ? <LoadingSpinner /> : (
        <>
          <div className="card" style={{ padding: 12, marginBottom: 16 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.78rem', gap: 2 }}>Pack
                <select style={{ ...inp, width: 170 }} value={tplId ?? ''} onChange={(e) => setTplId(Number(e.target.value))}>{tpls.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.78rem', gap: 2 }}>Date<input style={inp} type="date" value={f.entry_date} onChange={(e) => setF({ ...f, entry_date: e.target.value })} /></label>
              {text('vehicle_no', 'Vehicle no')}{text('driver', 'Driver', 130)}{text('destination', 'Destination', 150)}{text('pouches', 'Pouches', 90, true)}{text('gross_kg', 'Gross (KG)', 100, true)}{text('tare_kg', 'Tare (KG)', 100, true)}{text('reason', 'Reason (if weight differs)', 190)}
              <button className="btn btn-primary" disabled={busy || !tplId || !f.pouches} onClick={() => void save()}>{editId ? 'Update' : 'Save'}</button>
              {editId && <button className="btn btn-secondary" onClick={() => { setEditId(null); setF(blank); }}>Cancel</button>}
            </div>
            <div style={{ marginTop: 10, fontSize: '0.85rem' }}>Net weight: <strong>{net == null ? '-' : `${n(net, 1)} KG`}</strong> (the expected weight is worked out when you save)</div>
            <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.82rem' }}>
              Weighment tolerance (KG, blank = no check):
              <input style={{ ...inp, width: 80, textAlign: 'right' }} inputMode="decimal" value={tol} onChange={(e) => setTol(e.target.value)} />
              <button className="btn btn-secondary" disabled={busy} onClick={() => void run(() => api.put('/mfg/weighment-tolerance', { value: tol }), 'Could not save the tolerance.')}>Set</button>
            </div>
          </div>
          <div className="card" style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
              <thead><tr style={{ background: '#f8fafc' }}>{['Dispatch', 'Gate pass', 'Date', 'Vehicle', 'Destination', 'Pouches', 'Expected KG', 'Net KG', 'Diff KG', 'Status', ''].map((h, i) => <th key={h + i} style={{ ...(i < 5 ? left : cell), fontWeight: 700 }}>{h}</th>)}</tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td style={left} colSpan={11}>No dispatches yet.</td></tr>}
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td style={left}>{r.dispatch_no}</td><td style={left}>{r.gate_pass_no}</td><td style={left}>{formatDateDDMMYYYY(r.entry_date)}</td><td style={left}>{r.vehicle_no}</td><td style={left}>{r.destination}</td>
                    <td style={cell}>{n(r.pouches)}</td><td style={cell}>{n(r.expected_kg, 1)}</td><td style={cell}>{n(r.net_kg, 1)}</td><td style={cell}>{n(r.diff_kg, 1)}</td>
                    <td style={cell}><StatusBadge tone={r.status === 'confirmed' ? 'green' : 'amber'}>{r.status}</StatusBadge></td>
                    <td style={cell}>
                      {r.status === 'open' && <><button className="btn btn-secondary" onClick={() => edit(r)}>Edit</button>{' '}<button className="btn btn-primary" disabled={busy} onClick={() => void run(() => api.post(`/mfg/dispatches/${r.id}/confirm`), 'Could not post.')}>Dispatch</button></>}
                      {r.status === 'confirmed' && <button className="btn btn-secondary" onClick={() => gatePass(r)}>Gate pass</button>}
                    </td>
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
