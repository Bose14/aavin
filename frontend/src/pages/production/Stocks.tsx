import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';
import { StockDashboard } from './stocks/StockDashboard';
import { StockList } from './stocks/StockList';
import { StockEntry } from './stocks/StockEntry';
import { StockClose } from './stocks/StockClose';
import type { DayProduct } from './stocks/types';

const TABS = [['dashboard', 'Dashboard'], ['stock', 'Current stock'], ['entry', 'Add opening / entry'], ['close', 'Close the day']] as const;
interface Daily { date: string; closed: boolean; products: DayProduct[] }

/** Stocks: the dashboard, the stock of every product, typed entries and the day close, all for one date. */
export default function Stocks() {
  const [date, setDate] = useState(getLocalTodayIso());
  const [params, setParams] = useSearchParams();
  const tab = TABS.find(([k]) => k === params.get('tab'))?.[0] ?? 'dashboard';
  const [d, setD] = useState<Daily | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setD((await api.get<Daily>('/mfg/daily-ledger', { params: { date } })).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the stock.')); }
  }, [date]);
  useEffect(() => { void load(); }, [load]);
  const changed = async () => { await load(); setVersion((v) => v + 1); };
  const ready = d && d.date === date;
  return (
    <Page>
      <PageHeader title="Stocks" subtitle="Stock of every product, opening and other entries, and the day close.">
        <input type="date" aria-label="Date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} style={{ height: 34, padding: '0 8px', border: '1px solid var(--border)', borderRadius: 6 }} />
        {ready && d.closed && <StatusBadge tone="green">day closed</StatusBadge>}
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      {!ready ? (!error && <PageLoader />) : (
        <>
          <div className="tab-bar" role="tablist" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
            {TABS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`btn ${tab === k ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setParams({ tab: k }, { replace: true })}>{label}</button>)}
          </div>
          {tab === 'dashboard' && <StockDashboard date={date} products={d.products} version={version} />}
          {tab === 'stock' && <StockList products={d.products} />}
          {tab === 'entry' && <StockEntry date={date} products={d.products} onSaved={changed} />}
          {tab === 'close' && <StockClose key={version} date={date} products={d.products} onSaved={changed} />}
        </>
      )}
    </Page>
  );
}
