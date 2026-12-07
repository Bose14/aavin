import { DeliteBack } from '../../components/DeliteBack';
import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface Q { kg: number; fat: number; snf: number; l: number; nos: number }
interface P { id: number; name: string; unit: string; opening: Q; moves: Record<string, Q>; in_kg: number; out_kg: number; closing: Q }
const cell = { padding: '8px 10px', borderBottom: '1px solid var(--border)', textAlign: 'right' as const, whiteSpace: 'nowrap' as const };
const left = { ...cell, textAlign: 'left' as const };
const n = (v: number, dp = 0) => Number(v).toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp });
const pct = (a: number, kg: number) => (kg > 0 ? (a / kg) * 100 : 0);

/** Step 10: the Delite daily ledger, opening + movements = closing, with quantity, fat and SNF. */
export default function MfgDailyLedger() {
  const [date, setDate] = useState(getLocalTodayIso());
  const [data, setData] = useState<{ closed: boolean; products: P[] } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setData((await api.get<{ closed: boolean; products: P[] }>('/mfg/daily-ledger', { params: { date } })).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the ledger.')); }
  }, [date]);
  useEffect(() => { void load(); }, [load]);
  const head = ['Product', 'Opening KG', 'In KG', 'Out KG', 'Closing KG', 'Closing Lit', 'Closing Nos', 'Fat KG', 'SNF KG', 'Fat %', 'SNF %'];
  return (
    <Page><DeliteBack />
      <PageHeader title="Delite Daily Ledger" subtitle="Opening plus the day's movements gives the closing. Click a product to see the movements.">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ height: 34, padding: '0 8px', border: '1px solid var(--border)', borderRadius: 6 }} />
        {data && <StatusBadge tone={data.closed ? 'green' : 'amber'}>{data.closed ? 'day closed' : 'day open'}</StatusBadge>}
        <button className="btn btn-secondary" onClick={() => window.print()}>Print</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      {!data ? <LoadingSpinner /> : (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
            <thead><tr style={{ background: '#f8fafc' }}>{head.map((h, i) => <th key={h} style={{ ...(i ? cell : left), fontWeight: 700 }}>{h}</th>)}</tr></thead>
            <tbody>
              {data.products.map((p) => (
                <>
                  <tr key={p.id} onClick={() => setOpen(open === p.id ? null : p.id)} style={{ cursor: 'pointer' }}>
                    <td style={left}>{p.name}</td><td style={cell}>{n(p.opening.kg)}</td><td style={cell}>{n(p.in_kg)}</td><td style={cell}>{n(p.out_kg)}</td><td style={{ ...cell, fontWeight: 700 }}>{n(p.closing.kg)}</td>
                    <td style={cell}>{n(p.closing.l)}</td><td style={cell}>{n(p.closing.nos)}</td><td style={cell}>{n(p.closing.fat, 1)}</td><td style={cell}>{n(p.closing.snf, 1)}</td>
                    <td style={cell}>{n(pct(p.closing.fat, p.closing.kg), 2)}</td><td style={cell}>{n(pct(p.closing.snf, p.closing.kg), 2)}</td>
                  </tr>
                  {open === p.id && Object.entries(p.moves).map(([t, q]) => (
                    <tr key={`${p.id}-${t}`} style={{ background: '#f8fafc', fontSize: '0.8rem' }}>
                      <td style={{ ...left, paddingLeft: 24 }}>{t.replace(/_/g, ' ').toLowerCase()}</td><td style={cell} /><td style={cell}>{q.kg > 0 ? n(q.kg) : ''}</td><td style={cell}>{q.kg < 0 ? n(-q.kg) : ''}</td><td style={cell} />
                      <td style={cell}>{q.l ? n(q.l) : ''}</td><td style={cell}>{q.nos ? n(q.nos) : ''}</td><td style={cell}>{n(q.fat, 1)}</td><td style={cell}>{n(q.snf, 1)}</td><td style={cell} /><td style={cell} />
                    </tr>
                  ))}
                  {open === p.id && Object.keys(p.moves).length === 0 && <tr key={`${p.id}-none`}><td style={{ ...left, paddingLeft: 24 }} colSpan={11}>No movements on this date.</td></tr>}
                </>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
