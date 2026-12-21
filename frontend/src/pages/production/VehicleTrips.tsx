import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { formatDateDDMMYYYY, formatNumber as n } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import type { BadgeTone } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import VehicleStepDialog from '../../components/VehicleStepDialog';
import type { StepMode, Trip } from '../../components/VehicleStepDialog';

const STAGE: Record<string, { label: string; tone: BadgeTone }> = {
  at_gate: { label: 'At gate - first weight', tone: 'amber' }, first_weighed: { label: 'Waiting for production', tone: 'indigo' }, production_done: { label: 'Waiting for second weight', tone: 'amber' },
  second_weighed: { label: 'Waiting to go out', tone: 'amber' }, out: { label: 'Out', tone: 'green' }, cancelled: { label: 'Cancelled', tone: 'grey' },
};

/**
 * Vehicles that take our products out (tare, load, gross) or bring bought products in (gross, unload, tare).
 * The gate team does entry, weighments and out; the production team does loading / receiving. Same list for both, different buttons.
 */
export default function VehicleTrips() {
  const { profile } = useAuth();
  const role = String(profile?.role ?? '').toLowerCase();
  const [rows, setRows] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(true);
  const [dialog, setDialog] = useState<StepMode | null>(null);
  const load = useCallback(async () => {
    try { setRows((await api.get<Trip[]>('/vehicle-trips', { params: { open: open ? 1 : undefined } })).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the vehicles.')); } finally { setLoading(false); }
  }, [open]);
  useEffect(() => { void load(); }, [load]);
  const call = async (path: string, msg: string, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    try { await api.post(path); await load(); } catch (err) { setError(getApiErrorMessage(err, msg)); }
  };

  const action = (t: Trip) => {
    const nx = t.next;
    const btns: React.ReactNode[] = [];
    if (nx && nx.team === 'gate' && role === 'gate') {
      if (nx.step === 'out') btns.push(<button key="o" className="btn btn-primary btn-sm" onClick={() => void call(`/vehicle-trips/${t.id}/out`, 'Could not take the vehicle out.', `Take ${t.vehicle_no} out?`)}>Vehicle out</button>);
      else btns.push(<button key="w" className="btn btn-primary btn-sm" onClick={() => setDialog({ kind: 'weight', trip: t })}>{(nx.step === 'first_weight' ? t.first_weight : t.first_weight === 'tare' ? 'gross' : 'tare') === 'tare' ? 'Tare weight' : 'Gross weight'}</button>);
    }
    if (nx && nx.team === 'production' && role === 'production') btns.push(<button key="p" className="btn btn-primary btn-sm" onClick={() => setDialog({ kind: 'production', trip: t })}>{t.direction === 'dispatch' ? 'Load' : 'Receive'}</button>);
    if ((t.stage === 'at_gate' || t.stage === 'first_weighed') && (role === 'gate' || role === 'production')) btns.push(<button key="c" className="btn btn-secondary btn-sm" onClick={() => void call(`/vehicle-trips/${t.id}/cancel`, 'Could not cancel.', `Cancel the trip of ${t.vehicle_no}?`)}>Cancel</button>);
    return <div style={{ display: 'flex', gap: 6 }}>{btns}</div>;
  };

  const columns: DataColumn<Trip>[] = [
    { key: 'trip', header: 'Trip', render: (r) => r.trip_no, sortValue: (r) => r.id, searchValue: (r) => `${r.trip_no} ${r.vehicle_no} ${r.driver ?? ''} ${r.party ?? ''}` },
    { key: 'date', header: 'Date', render: (r) => formatDateDDMMYYYY(r.entry_date), sortValue: (r) => r.entry_date },
    { key: 'vehicle', header: 'Vehicle', render: (r) => r.vehicle_no, sortValue: (r) => r.vehicle_no },
    { key: 'driver', header: 'Driver', render: (r) => [r.driver, r.driver_phone].filter(Boolean).join(' · ') || '-' },
    { key: 'type', header: 'Type', render: (r) => (r.direction === 'dispatch' ? 'Dispatch (out)' : 'Purchase (in)') },
    { key: 'party', header: 'Party', render: (r) => r.party ?? '-' },
    { key: 'items', header: 'Products', render: (r) => (r.items.length ? r.items.map((i) => `${i.product} ${n(i.qty, i.uom === 'nos' ? 0 : 1)} ${i.uom === 'nos' ? 'Nos' : 'KG'}`).join(', ') : '-') },
    { key: 'tare', header: 'Tare KG', render: (r) => (r.tare_kg == null ? '-' : n(r.tare_kg, 1)), align: 'right' },
    { key: 'gross', header: 'Gross KG', render: (r) => (r.gross_kg == null ? '-' : n(r.gross_kg, 1)), align: 'right' },
    { key: 'net', header: 'Net KG', render: (r) => (r.net_kg == null ? '-' : n(r.net_kg, 1)), align: 'right' },
    { key: 'stage', header: 'Status', render: (r) => <StatusBadge tone={STAGE[r.stage].tone}>{STAGE[r.stage].label}</StatusBadge>, sortValue: (r) => r.stage },
    { key: 'action', header: '', render: action },
  ];

  return (
    <Page>
      <PageHeader title="Vehicle Trips" subtitle="Dispatch: gate entry, tare, loading by production, gross, vehicle out. Purchase: gate entry, gross, receiving by production, tare, vehicle out. Gate does the weighments; production does loading.">
        {role === 'gate' && <button className="btn btn-primary" onClick={() => setDialog({ kind: 'entry' })}>+ Vehicle entry</button>}
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.85rem' }}><input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} /> Vehicles inside only</label>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <DataTable loading={loading} rows={rows} columns={columns} getRowKey={(r) => String(r.id)} searchPlaceholder="Search vehicle, driver or party" emptyMessage="No vehicles." />
      {dialog && <VehicleStepDialog mode={dialog} onClose={() => setDialog(null)} onDone={() => void load()} />}
    </Page>
  );
}
