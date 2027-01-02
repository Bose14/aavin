import { useEffect, useMemo, useState } from 'react';
import { fitRowsToCells, tankerCellKeys } from '../lib/tankerCells';
import api, { getApiErrorMessage } from '../lib/api';
import { getLocalTodayIso, mobile10 } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import CcToCcForm, { type SavedDispatch } from './CcToCcForm';
import SearchSelect from './SearchSelect';
import InlineCreateTanker from './InlineCreateTanker';
import InlineAddDestination from './InlineAddDestination';
import { toOptions } from '../lib/searchOptions';
import { MILK_MODES } from '../lib/milkMode';

interface TankerOption {
  id: string;
  vehicle_number: string;
  driver_name: string | null;
  driver_phone: string | null;
  total_capacity: number;
  cells: Array<{ cell_key: string }>;
  is_at_plant?: boolean;
  has_active_trip?: boolean;
  active_dc_number?: string | null;
  destination_id?: string | null;
}
interface DestinationOption { id: string; code: string; name: string; is_default?: boolean }
interface BmcOption { id: string; name: string; bmc_code: string; is_active?: boolean }

interface CellForm { qty: string; fat: string; snf: string; temp: string; cob: '' | 'Negative' | 'Positive'; manhole: string; valve: string }
interface CellRow extends CellForm { cell: string }
interface LineForm { bmc_id: string; advice_no: string; dc_number?: string; rows: CellRow[] }

/** GET /tanker/:id/dispatch — the stored note of a trip, as the edit form shows it. */
interface StoredCell {
  cell_key: string; quantity_litres: number; fat_pct: number | string | null; snf_pct: number | string | null;
  temperature: number | string | null; cob: string | null; manhole_seal_no: string | null; valve_seal_no: string | null;
}
interface StoredNote {
  tanker_number: string; cells: Array<{ cell_key: string }>; capacity_litres: number; route_name: string;
  driver_name: string; driver_phone: string; dispatch_date: string; dispatch_time: string; has_arrival: boolean;
  entry_date: string; entry_time: string; outlet_seal_no: string; milk_type: string; vehicle_status: string;
  delay_reason: string; destination_id: string; milk_mode: string;
  lines: Array<{ bmc_id: string; dc_number: string; advice_no: string; cells: StoredCell[] }>;
}
const str = (v: unknown) => (v == null ? '' : String(v));

const CELL_LABEL: Record<string, string> = { FC: 'Front (FC)', MC: 'Middle (MC)', BC: 'Rear (RC)' };
const MILK_TYPES = ['Raw Chilled Milk', 'Separated Skimmed Milk'];
const blankCell = (): CellForm => ({ qty: '', fat: '', snf: '', temp: '', cob: 'Negative', manhole: '', valve: '' });
const blankRow = (cell: string): CellRow => ({ cell, ...blankCell() });
const blankLine = (): LineForm => ({ bmc_id: '', advice_no: '', rows: [blankRow('FC')] });

/** "14:05" -> "02:05 PM" */
function to12h(value: string): string {
  const [h, m] = value.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return '';
  const ap = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${String(hh).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ap}`;
}
/** "02:05 PM" or "14:05" -> "14:05" ('' when there is no time) */
function to24h(value: string): string {
  const m = value.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m) return '';
  const ap = (m[3] ?? '').toUpperCase();
  let h = Number(m[1]);
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}
const nowTime = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
function diffText(dDate: string, dTime: string, eDate: string, eTime: string): string {
  if (!dDate || !dTime || !eDate || !eTime) return '—';
  const a = new Date(`${dDate}T${dTime}:00`).getTime();
  const b = new Date(`${eDate}T${eTime}:00`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b) || b <= a) return '00.00';
  const mins = Math.floor((b - a) / 60000);
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}.${String(mins % 60).padStart(2, '0')}`;
}

const label: React.CSSProperties = { display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#1e293b', marginBottom: 3 };
const input: React.CSSProperties = { width: '100%', padding: '6px 8px', border: '1px solid #cbd5e1', borderRadius: 4, fontSize: '0.88rem' };
const section: React.CSSProperties = { fontSize: '0.8rem', fontWeight: 800, color: 'var(--primary-dark)', textTransform: 'uppercase', letterSpacing: '0.04em', margin: '1rem 0 0.5rem', borderBottom: '1px solid #e2e8f0', paddingBottom: 4 };

interface Props {
  onClose: () => void;
  onSuccess: (message: string) => void;
  /** 'bmc': a BMC types its own note (one line, its own BMC, no arrival); default is the gate/admin copying a paper note. */
  mode?: 'gate' | 'bmc' | 'cc' | 'direct';
  /** Admin correction of a recorded trip: the whole note is loaded, edited and written back. */
  editTripId?: string;
  /** A saved Dairy to Metro / Union dispatch to edit (with mode "cc"). */
  editTransfer?: SavedDispatch;
}

/** One form for a BMC despatch note: the gate (or admin) copies it from the paper note when the tanker arrives. */
export default function ReceiptEntryModal({ onClose, onSuccess, mode = 'gate', editTripId, editTransfer }: Props) {
  const { profile } = useAuth();
  const isBmc = mode === 'bmc';
  const isAdmin = !isBmc && (profile?.role || '').toLowerCase() === 'admin';
  const isCc = mode === 'cc' && isAdmin;
  // BMCs straight to another union: the tanker never comes to our dairy
  const isDirect = mode === 'direct' && isAdmin;
  const isEdit = !!editTripId;
  const [note, setNote] = useState<StoredNote | null>(null);
  const [reason, setReason] = useState('');
  const [tankers, setTankers] = useState<TankerOption[]>([]);
  const [bmcs, setBmcs] = useState<BmcOption[]>([]);
  const [destinations, setDestinations] = useState<DestinationOption[]>([]);
  const [destinationId, setDestinationId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [dcNumber, setDcNumber] = useState('');
  const [vehicle, setVehicle] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [dispatchDate, setDispatchDate] = useState(() => getLocalTodayIso());
  const [dispatchTime, setDispatchTime] = useState('');
  const [entryDate, setEntryDate] = useState(() => getLocalTodayIso());
  const [entryTime, setEntryTime] = useState(nowTime);
  const [outletSeal, setOutletSeal] = useState('');
  const [chosenRoute, setChosenRoute] = useState('');
  const [milkType, setMilkType] = useState(MILK_TYPES[0]);
  const [milkMode, setMilkMode] = useState('');
  const [vehicleStatus, setVehicleStatus] = useState('');
  const [delayReason, setDelayReason] = useState('');
  const [lines, setLines] = useState<LineForm[]>(() => [{ ...blankLine(), bmc_id: isBmc ? (profile?.bmc_id ?? '') : '' }]);

  // A BMC is warned, not stopped, when it enters more than the milk it should be holding.
  const [atBmc, setAtBmc] = useState<number | null>(null);
  useEffect(() => {
    if (!isBmc || !dispatchDate) return;
    let alive = true;
    api.get<{ available_stock_qty: number }>('/tanker/stock', { params: { date: dispatchDate } })
      .then((res) => { if (alive) setAtBmc(res.data.available_stock_qty); })
      .catch(() => { if (alive) setAtBmc(null); });
    return () => { alive = false; };
  }, [isBmc, dispatchDate]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [t, b, d, stored] = await Promise.all([
          api.get<TankerOption[]>('/tanker/registered'), api.get('/bmcs'),
          api.get<DestinationOption[]>('/tanker/destinations').catch(() => ({ data: [] as DestinationOption[] })),
          editTripId ? api.get<StoredNote>(isDirect ? `/transfers/bmc-direct/${editTripId}` : `/tanker/${editTripId}/dispatch`) : null,
        ]);
        if (!alive) return;
        const dests = (Array.isArray(d.data) ? d.data : []).filter((x) => !(isDirect && x.is_default));
        setDestinations(dests);
        setDestinationId((cur) => cur || (isDirect ? '' : (dests.find((x) => x.is_default) ?? dests[0])?.id || ''));
        setTankers(Array.isArray(t.data) ? t.data : []);
        const list = Array.isArray(b.data) ? b.data : (b.data?.bmcs ?? []);
        const used = new Set(stored?.data.lines.map((l) => l.bmc_id) ?? []);
        setBmcs((list as BmcOption[]).filter((x) => x.is_active !== false || used.has(String(x.id))));
        if (stored) fill(stored.data);
      } catch (err) {
        if (alive) setError(getApiErrorMessage(err, 'Could not load tankers and BMCs.'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [editTripId, isDirect]);

  /** Puts the stored note of a trip into the form. */
  function fill(n: StoredNote) {
    setNote(n);
    const dcs = [...new Set(n.lines.map((l) => l.dc_number))];
    setDcNumber(dcs.length === 1 ? dcs[0] : '');
    setVehicle(n.tanker_number);
    setDriverName(n.driver_name);
    setDriverPhone(mobile10(n.driver_phone));
    setDispatchDate(n.dispatch_date);
    setDispatchTime(to24h(n.dispatch_time));
    setEntryDate(n.entry_date);
    setEntryTime(n.entry_time);
    setOutletSeal(n.outlet_seal_no);
    setChosenRoute(n.route_name);
    setMilkType(n.milk_type);
    setMilkMode(n.milk_mode);
    setVehicleStatus(n.vehicle_status);
    setDelayReason(n.delay_reason);
    setDestinationId(n.destination_id);
    setLines(n.lines.map((l) => ({
      bmc_id: l.bmc_id,
      advice_no: l.advice_no,
      ...(dcs.length > 1 ? { dc_number: l.dc_number } : {}),
      rows: l.cells.map((c) => ({
        cell: c.cell_key, qty: str(c.quantity_litres), fat: str(c.fat_pct), snf: str(c.snf_pct), temp: str(c.temperature),
        cob: (c.cob ?? '') as CellForm['cob'], manhole: str(c.manhole_seal_no), valve: str(c.valve_seal_no),
      })),
    })));
  }

  // a tanker created from inside this form: refresh the list and pick it
  const addedTanker = async (vehicleNumber: string) => {
    try {
      const t = await api.get<TankerOption[]>('/tanker/registered');
      setTankers(Array.isArray(t.data) ? t.data : []);
    } catch { /* the new tanker is still selected below */ }
    setVehicle(vehicleNumber);
  };

  const tanker = useMemo(() => {
    const key = vehicle.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return key ? tankers.find((t) => t.vehicle_number.toUpperCase().replace(/[^A-Z0-9]/g, '') === key) ?? null : null;
  }, [vehicle, tankers]);

  // the cells offered are the ones this tanker was created with; a recorded trip keeps the cells it travelled with
  const onStoredTanker = !!note && vehicle === note.tanker_number;
  const cellKeys = useMemo(() => tankerCellKeys(onStoredTanker ? note : tanker), [tanker, note, onStoredTanker]);
  const capacity = (onStoredTanker ? note.capacity_litres : tanker?.total_capacity) ?? 0;
  // a trip whose BMCs sent their own notes has one DC number per BMC
  const perLineDc = lines.some((l) => l.dc_number !== undefined);
  useEffect(() => {
    setLines((ls) => ls.map((l) => (l.rows.every((r) => cellKeys.includes(r.cell)) ? l : { ...l, rows: fitRowsToCells(l.rows, cellKeys) })));
  }, [cellKeys]);

  // choosing a registered tanker fills the driver it last had
  const chooseVehicle = (value: string) => {
    setVehicle(value);
    const key = value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const t = key ? tankers.find((x) => x.vehicle_number.toUpperCase().replace(/[^A-Z0-9]/g, '') === key) : null;
    if (t && !isEdit) {
      if (t.destination_id && !isDirect) setDestinationId(t.destination_id); // the destination this tanker normally takes milk to
      setDriverName((v) => v || t.driver_name || '');
      setDriverPhone((v) => v || mobile10(t.driver_phone || ''));
    }
  };

  const setLine = (i: number, patch: Partial<LineForm>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const setRow = (i: number, r: number, patch: Partial<CellRow>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, rows: l.rows.map((x, k) => (k === r ? { ...x, ...patch } : x)) } : l)));
  const addRow = (i: number) =>
    setLines((ls) => ls.map((l, j) => {
      if (j !== i) return l;
      const next = cellKeys.find((c) => !l.rows.some((x) => x.cell === c));
      return next ? { ...l, rows: [...l.rows, blankRow(next)] } : l;
    }));
  const removeRow = (i: number, r: number) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, rows: l.rows.filter((_, k) => k !== r) } : l)));

  const totals = useMemo(() => {
    let litres = 0; let fat = 0; let snf = 0; let fb = 0; let sb = 0;
    for (const l of lines) {
      for (const c of l.rows) {
        const q = Number(c.qty);
        if (!Number.isFinite(q) || q <= 0) continue;
        litres += q;
        if (c.fat !== '') { fat += q * Number(c.fat); fb += q; }
        if (c.snf !== '') { snf += q * Number(c.snf); sb += q; }
      }
    }
    return { litres, fat: fb ? fat / fb : null, snf: sb ? snf / sb : null };
  }, [lines]);

  // routes are named after BMCs; until one is picked it is the first BMC on the note
  const routeName = chosenRoute || bmcs.find((b) => b.id === lines[0]?.bmc_id)?.name || '';

  // a BMC has already sent this tanker's note: the gate only confirms the arrival (Vehicle Entry), it does not type the note again
  const sentByBmc = !isEdit && !isBmc && !isDirect && !!tanker?.has_active_trip && !tanker.is_at_plant;
  const overCapacity = !!tanker && capacity > 0 && totals.litres > capacity;
  const showArrival = !isBmc && !isDirect && (!isEdit || !!note?.has_arrival);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!tanker) { setError('Choose a registered tanker.'); return; }
    if (!(isEdit && !driverPhone) && !/^\d{10}$/.test(driverPhone)) { setError('Enter the driver mobile number (10 digits).'); return; }
    if (isBmc && !lines[0]?.bmc_id) { setError('Your login is not linked to a BMC.'); return; }
    if ((isBmc || isDirect) && !dispatchTime) { setError('Enter the dispatch time.'); return; }
    if (destinations.length > 0 && !destinationId) { setError('Select the destination of this milk.'); return; }
    if (sentByBmc) { setError('The BMC has already sent the dispatch note for this tanker. Use Vehicle Entry to confirm its arrival.'); return; }
    if (overCapacity) { setError(`The note carries ${totals.litres.toLocaleString('en-IN')} L, more than the tanker capacity of ${capacity.toLocaleString('en-IN')} L.`); return; }
    const body = {
      dc_number: dcNumber,
      tanker_number: tanker.vehicle_number,
      driver_name: driverName,
      driver_phone: driverPhone,
      dispatch_date: dispatchDate,
      dispatch_time: to12h(dispatchTime),
      ...(isBmc || isDirect ? {} : { entry_date: entryDate, entry_time: to12h(entryTime) }),
      outlet_seal_no: outletSeal,
      milk_type: milkType,
      milk_mode: milkMode,
      destination_id: destinationId || null,
      vehicle_status: vehicleStatus,
      delay_reason: delayReason,
      advice_no: lines[0]?.advice_no ?? '',
      cells: lines[0]?.rows.filter((c) => Number(c.qty) > 0).map((c) => ({
        cell_key: c.cell, quantity_litres: c.qty, fat_pct: c.fat, snf_pct: c.snf, temperature: c.temp,
        cob: c.cob, manhole_seal_no: c.manhole, valve_seal_no: c.valve,
      })),
      route_name: routeName,
      client_request_id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      lines: lines.map((l) => ({
        bmc_id: l.bmc_id,
        ...(perLineDc ? { dc_number: l.dc_number || lines[0]?.dc_number } : {}),
        advice_no: l.advice_no,
        cells: l.rows
          .filter((c) => Number(c.qty) > 0)
          .map((c) => ({
            cell_key: c.cell, quantity_litres: c.qty, fat_pct: c.fat, snf_pct: c.snf, temperature: c.temp,
            cob: c.cob, manhole_seal_no: c.manhole, valve_seal_no: c.valve,
          })),
      })),
    };
    setSubmitting(true);
    try {
      if (isDirect) {
        if (editTripId) await api.put(`/transfers/bmc-direct/${editTripId}`, body); else await api.post('/transfers/bmc-direct', body);
        onSuccess(`✓ DC ${dcNumber.trim().toUpperCase()} saved: ${tanker.vehicle_number}, ${totals.litres.toLocaleString('en-IN')} L sent to the other union.`);
      } else if (isEdit && note) {
        // header values left as they were stay as each BMC recorded them
        const unchanged = [
          outletSeal === note.outlet_seal_no && 'outlet_seal_no',
          milkType === note.milk_type && 'milk_type',
          dispatchTime === to24h(note.dispatch_time) && 'dispatch_time',
        ].filter(Boolean);
        await api.put(`/tanker/${editTripId}/dispatch`, { ...body, reason, unchanged });
        onSuccess(`✓ Dispatch details of ${tanker.vehicle_number} updated.`);
      } else if (isBmc) {
        await api.post('/tanker/bmc-dispatch', body);
        onSuccess(`✓ DC ${dcNumber.trim().toUpperCase()} sent: ${tanker.vehicle_number}, ${totals.litres.toLocaleString('en-IN')} L. The gate will confirm it when the tanker arrives.`);
      } else {
        await api.post('/tanker/receipt', body);
        onSuccess(`✓ DC ${dcNumber.trim().toUpperCase()} received: ${tanker.vehicle_number}, ${totals.litres.toLocaleString('en-IN')} L from ${lines.length} BMC${lines.length > 1 ? 's' : ''}.`);
      }
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save the milk receipt.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', display: 'flex', zIndex: 9999, padding: '1rem', overflowY: 'auto' }}>
      <div style={{ width: '100%', maxWidth: 980, margin: 'auto', background: '#fff', borderRadius: 8, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)', overflow: 'hidden' }}>
        <div style={{ backgroundColor: '#52525b', color: '#fff', padding: '0.5rem 1rem', fontSize: '0.88rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span style={{ minWidth: 0 }}>{isDirect ? (isEdit ? 'Edit / Modify BMCs to Other Union Dispatch' : 'BMCs to Other Union Dispatch Form') : isEdit ? 'Edit / Modify Dispatch Details' : isCc ? (editTransfer ? 'Edit / Modify Dairy to Metro / Union Dispatch' : 'Dairy to Metro / Union Dispatch Form') : isBmc ? 'BMCs to Metro / Union Dispatch Form — from your BMC' : 'BMCs to Metro / Union Dispatch Form (Dispatch Note)'}</span>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', color: '#fff', fontSize: '1.1rem', cursor: 'pointer', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 4 }}>✕</button>
        </div>

        {isCc ? (
          <div style={{ padding: '1rem 1.5rem 1.25rem' }}><CcToCcForm edit={editTransfer} onClose={onClose} onSuccess={onSuccess} /></div>
        ) : (
        <form
          onSubmit={submit}
          style={{ padding: '1rem 1.5rem 1.25rem' }}
        >
          {error && <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', padding: '8px 12px', borderRadius: 4, marginBottom: '0.75rem', fontSize: '0.85rem' }}>{error}</div>}
          {loading ? <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>Loading…</div> : isEdit && !note ? null : (
            <>
              {isEdit && !isDirect && (
                <div><label style={label}>Reason for this change *</label><input style={input} value={reason} onChange={(e) => setReason(e.target.value)} required placeholder="e.g. Wrong litres typed for the front cell" /></div>
              )}
              <div style={section}>Dispatch note</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
                {!perLineDc && <div><label style={label}>DC No (serial no) *</label><input style={input} value={dcNumber} onChange={(e) => setDcNumber(e.target.value)} required placeholder="e.g. 008081" /></div>}
                <div><label style={label}>Dispatch date *</label><input style={input} type="date" value={dispatchDate} onChange={(e) => setDispatchDate(e.target.value)} required /></div>
                <div><label style={label}>Dispatch time{isBmc ? ' *' : ''}</label><input style={input} type="time" value={dispatchTime} onChange={(e) => setDispatchTime(e.target.value)} required={isBmc} /></div>
                <div>
                  <label style={label}>Tanker route</label>
                  <SearchSelect value={routeName} onChange={setChosenRoute} placeholder="Select route…"
                    options={toOptions(bmcs, (b) => b.name, (b) => `${b.name} (${b.bmc_code})`)} />
                </div>
                {(destinations.length > 0 || isAdmin) && (
                  <div>
                    <label style={label}>Destination {destinations.length > 0 && '*'} {isAdmin && <InlineAddDestination onCreated={(d) => { setDestinations((l) => [...l, d]); setDestinationId(d.id); }} />}</label>
                    <SearchSelect value={destinationId} onChange={setDestinationId} required={destinations.length > 0} placeholder="Select destination…"
                      options={toOptions(destinations, (d) => d.id, (d) => `${d.name} (${d.code})`)} />
                    {destinations.length === 0 && <div style={{ color: '#b91c1c', fontSize: '0.75rem', marginTop: 2 }}>No destinations yet. Add one.</div>}
                  </div>
                )}
                <div><label style={label}>Type of milk</label>
                  <select style={input} value={milkType} onChange={(e) => setMilkType(e.target.value)}>{[...new Set([...MILK_TYPES, milkType])].map((m) => <option key={m}>{m}</option>)}</select>
                </div>
                <div><label style={label}>Mode of milk{isEdit ? '' : ' *'}</label>
                  <select style={input} value={milkMode} onChange={(e) => setMilkMode(e.target.value)} required={!isEdit}>
                    <option value="">Select…</option>{MILK_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                  </select>
                </div>
              </div>

              <div style={section}>Tanker</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
                <div>
                  <label style={label}>Tanker number * <InlineCreateTanker onCreated={addedTanker} /></label>
                  <SearchSelect value={tanker?.vehicle_number ?? ''} onChange={chooseVehicle} required placeholder="Select a registered tanker"
                    options={toOptions(tankers, (t) => t.vehicle_number, (t) => `${t.vehicle_number}${t.is_at_plant ? ' (at plant)' : ''}`)} />
                  {tankers.length === 0 && <div style={{ color: '#b91c1c', fontSize: '0.75rem', marginTop: 2 }}>No registered tankers found. Register the tanker first.</div>}
                  {sentByBmc && <div style={{ color: '#92400e', background: '#fef3c7', border: '1px solid #fde68a', borderRadius: 4, padding: '4px 8px', fontSize: '0.78rem', marginTop: 4 }}>The BMC has already sent the dispatch note{tanker?.active_dc_number ? ` (DC ${tanker.active_dc_number})` : ''} for this tanker. No need to enter it again: confirm its arrival with Vehicle Entry.</div>}
                  {tanker && <div style={{ color: '#475569', fontSize: '0.75rem', marginTop: 2 }}>Capacity {capacity.toLocaleString('en-IN')}</div>}
                </div>
                <div><label style={label}>Driver name *</label><input style={input} value={driverName} onChange={(e) => setDriverName(e.target.value)} required /></div>
                <div><label style={label}>Driver mobile{isEdit ? '' : ' *'}</label><input style={input} value={driverPhone} onChange={(e) => setDriverPhone(mobile10(e.target.value))} inputMode="numeric" maxLength={10} pattern="[0-9]{10}" title="10-digit mobile number" required={!isEdit} /></div>
                <div><label style={label}>Outlet seal no *</label><input style={input} value={outletSeal} onChange={(e) => setOutletSeal(e.target.value)} required /></div>
                <div><label style={label}>Approved / Alternate vehicle</label>
                  <select style={input} value={vehicleStatus} onChange={(e) => setVehicleStatus(e.target.value)}><option value="">—</option><option>Approved</option><option>Alternate</option></select>
                </div>
              </div>

              <div style={section}>Milk dispatch details of BMCs</div>
              {lines.map((line, i) => (
                <div key={i} style={{ border: '1px solid #e2e8f0', borderRadius: 6, padding: '0.6rem 0.75rem', marginBottom: 10 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: perLineDc ? 'repeat(auto-fit, minmax(150px, 1fr))' : 'minmax(200px, 2fr) minmax(140px, 1fr) auto', gap: 12, alignItems: 'end' }}>
                    <div><label style={label}>{i + 1}. BMC *</label>
                      <SearchSelect value={line.bmc_id} onChange={(v) => setLine(i, { bmc_id: v })} required placeholder="Select BMC…" disabled={isBmc}
                        options={bmcs.map((b) => ({ value: b.id, label: `${b.name} (${b.bmc_code})`, disabled: lines.some((x, j) => j !== i && x.bmc_id === b.id && x.dc_number === line.dc_number) }))} />
                    </div>
                    <div><label style={label}>Advice no</label><input style={input} value={line.advice_no} onChange={(e) => setLine(i, { advice_no: e.target.value })} /></div>
                    {perLineDc && <div><label style={label}>DC No *</label><input style={input} value={line.dc_number ?? ''} onChange={(e) => setLine(i, { dc_number: e.target.value })} required /></div>}
                    {lines.length > 1 && <button type="button" className="btn-secondary btn-sm" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>Remove</button>}
                  </div>
                  <div style={{ overflowX: 'auto', marginTop: 8 }}>
                    <table className="data-grid data-grid--tight">
                      <thead><tr>
                        {['Cell', 'Milk (Litres)', 'Fat %', 'SNF %', 'Temp °C', 'COB', 'Manhole seal', 'Valve seal', ''].map((h) => <th key={h} className="l">{h}</th>)}
                      </tr></thead>
                      <tbody>
                        {line.rows.map((c, r) => (
                          <tr key={r}>
                            <td className="l">
                              <select style={{ ...input, minWidth: 120, fontWeight: 700 }} value={c.cell} onChange={(e) => setRow(i, r, { cell: e.target.value })}>
                                {cellKeys.map((k) => <option key={k} value={k} disabled={k !== c.cell && line.rows.some((x) => x.cell === k)}>{CELL_LABEL[k]}</option>)}
                              </select>
                            </td>
                            <td className="l"><input style={{ ...input, minWidth: 90 }} type="number" min="0" step="0.01" value={c.qty} onChange={(e) => setRow(i, r, { qty: e.target.value })} placeholder="—" /></td>
                            <td className="l"><input style={{ ...input, width: 70 }} type="number" min="0" max="15" step="0.01" value={c.fat} onChange={(e) => setRow(i, r, { fat: e.target.value })} /></td>
                            <td className="l"><input style={{ ...input, width: 70 }} type="number" min="0" max="15" step="0.01" value={c.snf} onChange={(e) => setRow(i, r, { snf: e.target.value })} /></td>
                            <td className="l"><input style={{ ...input, width: 70 }} type="number" min="0" max="100" step="0.1" value={c.temp} onChange={(e) => setRow(i, r, { temp: e.target.value })} /></td>
                            <td className="l"><select style={{ ...input, width: 100 }} value={c.cob} onChange={(e) => setRow(i, r, { cob: e.target.value as CellForm['cob'] })}><option value="">—</option><option>Negative</option><option>Positive</option></select></td>
                            <td className="l"><input style={{ ...input, minWidth: 90 }} value={c.manhole} onChange={(e) => setRow(i, r, { manhole: e.target.value })} /></td>
                            <td className="l"><input style={{ ...input, minWidth: 90 }} value={c.valve} onChange={(e) => setRow(i, r, { valve: e.target.value })} /></td>
                            <td className="l">{line.rows.length > 1 && <button type="button" className="btn-secondary btn-sm" onClick={() => removeRow(i, r)} aria-label="Remove cell">✕</button>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {line.rows.length < cellKeys.length && <button type="button" className="btn-secondary btn-sm" style={{ marginTop: 6 }} onClick={() => addRow(i)}>+ Add cell</button>}
                  </div>
                </div>
              ))}
              {!isBmc && lines.length < (isEdit ? 12 : 6) && <button type="button" className="btn-secondary btn-sm" onClick={() => setLines((ls) => [...ls, { ...blankLine(), rows: [blankRow(cellKeys[0] ?? 'FC')], ...(perLineDc ? { dc_number: '' } : {}) }])}>+ Add BMC</button>}

              {showArrival && (<>
              <div style={section}>Arrival at the dairy</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
                <div><label style={label}>Entry date *</label><input style={input} type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} required /></div>
                <div><label style={label}>Entry time *</label><input style={input} type="time" value={entryTime} onChange={(e) => setEntryTime(e.target.value)} required /></div>
                <div><label style={label}>Reason for delay (if any)</label><input style={input} value={delayReason} onChange={(e) => setDelayReason(e.target.value)} /></div>
                <div><label style={label}>Time between dispatch and entry (HH.MM)</label><input style={{ ...input, background: '#f1f5f9' }} readOnly value={diffText(dispatchDate, dispatchTime, entryDate, entryTime)} /></div>
              </div>
              </>)}

              <div style={{ marginTop: 14, padding: '8px 12px', background: overCapacity ? '#fee2e2' : '#f0fdf4', border: `1px solid ${overCapacity ? '#fecaca' : '#bbf7d0'}`, borderRadius: 6, fontSize: '0.88rem', display: 'flex', gap: 24, flexWrap: 'wrap' }}>
                <span><strong>Total:</strong> {totals.litres.toLocaleString('en-IN')} L{tanker ? ` of ${capacity.toLocaleString('en-IN')}` : ''}</span>
                <span><strong>Fat:</strong> {totals.fat != null ? totals.fat.toFixed(2) : '—'} %</span>
                <span><strong>SNF:</strong> {totals.snf != null ? totals.snf.toFixed(2) : '—'} %</span>
                {overCapacity && <span style={{ color: '#991b1b', fontWeight: 700 }}>More than the tanker can carry</span>}
                {isBmc && atBmc != null && totals.litres > atBmc && (
                  <span role="status" style={{ color: '#92400e', fontWeight: 700 }}>More than the milk recorded at your BMC ({atBmc.toLocaleString('en-IN')} L). Check the quantity; you can still send.</span>
                )}
              </div>

              <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                <button type="submit" className="btn-primary" disabled={submitting || overCapacity || sentByBmc} style={{ width: 'auto', padding: '6px 22px' }}>{submitting ? 'Saving…' : isEdit ? 'Save changes' : isBmc ? 'Send to dairy' : isDirect ? 'Save Dispatch' : 'Save Milk Receipt'}</button>
                <button type="button" className="btn-secondary" onClick={onClose} style={{ width: 'auto' }}>Cancel</button>
              </div>
            </>
          )}
        </form>
        )}
      </div>
    </div>
  );
}
