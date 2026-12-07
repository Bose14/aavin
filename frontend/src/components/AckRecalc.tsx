import { useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { getLocalTodayIso } from '../lib/format';

interface Result { trips: number; updated: number; dry_run: boolean; sample: Array<{ trip_id: string; trip_date: string; fat_before: number | null; fat_after: number; snf_before: number | null; snf_after: number }> }

/** Admin: recalculate finished trips' acknowledgements with the tanker-average method. Check first, then apply. */
export function AckRecalc() {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState('2026-01-01');
  const [to, setTo] = useState(getLocalTodayIso());
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (dry: boolean) => {
    if (!dry && !window.confirm(`Rewrite the acknowledgements of every finished trip from ${from} to ${to}? Reports for those dates will change.`)) return;
    setBusy(true);
    try { setRes((await api.post<Result>('/tanker/recalculate-acknowledgements', { from, to, dry_run: dry })).data); setError(''); }
    catch (err) { setError(getApiErrorMessage(err, 'Could not recalculate.')); } finally { setBusy(false); }
  };
  if (!open) return <div style={{ marginBottom: 12 }}><button className="btn btn-secondary" onClick={() => setOpen(true)}>Recalculate older acknowledgements</button></div>;
  const inp = { height: 34, padding: '0 8px', border: '1px solid var(--border)', borderRadius: 6 };
  return (
    <div className="card" style={{ padding: 12, marginBottom: 12 }}>
      <strong>Recalculate acknowledgements (tanker average)</strong>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
        <input type="date" style={inp} value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" style={inp} value={to} onChange={(e) => setTo(e.target.value)} />
        <button className="btn btn-secondary" disabled={busy} onClick={() => void run(true)}>Check only</button>
        <button className="btn btn-primary" disabled={busy} onClick={() => void run(false)}>Apply</button>
        <button className="btn btn-secondary" onClick={() => { setOpen(false); setRes(null); }}>Close</button>
      </div>
      {error && <div style={{ color: '#b91c1c', marginTop: 8 }}>{error}</div>}
      {res && (
        <div style={{ marginTop: 10, fontSize: '0.85rem' }}>
          {res.dry_run ? `Check only: ${res.trips} finished trips in range. First changes:` : `Done: ${res.updated} of ${res.trips} trips recalculated.`}
          <table style={{ marginTop: 6, borderCollapse: 'collapse' }}>
            <thead><tr>{['Trip', 'Date', 'Fat', 'SNF'].map((h) => <th key={h} style={{ textAlign: 'left', padding: '2px 10px' }}>{h}</th>)}</tr></thead>
            <tbody>{res.sample.map((r) => <tr key={r.trip_id}><td style={{ padding: '2px 10px' }}>{r.trip_id}</td><td style={{ padding: '2px 10px' }}>{r.trip_date}</td><td style={{ padding: '2px 10px' }}>{r.fat_before ?? '-'} → {r.fat_after}</td><td style={{ padding: '2px 10px' }}>{r.snf_before ?? '-'} → {r.snf_after}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
