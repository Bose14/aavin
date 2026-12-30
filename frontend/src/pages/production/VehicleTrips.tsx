import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { formatDateDDMMYYYY, formatDateTimeDDMMYYYY, formatNumber as n, getLocalTodayIso } from '../../lib/format';
import { ConfirmDialog, ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import type { BadgeTone } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import { WeighmentSlipButton } from '../../components/WeighmentSlipButton';
import { printVehicleGatePass } from '../../lib/vehicleGatePass';
import VehicleStepDialog from '../../components/VehicleStepDialog';
import type { StepMode, Trip } from '../../components/VehicleStepDialog';
import VehicleEditDialog, { VehicleHistoryDialog } from '../../components/VehicleEditDialog';

const STAGE: Record<string, { label: string; tone: BadgeTone }> = {
  at_gate: { label: 'At gate - first weight', tone: 'amber' }, first_weighed: { label: 'Waiting for loading', tone: 'indigo' }, production_done: { label: 'Waiting for second weight', tone: 'amber' },
  second_weighed: { label: 'Waiting for gate pass / out', tone: 'amber' }, out: { label: 'Out', tone: 'green' }, cancelled: { label: 'Cancelled', tone: 'grey' },
};

export type VehicleView = 'records' | 'entry' | 'weighment' | 'loading' | 'out';
const VIEW: Record<VehicleView, { title: string; subtitle: string; stages: string[] | null }> = {
  records: { title: 'Vehicle Trips', subtitle: 'Every vehicle with where it is, and the crates it took out. Crates not returned carry a penalty (rate in Loss Norms & Unit Setup).', stages: null },
  entry: { title: 'Marketing Vehicle Entry', subtitle: 'Enter a vehicle that arrives at the gate. This list is the day\'s entries; the weighment is done under Weighment.', stages: null },
  weighment: { title: 'Weighment', subtitle: 'Vehicles waiting for the weighbridge. A vehicle taking products out is weighed empty first (tare); one bringing bought products is weighed full first (gross).', stages: ['at_gate', 'production_done'] },
  loading: { title: 'Loading / Receiving', subtitle: 'Vehicles that have had their first weighment. Enter what is loaded (stock goes out) or received (stock comes in).', stages: ['first_weighed'] },
  out: { title: 'Vehicle Out', subtitle: 'Vehicles with both weighments done. Each vehicle gets its gate pass here first, then goes out.', stages: ['second_weighed'] },
};

/**
 * Vehicles that take our products out (tare, load, gross) or bring bought products in (gross, unload, tare).
 * Gate and Production can both do every step: entry, weighments, loading / receiving, gate pass and out. Production also has the report.
 */
export default function VehicleTrips({ view = 'records' }: { view?: VehicleView }) {
  const { profile } = useAuth();
  const role = String(profile?.role ?? '').toLowerCase();
  const v = VIEW[view];
  const canGateSteps = role === 'gate' || role === 'production';
  const [rows, setRows] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // records view filters (the step pages list only the vehicles waiting at that step)
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [status, setStatus] = useState('all');
  const [dialog, setDialog] = useState<StepMode | null>(null);
  const [edit, setEdit] = useState<Trip | null>(null);
  const [history, setHistory] = useState<Trip | null>(null);
  const load = useCallback(async () => {
    try { setRows((await api.get<Trip[]>('/vehicle-trips', { params: { open: (view !== 'records' && view !== 'entry') || status === 'inside' ? 1 : undefined, from: view === 'entry' ? getLocalTodayIso() : view === 'records' && from ? from : undefined, to: view === 'entry' ? getLocalTodayIso() : view === 'records' && to ? to : undefined } })).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the vehicles.')); } finally { setLoading(false); }
  }, [status, from, to, view]);
  useEffect(() => { void load(); }, [load]);
  // asks inside the application (never the browser's own alert box) before a step that cannot be taken back
  const [ask, setAsk] = useState<{ path: string; msg: string; title: string; text: string; label: string; danger: boolean } | null>(null);
  const call = async (path: string, msg: string) => {
    try { await api.post(path); await load(); } catch (err) { setError(getApiErrorMessage(err, msg)); }
  };
  const issuePass = async (t: Trip) => {
    try { const r = await api.post<{ gate_pass_no: string }>(`/vehicle-trips/${t.id}/gate-pass`); await load(); printVehicleGatePass({ ...t, gate_pass_no: r.data.gate_pass_no, gate_pass_at: new Date().toISOString(), gate_pass_by: String(profile?.full_name ?? '') }); } catch (err) { setError(getApiErrorMessage(err, 'Could not issue the gate pass.')); }
  };
  const run = async () => { const a = ask; setAsk(null); if (a) await call(a.path, a.msg); };

  const action = (t: Trip) => {
    const nx = t.next;
    const btns: React.ReactNode[] = [];
    if (t.gate_pass_no && t.stage !== 'cancelled') btns.push(<button key="r" className="btn btn-secondary btn-sm" onClick={() => printVehicleGatePass(t)}>Print pass {t.gate_pass_no}</button>);
    // a purchase that went out before purchases had gate passes can still be given one
    if (t.direction === 'purchase' && t.stage === 'out' && !t.gate_pass_no && canGateSteps) btns.push(<button key="l" className="btn btn-secondary btn-sm" onClick={() => void issuePass(t)}>Issue gate pass</button>);
    if (view !== 'entry' && view !== 'loading' && nx && nx.step !== 'production' && canGateSteps) {
      if (nx.step === 'gate_pass') btns.push(<button key="g" className="btn btn-primary btn-sm" onClick={() => void issuePass(t)}>Issue gate pass</button>);
      else if (nx.step === 'out') btns.push(<button key="o" className="btn btn-primary btn-sm" onClick={() => setAsk({ path: `/vehicle-trips/${t.id}/out`, msg: 'Could not take the vehicle out.', title: 'Vehicle out', text: `Take ${t.vehicle_no} out of the plant? This closes the trip.`, label: 'Yes, vehicle out', danger: false })}>Vehicle out</button>);
      else btns.push(<button key="w" className="btn btn-primary btn-sm" onClick={() => setDialog({ kind: 'weight', trip: t })}>{(nx.step === 'first_weight' ? t.first_weight : t.first_weight === 'tare' ? 'gross' : 'tare') === 'tare' ? 'Tare weight' : 'Gross weight'}</button>);
    }
    if (view !== 'entry' && view !== 'weighment' && view !== 'out' && nx && nx.step === 'production' && canGateSteps) btns.push(<button key="p" className="btn btn-primary btn-sm" onClick={() => setDialog({ kind: 'production', trip: t })}>{t.direction === 'dispatch' ? 'Load' : 'Receive'}</button>);
    if ((t.stage === 'at_gate' || t.stage === 'first_weighed') && canGateSteps && (view === 'records' || view === 'entry')) btns.push(<button key="c" className="btn btn-secondary btn-sm" onClick={() => setAsk({ path: `/vehicle-trips/${t.id}/cancel`, msg: 'Could not cancel.', title: 'Cancel trip', text: `Cancel the trip of ${t.vehicle_no}?`, label: 'Yes, cancel trip', danger: true })}>Cancel</button>);
    if (view === 'records' || view === 'entry') {
      if (t.stage !== 'cancelled' && canGateSteps) btns.push(<button key="e" className="btn btn-secondary btn-sm" onClick={() => setEdit(t)}>Edit</button>);
      btns.push(<button key="h" className="btn btn-secondary btn-sm" onClick={() => setHistory(t)}>History</button>);
    }
    return <div style={{ display: 'flex', gap: 6 }}>{btns}<WeighmentSlipButton kind="vehicle" id={t.id} slipNo={t.weighment_slip_no} /></div>;
  };

  const listed = v.stages ? rows.filter((r) => v.stages!.includes(r.stage)) : view === 'records' && (status === 'out' || status === 'cancelled') ? rows.filter((r) => r.stage === status) : view === 'records' && status === 'crates' ? rows.filter((r) => (r.crate_account?.crates_missing ?? 0) > 0) : rows;
  const total = (pick: (a: NonNullable<Trip['crate_account']>) => number) => <strong>{n(listed.reduce((s, r) => s + (r.crate_account ? pick(r.crate_account) : 0), 0))}</strong>;
  const crateReturn = (r: Trip) => {
    const a = r.crate_account;
    if (!a) return '-';
    return (
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        {r.crates_returned == null ? <StatusBadge tone="amber">Not returned</StatusBadge>
          : a.crates_missing === 0 ? <StatusBadge tone="green">Returned</StatusBadge>
            : <StatusBadge tone="red">{`${n(r.crates_returned)} returned, ${n(a.crates_missing)} short`}</StatusBadge>}
        {canGateSteps && <button className="btn btn-secondary btn-sm" onClick={() => setDialog({ kind: 'crates', trip: r })}>{r.crates_returned == null ? 'Return' : 'Edit'}</button>}
      </div>
    );
  };

  const columns: DataColumn<Trip>[] = [
    { key: 'trip', header: 'Trip', render: (r) => r.trip_no, sortValue: (r) => r.id, searchValue: (r) => `${r.trip_no} ${r.vehicle_no} ${r.driver ?? ''} ${r.party ?? ''}` },
    { key: 'date', header: 'Date', render: (r) => formatDateDDMMYYYY(r.entry_date), sortValue: (r) => r.entry_date },
    { key: 'vehicle', header: 'Vehicle', render: (r) => r.vehicle_no, sortValue: (r) => r.vehicle_no },
    { key: 'driver', header: 'Driver', render: (r) => [r.driver, r.driver_phone].filter(Boolean).join(' · ') || '-' },
    { key: 'type', header: 'Type', render: (r) => (r.direction === 'dispatch' ? 'Dispatch (out)' : 'Purchase (in)') },
    { key: 'party', header: 'Party', render: (r) => r.party ?? '-' },
    { key: 'items', header: 'Products', render: (r) => (r.items.length ? r.items.map((i) => `${i.product} ${n(i.qty, i.uom === 'nos' ? 0 : 1)} ${i.uom === 'nos' ? 'Nos' : 'KG'}`).join(', ') : '-') },
    { key: 'crates', header: 'Crates', align: 'right', render: (r) => ((r.crates || r.trays_total) ? n(r.crates || r.trays_total) : '-'), footerCell: view === 'records' ? total((a) => a.crates_sent) : undefined },
    ...(view === 'records' ? [
      { key: 'returned', header: 'Crates return', render: crateReturn },
      { key: 'penalty', header: 'Penalty Rs', align: 'right' as const, render: (r: Trip) => (r.crate_account ? n(r.crate_account.crate_penalty) : '-'), sortValue: (r: Trip) => r.crate_account?.crate_penalty ?? 0, footerCell: total((a) => a.crate_penalty) },
    ] : []),
    { key: 'gp', header: 'Gate pass', render: (r) => r.gate_pass_no ?? '-' },
    { key: 'tare', header: 'Tare KG', render: (r) => (r.tare_kg == null ? '-' : n(r.tare_kg, 1)), align: 'right' },
    { key: 'gross', header: 'Gross KG', render: (r) => (r.gross_kg == null ? '-' : n(r.gross_kg, 1)), align: 'right' },
    { key: 'net', header: 'Net KG', render: (r) => (r.net_kg == null ? '-' : n(r.net_kg, 1)), align: 'right' },
    { key: 'stage', header: 'Status', render: (r) => <StatusBadge tone={STAGE[r.stage].tone}>{STAGE[r.stage].label}</StatusBadge>, sortValue: (r) => r.stage },
    ...(view === 'records' || view === 'entry' ? [{ key: 'modified', header: 'Modified', render: (r: Trip) => (r.edited_at ? `${formatDateTimeDDMMYYYY(r.edited_at)} · ${r.edited_by ?? ''}` : '-'), sortValue: (r: Trip) => r.edited_at ?? '' }] : []),
    { key: 'action', header: '', render: action },
  ];

  return (
    <Page>
      <PageHeader title={v.title} subtitle={v.subtitle}>
        {(view === 'entry' || view === 'records') && canGateSteps && <button className="btn btn-primary" onClick={() => setDialog({ kind: 'entry' })}>+ Marketing vehicle entry</button>}
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <DataTable
        filters={view === 'records' ? [
          { key: 'from', label: 'From', type: 'date', value: from, onChange: setFrom },
          { key: 'to', label: 'To', type: 'date', value: to, onChange: setTo },
          { key: 'status', label: 'Show', type: 'select', value: status, onChange: setStatus, options: [{ value: 'all', label: 'All trips' }, { value: 'inside', label: 'Vehicles inside' }, { value: 'out', label: 'Gone out' }, { value: 'crates', label: 'Crates not returned' }, { value: 'cancelled', label: 'Cancelled' }] },
        ] : undefined}
        onClearFilters={view === 'records' ? () => { setFrom(''); setTo(''); setStatus('all'); } : undefined}
        filtersActive={view === 'records' && (from !== '' || to !== '' || status !== 'all')}
        showTotalsRow={view === 'records'} loading={loading} rows={listed} columns={columns} getRowKey={(r) => String(r.id)} searchPlaceholder="Search vehicle, driver or party" emptyMessage={view === 'records' ? 'No vehicles.' : 'No vehicle is waiting here.'} />
      <ConfirmDialog open={ask != null} title={ask?.title ?? ''} message={ask?.text ?? ''} confirmLabel={ask?.label} danger={ask?.danger} onConfirm={() => void run()} onCancel={() => setAsk(null)} />
      {edit && <VehicleEditDialog trip={edit} canEditWeights={role === 'production'} onClose={() => setEdit(null)} onDone={() => void load()} onEditLoading={() => { setDialog({ kind: 'production', trip: edit, edit: true }); setEdit(null); }} />}
      {history && <VehicleHistoryDialog trip={history} onClose={() => setHistory(null)} />}
      {dialog && <VehicleStepDialog mode={dialog} onClose={() => setDialog(null)} onDone={() => void load()} />}
    </Page>
  );
}
