import { useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { ErrorBanner } from './UiPrimitives';

export interface Entries {
  tanks: Record<string, { qty: number; type: string }>;
  waiting: Array<{ tanker: string; inv_no: string; qty: number }>;
  curd_100: number; curd_500: number; to_nd: number; to_snr: number;
}

const TANKS = ['RMST-1', 'RMST-2', 'PMST-1', 'PMST-2', 'PMST-3', 'PMST-4', 'HMST-1', 'HMST-2', 'HMST-3', 'CMST', 'PCMST', 'R.CON', 'RINSE', 'PCST'];
const NUMBERS = [['curd_100', 'Curd 100g pouches (Nos)'], ['curd_500', 'Curd 500g pouches (Nos)'], ['to_nd', 'BMCs to ND-RCM (L)'], ['to_snr', 'BMCs to SNR-RCM (L)']] as const;
const str = (v: number | undefined) => (v ? String(v) : '');

/** The day's figures no other screen records. */
export default function MilkRecEntriesForm({ date, saved, ready, onSaved }: { date: string; saved: Entries; ready: boolean; onSaved: () => void }) {
  const [tanks, setTanks] = useState(() => TANKS.map((t) => ({ name: t, qty: str(saved.tanks[t]?.qty), type: saved.tanks[t]?.type ?? '' })));
  const [waiting, setWaiting] = useState(() => [0, 1, 2].map((n) => ({ tanker: saved.waiting[n]?.tanker ?? '', inv_no: saved.waiting[n]?.inv_no ?? '', qty: str(saved.waiting[n]?.qty) })));
  const [other, setOther] = useState(() => ({ curd_100: str(saved.curd_100), curd_500: str(saved.curd_500), to_nd: str(saved.to_nd), to_snr: str(saved.to_snr) }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true); setError('');
    try {
      await api.put(`/mfg/milk-rec/entries/${date}`, { ...other, waiting, tanks: Object.fromEntries(tanks.map((t) => [t.name, { qty: t.qty, type: t.type }])) });
      onSaved();
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save the entries.')); } finally { setBusy(false); }
  };
  const input = (label: string, value: string, change: (v: string) => void, decimal = true) => (
    <input className="cell-input" aria-label={label} inputMode={decimal ? 'decimal' : undefined} value={value} disabled={!ready} onChange={(e) => change(e.target.value)} />
  );

  return (
    <div className="card" style={{ padding: 12, marginTop: 16 }}>
      <strong>Daily entries for this report</strong>
      {!ready && <p style={{ color: 'var(--text-muted)' }}>Not set up yet: the database change for these entries has to be run first.</p>}
      {error && <ErrorBanner message={error} />}
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', alignItems: 'start', margin: '8px 0' }}>
        <table className="data-grid">
          <thead><tr><th className="l">Tank</th><th>Qty (L)</th><th className="l">Milk type</th></tr></thead>
          <tbody>
            {tanks.map((t, n) => {
              const set = (patch: Partial<typeof t>) => setTanks(tanks.map((x, k) => (k === n ? { ...x, ...patch } : x)));
              return <tr key={t.name}><td className="l">{t.name}</td><td>{input(`${t.name} quantity`, t.qty, (qty) => set({ qty }))}</td><td>{input(`${t.name} milk type`, t.type, (type) => set({ type }), false)}</td></tr>;
            })}
          </tbody>
        </table>
        <table className="data-grid">
          <thead><tr><th className="l">Waiting tanker</th><th className="l">Inv. no</th><th>Qty (L)</th></tr></thead>
          <tbody>
            {waiting.map((w, n) => {
              const set = (patch: Partial<typeof w>) => setWaiting(waiting.map((x, k) => (k === n ? { ...x, ...patch } : x)));
              return <tr key={n}><td>{input(`Waiting tanker ${n + 1}`, w.tanker, (tanker) => set({ tanker }), false)}</td><td>{input(`Invoice ${n + 1}`, w.inv_no, (inv_no) => set({ inv_no }), false)}</td><td>{input(`Quantity ${n + 1}`, w.qty, (qty) => set({ qty }))}</td></tr>;
            })}
          </tbody>
        </table>
        <table className="data-grid">
          <tbody>
            {NUMBERS.map(([key, label]) => <tr key={key}><td className="l">{label}</td><td>{input(label, other[key], (v) => setOther({ ...other, [key]: v }))}</td></tr>)}
          </tbody>
        </table>
      </div>
      <button className="btn btn-primary" disabled={busy || !ready} onClick={() => void save()}>{busy ? 'Saving...' : 'Save'}</button>
    </div>
  );
}
