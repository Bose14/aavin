import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, formatNumber as n } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import CurdSachetEditor from '../../components/CurdSachetEditor';

interface Entry {
  id: number; no: string; entry_date: string; status: string; remarks: string | null; total_nos: number; total_kg: number; issued_l: number; back_l: number; diff_l: number;
  yield_pct: number | null; film_kg: number; film_loss_pct: number | null;
}

/** Curd sachet production: sachets of 100 g, 120 g and 500 g made from the curd milk issued, with the film used. */
export default function CurdSachets() {
  const [rows, setRows] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // null = closed, 'new' = a new entry, otherwise the saved entry being opened
  const [dialog, setDialog] = useState<'new' | number | null>(null);
  const load = useCallback(async () => {
    try { setRows((await api.get<Entry[]>('/mfg/curd-sachets')).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the sachet entries.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const columns: DataColumn<Entry>[] = [
    { key: 'no', header: 'Entry', sortValue: (r) => r.no, searchValue: (r) => `${r.no} ${r.remarks ?? ''}`, render: (r) => r.no },
    { key: 'date', header: 'Date', sortValue: (r) => r.entry_date, render: (r) => formatDateDDMMYYYY(r.entry_date) },
    { key: 'nos', header: 'Sachets (Nos)', align: 'right', render: (r) => n(r.total_nos, 0) },
    { key: 'kg', header: 'Weight (KG)', align: 'right', render: (r) => n(r.total_kg, 1) },
    { key: 'back', header: 'Milk worked back (Lit)', align: 'right', render: (r) => n(r.back_l, 1) },
    { key: 'issued', header: 'Milk issued (Lit)', align: 'right', render: (r) => n(r.issued_l, 1) },
    { key: 'diff', header: 'Difference (Lit)', align: 'right', render: (r) => n(r.diff_l, 1) },
    { key: 'yield', header: 'Yield %', align: 'right', render: (r) => (r.yield_pct == null ? '' : `${n(r.yield_pct, 2)}%`) },
    { key: 'film', header: 'Film (KG)', align: 'right', render: (r) => n(r.film_kg, 2) },
    { key: 'floss', header: 'Film loss %', align: 'right', render: (r) => (r.film_loss_pct == null ? '' : `${n(r.film_loss_pct, 2)}%`) },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={r.status === 'confirmed' ? 'green' : 'amber'}>{r.status}</StatusBadge> },
  ];

  return (
    <Page>
      <PageHeader title="Curd Sachets" subtitle="Sachets of 100 g, 120 g and 500 g made from the curd milk issued, with the film used. Sales and disposal are typed on the Stock page.">
        <button className="btn btn-primary" onClick={() => setDialog('new')}>+ New entry</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <DataTable
        loading={loading}
        rows={rows}
        columns={columns}
        getRowKey={(r) => String(r.id)}
        onRowClick={(r) => setDialog(r.id)}
        searchPlaceholder="Search entry"
        emptyMessage="No curd sachet entries yet."
      />
      {dialog != null && <CurdSachetEditor entryId={dialog === 'new' ? null : dialog} onClose={() => setDialog(null)} onSaved={() => void load()} />}
    </Page>
  );
}
