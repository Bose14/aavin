import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../lib/api';
import { Page, PageHeader } from '../../components/PageLayout';

interface Tile { to: string; title: string; hint: string; count?: string }

const open = (rows: Array<{ status: string }>, ...statuses: string[]) => rows.filter((r) => statuses.includes(r.status)).length;

/** Every Delite step as its own entry. Nothing here waits for another step; each form checks only what its own numbers need. */
export default function DeliteOperations() {
  const navigate = useNavigate();
  const [counts, setCounts] = useState<Record<string, string>>({});
  useEffect(() => {
    (async () => {
      const get = async <T,>(url: string): Promise<T[]> => { try { return (await api.get<T[]>(url)).data; } catch { return []; } };
      const [req, charts, batches, packing, disp] = await Promise.all([
        get<{ status: string }>('/mfg/requests'), get<{ status: string }>('/mfg/charts'), get<{ status: string }>('/mfg/batches'), get<{ status: string }>('/mfg/packing'), get<{ status: string }>('/mfg/dispatches'),
      ]);
      setCounts({
        requests: `${open(req, 'requested', 'new', 'open', 'submitted')} waiting`,
        charts: `${open(charts, 'draft', 'submitted', 'approved')} to issue`,
        issue: `${open(charts, 'approved')} approved, ${open(charts, 'issued')} issued`,
        batches: `${open(batches, 'open')} open`,
        packing: `${open(packing, 'open')} not posted`,
        dispatch: `${open(disp, 'open')} not posted`,
      });
    })();
  }, []);
  const tiles: Tile[] = [
    { to: '/production/requests', title: 'Production Requests', hint: 'What is to be made and how much', count: counts.requests },
    { to: '/production/charts', title: 'Preparation Charts', hint: 'Chart, approval, issue to production', count: counts.charts },
    { to: '/production/batches', title: 'Production Batches', hint: 'Actuals, lab test, post to stock', count: counts.batches },
    { to: '/production/packing', title: 'Packing', hint: 'Pouches, burst, film and crates', count: counts.packing },
    { to: '/production/dispatch', title: 'Dispatch', hint: 'Gate pass and weighment', count: counts.dispatch },
    { to: '/production/stock', title: 'Stock', hint: 'Quantity, fat and SNF of every product' },
    { to: '/production/delite-ledger', title: 'Delite Daily Ledger', hint: 'Opening, movements, closing for any date' },
    { to: '/production/day-close', title: 'Day Close', hint: 'Physical count and balance, any time' },
  ];
  return (
    <Page>
      <PageHeader title="Delite Operations" subtitle="Open any step at any time. Each one is a separate entry." />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12 }}>
        {tiles.map((t) => (
          <button key={t.to} className="card" onClick={() => navigate(t.to)} style={{ textAlign: 'left', padding: 16, cursor: 'pointer', border: '1px solid var(--border)', background: '#fff', borderRadius: 10 }}>
            <div style={{ fontWeight: 700, fontSize: '1rem' }}>{t.title}</div>
            <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: 4 }}>{t.hint}</div>
            {t.count && <div style={{ marginTop: 10, fontSize: '0.85rem', fontWeight: 600, color: '#4338ca' }}>{t.count}</div>}
          </button>
        ))}
      </div>
    </Page>
  );
}
