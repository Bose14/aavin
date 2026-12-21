import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import ProductDialog, { KIND_LABEL, UNIT_LABEL } from '../../components/ProductDialog';
import type { ProductRow } from '../../components/ProductDialog';

const columns: DataColumn<ProductRow>[] = [
  { key: 'name', header: 'Product', render: (r) => r.name, sortValue: (r) => r.name, searchValue: (r) => `${r.name} ${r.code}` },
  { key: 'code', header: 'Code', render: (r) => r.code, sortValue: (r) => r.code },
  { key: 'kind', header: 'Kind', render: (r) => (r.kind ? KIND_LABEL[r.kind] ?? r.kind : 'Statement only'), sortValue: (r) => r.kind ?? '' },
  { key: 'unit', header: 'Counted in', render: (r) => UNIT_LABEL[r.unit] ?? r.unit, sortValue: (r) => r.unit },
  { key: 'template', header: 'Preparation template', render: (r) => (r.kind === 'milk_variant' ? (r.has_template ? 'Yes' : <StatusBadge tone="amber">Missing</StatusBadge>) : '-') },
  { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={r.is_active ? 'green' : 'grey'}>{r.is_active ? 'On' : 'Off'}</StatusBadge>, sortValue: (r) => (r.is_active ? 0 : 1) },
];

/** The common product list. A product added by a unit is on for that unit and shown, off, in every other unit, which turns it on for itself. Never deleted. */
export default function ProductionProducts() {
  const [rows, setRows] = useState<ProductRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // null = closed, 'new' = add a product, otherwise the product being changed
  const [dialog, setDialog] = useState<ProductRow | 'new' | null>(null);
  const load = useCallback(async () => {
    try { setRows((await api.get<ProductRow[]>('/mfg/products')).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the products.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const toggle = async (r: ProductRow) => {
    try { await api.put(`/mfg/products/${r.id}`, { name: r.name, is_active: !r.is_active }); await load(); } catch (err) { setError(getApiErrorMessage(err, 'Could not change the product.')); }
  };
  return (
    <Page>
      <PageHeader title="Products" subtitle="The product list is common to all dairy units. A product you add is on for your unit and shown, off, to the others; turn on the ones your unit makes. A milk product needs a preparation template before it can be requested; every other product shows up in Stock once it is on.">
        <button className="btn btn-primary" onClick={() => setDialog('new')}>+ Add product</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <DataTable
        loading={loading}
        rows={rows}
        columns={[...columns, { key: 'switch', header: '', render: (r: ProductRow) => <button className="btn btn-secondary btn-sm" onClick={(e) => { e.stopPropagation(); void toggle(r); }}>{r.is_active ? 'Turn off' : 'Turn on'}</button> }]}
        getRowKey={(r) => String(r.id)}
        onRowClick={(r) => setDialog(r)}
        searchPlaceholder="Search product or code"
        emptyMessage="No products yet."
      />
      {dialog != null && (
        <ProductDialog product={dialog === 'new' ? null : dialog} products={rows} onClose={() => setDialog(null)} onSaved={() => void load()} />
      )}
    </Page>
  );
}
