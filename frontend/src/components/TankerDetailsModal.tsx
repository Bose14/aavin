import { WeighmentSlipButton } from './WeighmentSlipButton';
import TripDestination from './TripDestination';
import { cellName } from '../lib/tankerCells';
import { useEffect, useMemo, useState } from 'react';
import SearchSelect from './SearchSelect';
import { toOptions } from '../lib/searchOptions';
import api from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDateDDMMYYYY, formatDateTimeDDMMYYYY } from '../lib/format';
import { ErrorBanner } from './UiPrimitives';

const NUMERIC_STAGE_FIELDS = new Set([
  'gross_weight_kg',
  'tare_weight_kg',
  'received_fat_pct',
  'received_snf_pct',
  'temperature',
  'unloaded_litres',
  'dipstick_start_cm',
  'dipstick_end_cm',
  'flowmeter_reading',
  'wash_temperature',
  'number_of_cells',
  'dispatch_quantity',
]);

const READONLY_STAGE_FIELDS = new Set([
  'tanker_number',
  'net_weight_kg',
]);

const DEFAULT_EDITABLE_FIELDS: Record<string, string[]> = {
  vehicle_entered: ['dc_number', 'driver_name', 'driver_phone', 'seal_number', 'entry_date', 'entry_time', 'dispatch_date', 'dispatch_time', 'time_difference', 'receiving_dairy', 'remarks'],
  gross_weight: ['gross_weight_kg', 'weighbridge_slip_no', 'gross_date', 'entry_time', 'dc_number', 'operator_name', 'remarks'],
  qc_completed: ['received_fat_pct', 'received_snf_pct', 'temperature', 'qc_date', 'qc_time', 'rejection_reason', 'remarks'],
  unloaded: ['silo_or_bay', 'unloaded_litres', 'unloading_date', 'unloading_time', 'unload_operator_name', 'line_number', 'seal_number', 'dipstick_start_cm', 'dipstick_end_cm', 'flowmeter_reading', 'remarks'],
  tare_weight: ['tare_weight_kg', 'tare_slip_no', 'tare_date', 'tare_time', 'operator_name', 'remarks'],
  cip_completed: ['qc_inspection', 'chemical_used', 'wash_temperature', 'wash_bay_number', 'operator_name', 'cip_date', 'cip_time', 'remarks'],
  vehicle_exit: ['gate_pass_no', 'security_guard', 'exit_date', 'exit_time', 'remarks'],
};

const STAGE_FIELD_LABELS: Record<string, string> = {
  tanker_number: 'Tanker Number',
  dc_number: 'DC No.',
  dc_no: 'DC No.',
  driver_name: 'Driver Name',
  driver_phone: 'Driver Phone',
  seal_number: 'Seal No.',
  entry_date: 'Entry Date',
  entry_time: 'Entry Time',
  entry_time_12h: 'Entry Time',
  dispatch_date: 'Dispatch Date',
  dispatch_time: 'Dispatch Time',
  time_difference: 'Time Difference',
  receiving_dairy: 'Receiving Dairy',
  received_from: 'Received From (BMC)',
  gross_weight_kg: 'Gross Weight (kg)',
  tare_weight_kg: 'Tare Weight (kg)',
  net_weight_kg: 'Net Weight (kg)',
  weighbridge_slip_no: 'Weighbridge Slip No.',
  tare_slip_no: 'Tare Slip No.',
  gross_date: 'Gross Weight Date',
  tare_date: 'Tare Weight Date',
  tare_time: 'Tare Time',
  number_of_cells: 'Number of Cells',
  dispatch_quantity: 'Dispatch Quantity (L)',
  qc_status: 'QC Status',
  received_fat_pct: 'Received Fat %',
  received_snf_pct: 'Received SNF %',
  temperature: 'Temperature (°C)',
  qc_date: 'QC Date',
  qc_time: 'QC Time',
  rejection_reason: 'Rejection Reason',
  silo_or_bay: 'Receiving Silo / Bay',
  unloaded_to_silo: 'Unloaded Silo',
  unloaded_litres: 'Unloaded Litres (L)',
  unloading_date: 'Unloading Date',
  unloading_time: 'Unloading Time',
  unload_operator_name: 'Unloading Operator',
  line_number: 'Line Number',
  dipstick_start_cm: 'Dipstick Start (cm)',
  dipstick_end_cm: 'Dipstick End (cm)',
  flowmeter_reading: 'Flowmeter Reading',
  qc_inspection: 'CIP Inspection',
  cip_status: 'CIP Status',
  chemical_used: 'Chemical Used',
  wash_temperature: 'Wash Temperature (°C)',
  wash_bay_number: 'Wash Bay',
  cip_date: 'CIP Date',
  cip_time: 'CIP Time',
  gate_pass_no: 'Gate Pass No.',
  security_guard: 'Security Guard',
  exit_date: 'Exit Date',
  exit_time: 'Exit Time',
  operator_name: 'Operator Name',
  remarks: 'Remarks',
};

const SKIP_STAGE_KEYS = new Set([
  'received_quality',
  'dispatch_quality',
  'unloading_cells',
  'dc_details',
  'test_types',
  'test_categories',
  'tests_completed',
  'analyzer_readings',
  'corrected_at',
  'corrected_by',
  'corrected_by_name',
  'correction_reason',
  'entry_ampm',
  'dispatch_ampm',
]);

function formatStageFieldLabel(key: string): string {
  if (STAGE_FIELD_LABELS[key]) return STAGE_FIELD_LABELS[key];
  return key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

interface Figures { litres: number; fat_pct: number; snf_pct: number; sp_gr: number; kg: number; fat_kg: number; snf_kg: number }
interface Diff { litres: number; fat_pct: number; snf_pct: number; kg: number; fat_kg: number; snf_kg: number }
interface Row {
  bmc_id: string; bmc_name: string; bmc_code: string | null; dc_number: string; advice_no?: string; cells: string[]; milk_type: string | null; mbrt: string | null;
  dispatched: Figures; acknowledged: Figures | null; difference: Diff | null;
}
interface DispatchAck { gross_weight_kg: number | null; tare_weight_kg: number | null; net_weight_kg: number | null; silo: string | null; route_name: string | null; driver_name: string | null; acknowledged: boolean; rows: Row[] }

const MILK_NAME: Record<string, string> = { RCM: 'Raw Chilled Milk', SSM: 'Separated Skimmed Milk' };
const MILK_CODE: Record<string, string> = { 'Raw Chilled Milk': 'RCM', 'Separated Skimmed Milk': 'SSM' };
const card: React.CSSProperties = { background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '14px 12px', marginBottom: 12 };
const num = (v: number, d = 2) => v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const signed = (v: number, d = 2) => (v > 0 ? '+' : '') + num(v, d);
const diffColour = (v: number) => (v < 0 ? '#b91c1c' : v > 0 ? '#15803d' : '#475569');

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 12, color: '#64748b' }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 600, color: '#0f172a', marginTop: 2, overflowWrap: 'anywhere' }}>{value || '—'}</div>
    </div>
  );
}

function Comparison({ row }: { row: Row }) {
  const a = row.acknowledged;
  const d = row.difference;
  const lines: { label: string; sent: number; got?: number; diff?: number; dp: number }[] = [
    { label: 'Quantity (L)', sent: row.dispatched.litres, got: a?.litres, diff: d?.litres, dp: 0 },
    { label: 'Fat %', sent: row.dispatched.fat_pct, got: a?.fat_pct, diff: d?.fat_pct, dp: 2 },
    { label: 'SNF %', sent: row.dispatched.snf_pct, got: a?.snf_pct, diff: d?.snf_pct, dp: 2 },
    { label: 'Quantity (kg)', sent: row.dispatched.kg, got: a?.kg, diff: d?.kg, dp: 1 },
    { label: 'Fat (kg)', sent: row.dispatched.fat_kg, got: a?.fat_kg, diff: d?.fat_kg, dp: 2 },
    { label: 'SNF (kg)', sent: row.dispatched.snf_kg, got: a?.snf_kg, diff: d?.snf_kg, dp: 2 },
  ];
  const th: React.CSSProperties = { textAlign: 'right', padding: '8px 6px', fontSize: 12, color: '#64748b', fontWeight: 600, borderBottom: '1px solid #e2e8f0' };
  const td: React.CSSProperties = { textAlign: 'right', padding: '8px 6px', fontSize: 13, borderBottom: '1px solid #f1f5f9' };
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 300 }}>
        <thead>
          <tr><th style={{ ...th, textAlign: 'left' }}></th><th style={th}>Sent</th><th style={th}>Ack.</th><th style={th}>Diff.</th></tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.label}>
              <td style={{ ...td, textAlign: 'left', color: '#334155' }}>{l.label}</td>
              <td style={td}>{num(l.sent, l.dp)}</td>
              <td style={td}>{l.got != null ? num(l.got, l.dp) : <span style={{ color: '#94a3b8' }}>Awaiting</span>}</td>
              <td style={{ ...td, color: l.diff != null ? diffColour(l.diff) : '#94a3b8', fontWeight: 600 }}>{l.diff != null ? signed(l.diff, l.dp) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function TankerDetailsModal({ tripId, onClose }: { tripId: string | null; onClose: () => void }) {
  const id = tripId;
  const { profile } = useAuth();
  const role = (profile?.role || '').toLowerCase();
  const isAdmin = role === 'admin';
  const isGate = role === 'gate';

  const [trip, setTrip] = useState<any | null>(null);
  const [detail, setDetail] = useState<DispatchAck | null>(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [viewingStage, setViewingStage] = useState<any | null>(null);
  const [modifyingStage, setModifyingStage] = useState<any | null>(null);
  const [modifyValues, setModifyValues] = useState<Record<string, string>>({});
  const [modifyReason, setModifyReason] = useState('');
  const [modifyError, setModifyError] = useState('');
  const [savingModify, setSavingModify] = useState(false);
  const [destinations, setDestinations] = useState<{ id: string; code: string; name: string }[]>([]);
  const [modifyDestination, setModifyDestination] = useState('');

  const openModifyStage = (stage: any) => {
    if (!trip) return;
    const raw: Record<string, any> = {
      ...((trip.stage_data && typeof trip.stage_data === 'object' ? trip.stage_data[stage.key] : null) || {}),
      ...(stage.data || {}),
    };
    const keys = new Set<string>(DEFAULT_EDITABLE_FIELDS[stage.key] || []);
    for (const [k, v] of Object.entries(raw)) {
      if (SKIP_STAGE_KEYS.has(k) || READONLY_STAGE_FIELDS.has(k)) continue;
      if (v === null || v === undefined || typeof v === 'object') continue;
      keys.add(k);
    }
    if (stage.key === 'qc_completed') {
      if (stage.status === 'rejected') {
        keys.delete('received_fat_pct');
        keys.delete('received_snf_pct');
      } else {
        keys.delete('rejection_reason');
      }
    }
    const initial: Record<string, string> = {};
    for (const k of keys) {
      initial[k] = raw[k] !== null && raw[k] !== undefined ? String(raw[k]) : '';
    }
    setViewingStage(null);
    setModifyValues(initial);
    setModifyDestination(trip.destination_id ? String(trip.destination_id) : '');
    if (stage.key === 'vehicle_entered') {
      api.get<{ id: string; code: string; name: string }[]>('/tanker/destinations').then((r) => setDestinations(r.data || [])).catch(() => setDestinations([]));
    }
    setModifyReason('');
    setModifyError('');
    setModifyingStage(stage);
  };

  const handleSaveModify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trip || !modifyingStage) return;
    if (!modifyReason.trim()) {
      setModifyError('Modification reason is required.');
      return;
    }
    const changes: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(modifyValues)) {
      const trimmed = val.trim();
      if (trimmed === '') continue;
      if (NUMERIC_STAGE_FIELDS.has(k)) {
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed)) {
          setModifyError(`Enter a valid number for ${formatStageFieldLabel(k)}.`);
          return;
        }
        changes[k] = parsed;
      } else {
        changes[k] = trimmed;
      }
    }
    setSavingModify(true);
    setModifyError('');
    try {
      await api.post(`/tanker/${trip.id}/correct`, {
        stage_name: modifyingStage.key,
        changes,
        reason: modifyReason.trim(),
        ...(modifyingStage.key === 'vehicle_entered' && modifyDestination && modifyDestination !== String(trip.destination_id ?? '')
          ? { destination_id: modifyDestination }
          : {}),
      });
      const stageTitle = modifyingStage.title;
      setModifyingStage(null);
      setSuccessMsg(`${stageTitle} updated successfully.`);
      await load();
    } catch (err: any) {
      setModifyError(err?.response?.data?.error || (err as Error)?.message || 'Failed to update stage.');
    } finally {
      setSavingModify(false);
    }
  };

  const load = async () => {
    if (!id) return;
    try {
      setError('');
      const [t, d] = await Promise.all([api.get(`/tanker/${id}`), api.get<DispatchAck>(`/tanker/${id}/dispatch-ack`)]);
      setTrip(t.data);
      setDetail(d.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || 'Could not load this tanker. Try again.');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (!id) return;
    setLoading(true);
    setSuccessMsg('');
    setViewingStage(null);
    setModifyingStage(null);
    setTrip(null);
    setDetail(null);
    void load();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!id) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (modifyingStage) setModifyingStage(null);
        else if (viewingStage) setViewingStage(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [id, onClose, viewingStage, modifyingStage]);

  const steps: any[] = useMemo(() => trip?.journey?.timelineSteps ?? [], [trip]);
  const rows = detail?.rows ?? [];
  const milkCode = rows[0]?.milk_type ? MILK_CODE[rows[0].milk_type] ?? rows[0].milk_type : 'RCM';
  const totals = useMemo(() => {
    const sum = (f: (r: Row) => number | undefined) => rows.reduce((s, r) => s + (f(r) ?? 0), 0);
    return { sent: sum((r) => r.dispatched.litres), got: sum((r) => r.acknowledged?.litres) };
  }, [rows]);

  // Header fat/SNF as on the old dashboard: plain average across the BMC rows (received once acknowledged, else dispatched)
  const avgOf = (pick: (r: Row) => number) => (rows.length ? rows.reduce((s, r) => s + pick(r), 0) / rows.length : null);
  const avgFat = avgOf((r) => (r.acknowledged ?? r.dispatched).fat_pct);
  const avgSnf = avgOf((r) => (r.acknowledged ?? r.dispatched).snf_pct);

  const badge = detail?.acknowledged
    ? { text: 'Acknowledged', bg: '#dcfce7', fg: '#166534' }
    : trip?.journey?.tripStatusLabel
      ? { text: trip.journey.tripStatusLabel as string, bg: '#fef3c7', fg: '#92400e' }
      : { text: 'On the way', bg: '#fef3c7', fg: '#92400e' };

  if (!id) return null;

  return (
    <>
      <div
        className="motion-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label="Tanker details"
        onClick={onClose}
        style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 900, padding: '1rem', overflowY: 'auto' }}
      >
        <div className="motion-modal-panel" onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: 1100, margin: 'auto', backgroundColor: '#f8fafc', borderRadius: 8, overflow: 'hidden', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)' }}>
          <div style={{ backgroundColor: '#52525b', color: '#ffffff', padding: '0.5rem 1rem', fontSize: '0.88rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Tanker details{trip ? ` · ${trip.tanker_number}` : ''}</span>
            <button type="button" aria-label="Close" onClick={onClose} style={{ background: 'none', border: 'none', color: '#ffffff', fontSize: '1.1rem', cursor: 'pointer' }}>✕</button>
          </div>
          <div style={{ padding: "0.6rem" }}>
            {loading && <div style={{ padding: 16 }}>Loading tanker…</div>}
            {successMsg && (
              <div className="success-banner" style={{ marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{successMsg}</span>
                <button type="button" onClick={() => setSuccessMsg('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#166534', fontWeight: 700 }}>✕</button>
              </div>
            )}
      {error && <ErrorBanner message={error} />}
      {trip && (
        <>
          <div style={card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 20 }}>Tanker {trip.tanker_number} <WeighmentSlipButton kind="tanker" id={trip.id} weighed={!!(trip.gross_weight_kg || trip.tare_weight_kg)} slipNo={trip.weighment_slip_no} /></h2>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 700, padding: '4px 12px', borderRadius: 999, background: badge.bg, color: badge.fg }}>{badge.text}</span>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 14, marginTop: 14, padding: 14, background: '#f8fafc', borderRadius: 8 }}>
              <Fact label="Product name" value={`${MILK_NAME[milkCode] ?? milkCode} [${milkCode}]`} />
              <Fact label="CC/BMC" value={rows.map((r) => `${r.bmc_name}${r.bmc_code ? ` [${r.bmc_code}]` : ''}`).join(', ')} />
              <Fact label="DC no." value={[...new Set(rows.map((r) => r.dc_number))].join(', ') || trip.dc_number} />
              <Fact label="Dispatch quantity (kg)" value={rows.length ? num(rows.reduce((s, r) => s + r.dispatched.kg, 0), 1) : null} />
              <Fact label="Gross quantity (kg)" value={detail?.gross_weight_kg != null ? num(Number(detail.gross_weight_kg), 0) : null} />
              <Fact label="Tare quantity (kg)" value={detail?.tare_weight_kg != null ? num(Number(detail.tare_weight_kg), 0) : null} />
              <Fact label="Net quantity (kg)" value={detail?.net_weight_kg != null ? num(Number(detail.net_weight_kg), 0) : null} />
              <Fact label="Silo" value={detail?.silo} />
              <Fact label="Fat %" value={avgFat != null ? num(avgFat, 2) : null} />
              <Fact label="SNF %" value={avgSnf != null ? num(avgSnf, 3) : null} />
              <Fact label="Route" value={detail?.route_name || trip.route_name} />
              <Fact label="Driver" value={trip.driver_name || detail?.driver_name} />
              <Fact label="Dispatched" value={`${formatDateDDMMYYYY(trip.date)}${trip.dispatch_time ? `, ${trip.dispatch_time}` : ''}`} />
              <Fact label="Union / destination" value={trip.destination} />
            </div>
          </div>

          <div style={card}>
            <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>Where it went</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px 4px' }}>
              {steps.map((s) => {
                const done = s.status === 'done';
                const current = s.status === 'current';
                const rejected = s.status === 'rejected';
                const canAct = (isAdmin || isGate) && (done || rejected);
                return (
                  <div key={s.key} style={{ flex: '1 0 92px', textAlign: 'center', minWidth: 92 }}>
                    <div style={{ width: 16, height: 16, borderRadius: '50%', margin: '0 auto', boxSizing: 'border-box', border: `2px solid ${rejected ? '#b91c1c' : done ? '#16a34a' : current ? '#d97706' : '#cbd5e1'}`, background: done ? '#dcfce7' : rejected ? '#fee2e2' : '#fff' }} />
                    <div style={{ fontSize: 11, marginTop: 6, color: '#0f172a', lineHeight: 1.3 }}>{s.title}</div>
                    <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                      {done && s.done_at ? formatDateTimeDDMMYYYY(s.done_at) : current ? 'In progress' : rejected ? 'Rejected' : 'Pending'}
                    </div>
                    {canAct && (
                      <div style={{ display: 'flex', justifyContent: 'center', gap: 4, marginTop: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => setViewingStage(s)}
                          style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            padding: '2px 7px',
                            borderRadius: 4,
                            border: '1px solid #cbd5e1',
                            background: '#ffffff',
                            color: '#334155',
                            cursor: 'pointer',
                          }}
                        >
                          View
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => openModifyStage(s)}
                            style={{
                              fontSize: '10px',
                              fontWeight: 700,
                              padding: '2px 7px',
                              borderRadius: 4,
                              border: '1px solid var(--primary)',
                              background: 'var(--primary-light)',
                              color: 'var(--primary-dark)',
                              cursor: 'pointer',
                            }}
                          >
                            Modify
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {steps.find((s) => s.status === 'rejected')?.rejectionReason && (
              <div style={{ marginTop: 10, fontSize: 13, color: '#b91c1c' }}>Reason: {steps.find((s) => s.status === 'rejected').rejectionReason}</div>
            )}
          </div>

          <div style={card}>
            <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>Send and received, by BMC</h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 900, fontSize: 12 }}>
                <thead>
                  <tr style={{ background: '#f1f5f9', color: '#475569' }}>
                    {['Union name', 'CC-name', 'Cell', 'Send fat', 'Send SNF', 'Send qty (kg)', 'Send qty (L)', 'Recd fat', 'Recd SNF', 'Recd qty (kg)', 'Recd qty (L)', 'Recd MBRT', 'Recd Sp.Gr.'].map((h, i) => (
                      <th key={h} style={{ padding: '8px 8px', textAlign: i < 3 ? 'left' : 'right', fontWeight: 600, borderBottom: '1px solid #e2e8f0', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const a = r.acknowledged;
                    const cellStyle: React.CSSProperties = { padding: '8px 8px', textAlign: 'right', borderBottom: '1px solid #f1f5f9', whiteSpace: 'nowrap' };
                    const left: React.CSSProperties = { ...cellStyle, textAlign: 'left', whiteSpace: 'normal' };
                    const dash = <span style={{ color: '#94a3b8' }}>—</span>;
                    return (
                      <tr key={`${r.bmc_id}|${r.dc_number}`}>
                        <td style={left}>{trip.destination || '—'}</td>
                        <td style={left}>{r.bmc_name}{r.bmc_code ? ` [${r.bmc_code}]` : ''}</td>
                        <td style={left}>{cellName(r.cells.join(', '))}</td>
                        <td style={cellStyle}>{num(r.dispatched.fat_pct, 2)}</td>
                        <td style={cellStyle}>{num(r.dispatched.snf_pct, 2)}</td>
                        <td style={cellStyle}>{num(r.dispatched.kg, 2)}</td>
                        <td style={cellStyle}>{num(r.dispatched.litres, 2)}</td>
                        <td style={cellStyle}>{a ? num(a.fat_pct, 2) : dash}</td>
                        <td style={cellStyle}>{a ? num(a.snf_pct, 2) : dash}</td>
                        <td style={cellStyle}>{a ? num(a.kg, 2) : dash}</td>
                        <td style={cellStyle}>{a ? num(a.litres, 2) : dash}</td>
                        <td style={cellStyle}>{r.mbrt || dash}</td>
                        <td style={cellStyle}>{a ? num(a.sp_gr, 4) : dash}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div style={card}>
            <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>{isAdmin ? 'Dispatched vs acknowledged, by BMC' : 'Your milk: dispatched vs acknowledged'}</h3>
            {rows.length === 0 && <div style={{ color: '#64748b', fontSize: 13 }}>No dispatch details found for this tanker.</div>}
            {rows.map((r) => (
              <div key={`${r.bmc_id}|${r.dc_number}`} style={{ marginBottom: rows.length > 1 ? 18 : 0 }}>
                {(isAdmin || rows.length > 1) && (
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'baseline', marginBottom: 6 }}>
                    <strong style={{ fontSize: 14 }}>{r.bmc_name}</strong>
                    {r.bmc_code && <span style={{ fontSize: 12, color: '#64748b' }}>{r.bmc_code}</span>}
                    <span style={{ fontSize: 12, color: '#64748b' }}>{r.advice_no ? `Advice ${r.advice_no} · ` : ''}DC {r.dc_number} · cell {cellName(r.cells.join(', '))}</span>
                  </div>
                )}
                <Comparison row={r} />
              </div>
            ))}
            {isAdmin && rows.length > 1 && (
              <div style={{ marginTop: 6, fontSize: 13, color: '#334155' }}>
                Tanker total: dispatched <strong>{num(totals.sent, 0)} L</strong>
                {detail?.acknowledged && <> · acknowledged <strong>{num(totals.got, 0)} L</strong> · difference <strong style={{ color: diffColour(totals.got - totals.sent) }}>{signed(totals.got - totals.sent, 0)} L</strong></>}
              </div>
            )}
            {!detail?.acknowledged && rows.length > 0 && (
              <div style={{ marginTop: 10, fontSize: 12, color: '#64748b' }}>Acknowledged figures appear once the dairy has completed QC and weighed the tanker.</div>
            )}
          </div>
        </>
      )}
          </div>
        </div>
      </div>

      {viewingStage && trip && (() => {
        const rawStageData: Record<string, any> = {
          ...((trip.stage_data && typeof trip.stage_data === 'object' ? trip.stage_data[viewingStage.key] : null) || {}),
          ...(viewingStage.data || {}),
        };
        const scalarEntries = Object.entries(rawStageData).filter(([k, v]) => {
          if (SKIP_STAGE_KEYS.has(k)) return false;
          if (v === null || v === undefined || v === '') return false;
          if (typeof v === 'object') return false;
          return true;
        });
        const qualityRows: any[] = Array.isArray(rawStageData.received_quality) ? rawStageData.received_quality : [];
        const unloadingCells: any[] = Array.isArray(rawStageData.unloading_cells) ? rawStageData.unloading_cells : [];
        const isRejected = viewingStage.status === 'rejected';

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${viewingStage.title} details`}
            onClick={() => setViewingStage(null)}
            style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 960, padding: '1rem' }}
          >
            <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: 680, maxHeight: '88vh', overflowY: 'auto', backgroundColor: '#ffffff', borderRadius: 10, boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)', border: '1px solid #e2e8f0' }}>
              <div style={{ backgroundColor: 'var(--primary)', color: '#ffffff', padding: '0.75rem 1.1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontWeight: 700, fontSize: '0.95rem', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    {viewingStage.title} · {trip.tanker_number}
                  </span>
                  <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, backgroundColor: isRejected ? '#fee2e2' : '#dcfce7', color: isRejected ? '#991b1b' : '#166534' }}>
                    {isRejected ? 'Rejected' : 'Completed'}
                  </span>
                </div>
                <button type="button" aria-label="Close stage view" onClick={() => setViewingStage(null)} style={{ background: 'none', border: 'none', color: '#ffffff', fontSize: '1.15rem', cursor: 'pointer' }}>✕</button>
              </div>

              <div style={{ padding: '1.1rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, padding: 12, background: '#f8fafc', borderRadius: 8, marginBottom: 14 }}>
                  <Fact label="Route" value={detail?.route_name || trip.route_name} />
                  <Fact label="Destination" value={trip.destination} />
                  <Fact label="Recorded At" value={viewingStage.done_at ? formatDateTimeDDMMYYYY(viewingStage.done_at) : '—'} />
                  <Fact label="Recorded By" value={viewingStage.done_by_name || rawStageData.operator_name || rawStageData.unload_operator_name || rawStageData.security_guard || '—'} />
                  {scalarEntries.map(([k, v]) => (
                    <Fact key={k} label={formatStageFieldLabel(k)} value={String(v)} />
                  ))}
                </div>

                {qualityRows.length > 0 && (
                  <div style={{ marginBottom: 14 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', marginBottom: 6 }}>Compartment Quality Details</div>
                    <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 6 }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <thead>
                          <tr style={{ background: '#f1f5f9', color: '#475569', textAlign: 'left' }}>
                            <th style={{ padding: '6px 8px' }}>Cell</th>
                            <th style={{ padding: '6px 8px' }}>Fat %</th>
                            <th style={{ padding: '6px 8px' }}>SNF %</th>
                            <th style={{ padding: '6px 8px' }}>Temp (°C)</th>
                            <th style={{ padding: '6px 8px' }}>MBRT</th>
                            <th style={{ padding: '6px 8px' }}>Acidity</th>
                          </tr>
                        </thead>
                        <tbody>
                          {qualityRows.map((qr, idx) => (
                            <tr key={idx} style={{ borderTop: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '6px 8px', fontWeight: 600 }}>{cellName(qr.cell || qr.cell_key) || `Cell ${idx + 1}`}</td>
                              <td style={{ padding: '6px 8px' }}>{qr.fat ?? '—'}</td>
                              <td style={{ padding: '6px 8px' }}>{qr.snf ?? '—'}</td>
                              <td style={{ padding: '6px 8px' }}>{qr.temperature ?? qr.temp ?? '—'}</td>
                              <td style={{ padding: '6px 8px' }}>{qr.mbrt ?? '—'}</td>
                              <td style={{ padding: '6px 8px' }}>{qr.acidity ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {unloadingCells.length > 0 && (
                  <div style={{ marginBottom: 14 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', marginBottom: 6 }}>Unloading Cells</div>
                    <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 6 }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <thead>
                          <tr style={{ background: '#f1f5f9', color: '#475569', textAlign: 'left' }}>
                            <th style={{ padding: '6px 8px' }}>Cell</th>
                            <th style={{ padding: '6px 8px' }}>Silo / Bay</th>
                            <th style={{ padding: '6px 8px' }}>Litres (L)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {unloadingCells.map((uc, idx) => (
                            <tr key={idx} style={{ borderTop: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '6px 8px', fontWeight: 600 }}>{cellName(uc.cell || uc.cell_key) || `Cell ${idx + 1}`}</td>
                              <td style={{ padding: '6px 8px' }}>{uc.silo || uc.silo_or_bay || '—'}</td>
                              <td style={{ padding: '6px 8px' }}>{uc.litres ?? uc.quantity_litres ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {rawStageData.corrected_at && (
                  <div style={{ padding: '8px 12px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, fontSize: 12, color: '#92400e', marginBottom: 14 }}>
                    <strong>Last Modified:</strong> {formatDateTimeDDMMYYYY(rawStageData.corrected_at)}
                    {rawStageData.corrected_by_name ? ` by ${rawStageData.corrected_by_name}` : ''}
                    {rawStageData.correction_reason ? ` — Reason: ${rawStageData.correction_reason}` : ''}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 10, borderTop: '1px solid #e2e8f0' }}>
                  {isAdmin && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => openModifyStage(viewingStage)}
                    >
                      Modify Stage
                    </button>
                  )}
                  <button type="button" className="btn-secondary btn-sm" onClick={() => setViewingStage(null)}>
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {modifyingStage && trip && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Modify ${modifyingStage.title}`}
          onClick={() => setModifyingStage(null)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 970, padding: '1rem' }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: 680, maxHeight: '88vh', overflowY: 'auto', backgroundColor: '#ffffff', borderRadius: 10, boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)', border: '1px solid #e2e8f0' }}>
            <div style={{ backgroundColor: 'var(--primary)', color: '#ffffff', padding: '0.75rem 1.1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontWeight: 700, fontSize: '0.95rem', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  Modify {modifyingStage.title} · {trip.tanker_number}
                </span>
                <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, backgroundColor: '#e0f2fe', color: '#0369a1' }}>
                  Admin Edit
                </span>
              </div>
              <button type="button" aria-label="Close stage modify" onClick={() => setModifyingStage(null)} style={{ background: 'none', border: 'none', color: '#ffffff', fontSize: '1.15rem', cursor: 'pointer' }}>✕</button>
            </div>

            <form onSubmit={handleSaveModify} style={{ padding: '1.1rem' }}>
              {modifyError && <div style={{ marginBottom: 12 }}><ErrorBanner message={modifyError} /></div>}
              <TripDestination trip={trip} />

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, padding: 12, background: '#f8fafc', borderRadius: 8, marginBottom: 14 }}>
                {modifyingStage.key === 'vehicle_entered' && destinations.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>Destination</label>
                    <SearchSelect
                      value={modifyDestination}
                      onChange={setModifyDestination}
                      placeholder="Select destination…"
                      options={toOptions(destinations, (d) => String(d.id), (d) => `${d.code} – ${d.name}`, 'Select destination…')}
                    />
                  </div>
                )}
                {Object.keys(modifyValues).map((k) => (
                  <div key={k} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>
                      {formatStageFieldLabel(k)}
                    </label>
                    {k === 'qc_inspection' ? (
                      <select
                        value={modifyValues[k]}
                        onChange={(e) => setModifyValues((prev) => ({ ...prev, [k]: e.target.value }))}
                        style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, backgroundColor: '#ffffff' }}
                      >
                        <option value="SATISFIED">SATISFIED</option>
                        <option value="UNSATISFIED">UNSATISFIED</option>
                      </select>
                    ) : (
                      <input
                        type={NUMERIC_STAGE_FIELDS.has(k) ? 'number' : 'text'}
                        step={NUMERIC_STAGE_FIELDS.has(k) ? 'any' : undefined}
                        value={modifyValues[k]}
                        onChange={(e) => setModifyValues((prev) => ({ ...prev, [k]: e.target.value }))}
                        style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, backgroundColor: '#ffffff' }}
                      />
                    )}
                  </div>
                ))}
              </div>

              <div style={{ marginBottom: 14 }}>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>
                  Modification Reason <span style={{ color: '#ef4444' }}>*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Enter reason for modifying this stage (required for audit log)"
                  value={modifyReason}
                  onChange={(e) => setModifyReason(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 10, borderTop: '1px solid #e2e8f0' }}>
                <button type="button" className="btn-secondary btn-sm" onClick={() => setModifyingStage(null)} disabled={savingModify}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={savingModify}>
                  {savingModify ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
