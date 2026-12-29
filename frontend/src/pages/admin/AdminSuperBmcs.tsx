import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { openDairy } from '../../lib/viewDairy';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { StatCard } from '../../components/StatCard';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface Bmc {
  id: string; dairy_unit_id: string; name: string; bmc_code: string | null; kind: string | null; team_name: string | null; route_name: string | null;
  milk_type: string | null; capacity_litres: string | number | null; is_active: boolean | null; dairy_units: { name: string } | null;
}

export default function AdminSuperBmcs() {
  const [rows, setRows] = useState<Bmc[]>([]);
  const [dairy, setDairy] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows((await api.get<{ bmcs: Bmc[] }>('/super/bmcs')).data.bmcs);
      setError('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the BMCs.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const dairies = [...new Map(rows.map((r) => [String(r.dairy_unit_id), r.dairy_units?.name ?? String(r.dairy_unit_id)])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const shown = rows.filter((r) => !dairy || String(r.dairy_unit_id) === dairy);
  const active = shown.filter((r) => r.is_active !== false);
  const columns: DataColumn<Bmc>[] = [
    { key: 'dairy', header: 'Dairy', sortValue: (r) => r.dairy_units?.name ?? '', searchValue: (r) => r.dairy_units?.name ?? '', render: (r) => r.dairy_units?.name ?? '—' },
    { key: 'name', header: 'BMC', sortValue: (r) => r.name, searchValue: (r) => r.name, render: (r) => <strong>{r.name}</strong> },
    { key: 'bmc_code', header: 'Code', sortValue: (r) => r.bmc_code ?? '', searchValue: (r) => r.bmc_code ?? '', render: (r) => r.bmc_code ?? '—' },
    { key: 'kind', header: 'Type', sortValue: (r) => r.kind ?? '', render: (r) => r.kind ?? 'BMC' },
    { key: 'team_name', header: 'Team', sortValue: (r) => r.team_name ?? '', searchValue: (r) => r.team_name ?? '', render: (r) => r.team_name ?? '—' },
    { key: 'route_name', header: 'Route', sortValue: (r) => r.route_name ?? '', render: (r) => r.route_name ?? '—' },
    { key: 'milk_type', header: 'Milk', sortValue: (r) => r.milk_type ?? '', render: (r) => r.milk_type ?? '—' },
    { key: 'capacity', header: 'Capacity (L)', align: 'right', sortValue: (r) => Number(r.capacity_litres ?? 0), render: (r) => formatNumber(Number(r.capacity_litres ?? 0), 0) },
    { key: 'status', header: 'Status', sortValue: (r) => (r.is_active === false ? 1 : 0), render: (r) => <StatusBadge tone={r.is_active === false ? 'amber' : 'green'}>{r.is_active === false ? 'Inactive' : 'Active'}</StatusBadge> },
    {
      key: 'act', header: '', render: (r) => (
        <button type="button" className="btn-secondary btn-sm" onClick={() => openDairy({ id: String(r.dairy_unit_id), name: r.dairy_units?.name ?? '' }, '/admin/bmcs')}>Open dairy</button>
      ),
    },
  ];

  return (
    <Page>
      <PageHeader title="BMCs" subtitle="Every BMC and collection centre of every dairy. Open a dairy to see or change its own BMCs." />
      <div className="rf-bar">
        <select value={dairy} onChange={(e) => setDairy(e.target.value)} aria-label="Dairy">
          <option value="">All dairies</option>
          {dairies.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading && <PageLoader />}
      {!loading && !error && (
        <>
          <div className="stats-grid stats-grid-row">
            <StatCard label="BMCs listed" value={formatNumber(shown.length, 0)} sub={`${formatNumber(active.length, 0)} active`} />
            <StatCard label="Dairies" value={formatNumber(dairy ? 1 : dairies.length, 0)} />
            <StatCard label="Capacity" value={`${formatNumber(active.reduce((t, r) => t + Number(r.capacity_litres ?? 0), 0), 0)} L`} sub="active BMCs" />
          </div>
          <DataTable rows={shown} columns={columns} getRowKey={(r) => String(r.id)} paginate={false} dense searchPlaceholder="Search BMC, code, team…" />
        </>
      )}
    </Page>
  );
}
