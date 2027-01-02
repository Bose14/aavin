import { useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../../lib/api';
import { formatNumber as n, ddmmyyyy } from '../../../lib/format';
import { ErrorBanner } from '../../../components/UiPrimitives';
import { PageLoader } from '../../../components/LoadingSpinner';
import { unitName } from './types';
import { moved, type Dashboard } from './dashboard';
import { Overview } from './Overview';
import { ProductList } from './ProductList';
import { ProductDetail } from './ProductDetail';
import { Breakdown } from './Breakdown';
import './dashboard.css';

const daysBefore = (date: string, k: number) => new Date(Date.parse(`${date}T00:00:00Z`) - k * 86_400_000).toISOString().slice(0, 10);

/** Every product of a period: its stock, what was made, sold, sent and used, and its fat and SNF. */
export function StockDashboard({ date, version }: { date: string; version: number }) {
  const [from, setFrom] = useState(daysBefore(date, 13));
  const [d, setD] = useState<Dashboard | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState('');
  const start = from > date ? date : from;
  useEffect(() => {
    let live = true;
    api.get<Dashboard>('/mfg/stock-dashboard', { params: { from: start, to: date } })
      .then((r) => { if (live) { setD(r.data); setError(''); } })
      .catch((err) => { if (live) setError(getApiErrorMessage(err, 'Could not load the dashboard.')); });
    return () => { live = false; };
  }, [start, date, version]);

  const picker = (
    <div className="sd-period">
      <label>From <input type="date" value={start} max={date} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
      <span>to <strong>{ddmmyyyy(date)}</strong></span>
    </div>
  );
  if (!d) return <div className="sd">{picker}{error ? <ErrorBanner message={error} /> : <PageLoader />}</div>;

  // packing film and boards are counted apart: they are not milk, so they have no fat or SNF
  const all = d.products.filter(moved);
  const products = all.filter((p) => p.kind !== 'consumable');
  const packing = all.filter((p) => p.kind === 'consumable');
  const short = all.filter((p) => p.figures.closing.qty < -0.0005);
  const current = products.find((p) => p.id === selected) ?? products.find((p) => p.figures.sales.qty > 0.0005) ?? products[0];
  const stale = d.from !== start || d.to !== date;

  return (
    <div className="sd" aria-busy={stale} style={{ opacity: stale ? 0.6 : 1 }}>
      {picker}
      {error && <ErrorBanner message={error} />}
      {short.length > 0 && (
        <div className="sd-alert" role="status">
          <strong>⚠ Stock below zero</strong>
          {short.map((p) => <button key={p.id} type="button" onClick={() => setSelected(p.id)}>{p.name}: {n(p.figures.closing.qty, 0)} {unitName(p.unit)}</button>)}
        </div>
      )}
      {products.length === 0 || !current ? <section className="sd-panel"><p className="sd-empty">No stock or movement between these dates. Choose an earlier From date, or add an opening entry.</p></section> : (
        <>
          <Overview products={products} days={d.days} milkId={d.products.find((p) => p.code === 'WHOLE_MILK')?.id} />
          <div className="sd-work">
            <ProductList products={products} days={d.days} selected={current.id} onSelect={setSelected} />
            <ProductDetail product={current} days={d.days.filter((x) => x.product_id === current.id)} />
          </div>
          <Breakdown products={products} all={all} />
        </>
      )}
      {packing.length > 0 && (
        <section className="sd-panel">
          <h3>Packing material</h3>
          <ul className="sd-packing">
            {packing.map((p) => (
              <li key={p.id}><span>{p.name}</span><b className={p.figures.closing.qty < -0.0005 ? 'sd-neg' : undefined}>{n(p.figures.closing.qty, 1)} {unitName(p.unit)}</b><small>Used {n(p.figures.used.qty, 1)}, received {n(p.figures.received.qty, 1)}</small></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
