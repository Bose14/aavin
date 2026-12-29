import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { Page, PageHeader } from '../../components/PageLayout';
import { JobWork } from './conversion/JobWork';

const TABS = [['in', 'We convert for others'], ['out', 'We send to others']] as const;

/** Conversion both ways: material we convert for others, and material others convert for us. */
function Conversion() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find(([k]) => k === params.get('tab'))?.[0] ?? 'in';
  return (
    <Page>
      <PageHeader title="Conversion" subtitle="Material received to convert for others, and material sent to others to convert." />
      <div className="tab-bar" role="tablist" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
        {TABS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`btn ${tab === k ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setParams({ tab: k }, { replace: true })}>{label}</button>)}
      </div>
      <JobWork key={tab} direction={tab} />
    </Page>
  );
}

export default function StockSection() {
  const { part = '' } = useParams();
  // Conversion is the one part left; an old link to any other part lands on it
  return part === 'receipt' ? <Conversion /> : <Navigate to="/production/stock-statement/receipt" replace />;
}
