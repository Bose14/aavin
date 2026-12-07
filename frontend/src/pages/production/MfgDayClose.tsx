import { DeliteBack } from '../../components/DeliteBack';
import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface L { product_id: number; name: string; unit: string; system_qty: number; physical_qty: number | null; diff_qty: number | null; reason: string }
interface Close { date: string; status: string; remarks: string; lines: L[] }
const cell = { padding: '8px 10px', borderBottom: '1px solid var(--border)', textAlign: 'right' as const, whiteSpace: 'nowrap' as const };
const left = { ...cell, textAlign: 'left' as const };
const n = (v: number | null, dp = 2) => (v == null ? '-' : Number(v).toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
const unitLabel = (u: string) => (u === 'L' ? 'Lit' : u === 'Nos' ? 'Nos' : 'KG');

/** Step 10: day close. Enter what was physically counted; differences need a reason and are posted as adjustments. */
export default function MfgDayClose() {
  const [date, setDate] = useState(getLocalTodayIso());
  const [d, setD] = useState<Close | null>(null);
  const [phys, setPhys] = useState<Record<number, { q: string; reason: string }>>({});
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const apply = (c: Close) => {
    setD(c); setRemarks(c.remarks);
    setPhys(Object.fromEntries(c.lines.map((l) => [l.product_id, { q: l.physical_qty == null ? '' : String(l.physical_qty), reason: l.reason ?? '' }])));
  };
  const load = useCallback(async () => {
    try { apply((await api.get<Close>(`/mfg/day-close/${date}`)).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the day close.')); }
  }, [date]);
  useEffect(() => { void load(); }, [load]);
  const save = async () => {
    if (!d) return false;
    setBusy(true);
    try { apply((await api.put<Close>(`/mfg/day-close/${date}`, { remarks, lines: d.lines.map((l) => ({ product_id: l.product_id, physical_qty: phys[l.product_id]?.q ?? '', reason: phys[l.product_id]?.reason })) })).data); setError(''); return true; }
    catch (err) { setError(getApiErrorMessage(err, 'Could not save.')); return false; } finally { setBusy(false); }
  };
  const close = async () => {
    if (!(await save())) return;
    setBusy(true);
    try { await api.post(`/mfg/day-close/${date}/confirm`); await load(); } catch (err) { setError(getApiErrorMessage(err, 'Could not close the day.')); } finally { setBusy(false); }
  };
  const closed = d?.status === 'confirmed';
  return (
    <Page><DeliteBack />
      <PageHeader title="Day Close" subtitle="Count the stock, enter it here, and close the day. A closed day cannot take new postings.">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ height: 34, padding: '0 8px', border: '1px solid var(--border)', borderRadius: 6 }} />
        {d && <StatusBadge tone={closed ? 'green' : 'amber'}>{closed ? 'closed' : d.status === 'open' ? 'draft' : 'not started'}</StatusBadge>}
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      {!d ? <LoadingSpinner /> : (
        <>
          <div className="card" style={{ overflowX: 'auto', marginBottom: 12 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
              <thead><tr style={{ background: '#f8fafc' }}>{['Product', 'System closing', 'Physical count', 'Difference', 'Reason'].map((h, i) => <th key={h} style={{ ...(i === 0 || i === 4 ? left : cell), fontWeight: 700 }}>{h}</th>)}</tr></thead>
              <tbody>
                {d.lines.map((l) => {
                  const p = phys[l.product_id] ?? { q: '', reason: '' };
                  const diff = p.q === '' ? null : Math.round((Number(p.q) - l.system_qty) * 1000) / 1000;
                  const bad = diff != null && Math.abs(diff) > 0.0005;
                  return (
                    <tr key={l.product_id}>
                      <td style={left}>{l.name}</td><td style={cell}>{n(l.system_qty)} {unitLabel(l.unit)}</td>
                      <td style={cell}>{closed ? n(l.physical_qty) : <input style={{ height: 30, width: 110, textAlign: 'right', padding: '0 6px', border: '1px solid var(--border)', borderRadius: 6 }} inputMode="decimal" value={p.q} onChange={(e) => setPhys({ ...phys, [l.product_id]: { ...p, q: e.target.value } })} />}</td>
                      <td style={{ ...cell, color: bad ? '#b91c1c' : undefined, fontWeight: bad ? 700 : 400 }}>{n(diff)}</td>
                      <td style={left}>{closed ? l.reason : <input style={{ height: 30, width: 200, padding: '0 6px', border: `1px solid ${bad && !p.reason ? '#dc2626' : 'var(--border)'}`, borderRadius: 6 }} placeholder={bad ? 'Reason required' : ''} value={p.reason} onChange={(e) => setPhys({ ...phys, [l.product_id]: { ...p, reason: e.target.value } })} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!closed && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input style={{ height: 34, padding: '0 8px', border: '1px solid var(--border)', borderRadius: 6, width: 260 }} placeholder="Remarks" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
              <button className="btn btn-secondary" disabled={busy} onClick={() => void save()}>Save counts</button>
              <button className="btn btn-primary" disabled={busy} onClick={() => void close()}>Close the day</button>
            </div>
          )}
        </>
      )}
    </Page>
  );
}
