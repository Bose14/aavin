import { useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { getLocalTodayIso } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import CcToCcForm from './CcToCcForm';
import SearchSelect from './SearchSelect';
import InlineCreateTanker from './InlineCreateTanker';
import { toOptions } from '../lib/searchOptions';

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
}
interface BmcOption { id: string; name: string; bmc_code: string; is_active?: boolean }

interface CellForm { qty: string; fat: string; snf: string; temp: string; cob: '' | 'Negative' | 'Positive'; manhole: string; valve: string }
interface CellRow extends CellForm { cell: string }
interface LineForm { bmc_id: string; advice_no: string; rows: CellRow[] }

const CELL_LABEL: Record<string, string> = { FC: 'Front (FC)', MC: 'Middle (MC)', BC: 'Rear (RC)' };
const ALL_CELLS = ['FC', 'MC', 'BC'];
const MILK_TYPES = ['Raw Cow Milk', 'Skim Separated Milk'];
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
  mode?: 'gate' | 'bmc' | 'cc';
}

/** One form for a BMC despatch note: the gate (or admin) copies it from the paper note when the tanker arrives. */
export default function ReceiptEntryModal({ onClose, onSuccess, mode = 'gate' }: Props) {
  const { profile } = useAuth();
  const isBmc = mode === 'bmc';
  const isAdmin = !isBmc && (profile?.role || '').toLowerCase() === 'admin';
  const isCc = mode === 'cc' && isAdmin;
  const [tankers, setTankers] = useState<TankerOption[]>([]);
  const [bmcs, setBmcs] = useState<BmcOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmStep, setConfirmStep] = useState(false);
  const draftKey = isCc ? '' : `aavin_receipt_draft_${mode}`;

  const readDraft = () => {
    if (!draftKey || typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(draftKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };
  const initialDraft = useMemo(readDraft, [draftKey]);
  const [hasDraftBanner, setHasDraftBanner] = useState<boolean>(() => Boolean(initialDraft?.dcNumber || initialDraft?.vehicle || (initialDraft?.lines && initialDraft.lines.some((l: LineForm) => l.bmc_id || l.rows?.some((r: CellRow) => r.qty)))));

  const [dcNumber, setDcNumber] = useState<string>(() => initialDraft?.dcNumber ?? '');
  const [vehicle, setVehicle] = useState<string>(() => initialDraft?.vehicle ?? '');
  const [driverName, setDriverName] = useState<string>(() => initialDraft?.driverName ?? '');
  const [driverPhone, setDriverPhone] = useState<string>(() => initialDraft?.driverPhone ?? '');
  const [dispatchDate, setDispatchDate] = useState<string>(() => initialDraft?.dispatchDate ?? getLocalTodayIso());
  const [dispatchTime, setDispatchTime] = useState<string>(() => initialDraft?.dispatchTime ?? '');
  const [entryDate, setEntryDate] = useState<string>(() => initialDraft?.entryDate ?? getLocalTodayIso());
  const [entryTime, setEntryTime] = useState<string>(() => initialDraft?.entryTime ?? nowTime());
  const [outletSeal, setOutletSeal] = useState<string>(() => initialDraft?.outletSeal ?? '');
  const [milkType, setMilkType] = useState<string>(() => initialDraft?.milkType ?? MILK_TYPES[0]);
  const [vehicleStatus, setVehicleStatus] = useState<string>(() => initialDraft?.vehicleStatus ?? '');
  const [delayReason, setDelayReason] = useState<string>(() => initialDraft?.delayReason ?? '');
  const [lines, setLines] = useState<LineForm[]>(() => initialDraft?.lines ?? [{ ...blankLine(), bmc_id: isBmc ? (profile?.bmc_id ?? '') : '' }]);

  const clearDraft = () => {
    if (draftKey && typeof localStorage !== 'undefined') {
      try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
    }
  };

  const discardDraft = () => {
    clearDraft();
    setDcNumber('');
    setVehicle('');
    setDriverName('');
    setDriverPhone('');
    setDispatchDate(getLocalTodayIso());
    setDispatchTime('');
    setEntryDate(getLocalTodayIso());
    setEntryTime(nowTime());
    setOutletSeal('');
    setMilkType(MILK_TYPES[0]);
    setVehicleStatus('');
    setDelayReason('');
    setLines([{ ...blankLine(), bmc_id: isBmc ? (profile?.bmc_id ?? '') : '' }]);
    setHasDraftBanner(false);
    setConfirmStep(false);
  };

  useEffect(() => {
    if (!draftKey || typeof localStorage === 'undefined') return;
    const hasContent = Boolean(dcNumber || vehicle || driverName || outletSeal || lines.some((l) => l.bmc_id || l.advice_no || l.rows.some((r) => r.qty)));
    if (!hasContent) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify({
        dcNumber, vehicle, driverName, driverPhone, dispatchDate, dispatchTime,
        entryDate, entryTime, outletSeal, milkType, vehicleStatus, delayReason, lines,
      }));
    } catch { /* ignore */ }
  }, [draftKey, dcNumber, vehicle, driverName, driverPhone, dispatchDate, dispatchTime, entryDate, entryTime, outletSeal, milkType, vehicleStatus, delayReason, lines]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [t, b] = await Promise.all([api.get<TankerOption[]>('/tanker/registered'), api.get('/bmcs')]);
        if (!alive) return;
        setTankers(Array.isArray(t.data) ? t.data : []);
        const list = Array.isArray(b.data) ? b.data : (b.data?.bmcs ?? []);
        setBmcs((list as BmcOption[]).filter((x) => x.is_active !== false));
      } catch (err) {
        if (alive) setError(getApiErrorMessage(err, 'Could not load tankers and BMCs.'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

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

  // choosing a registered tanker fills the driver it last had
  const chooseVehicle = (value: string) => {
    setVehicle(value);
    const key = value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const t = key ? tankers.find((x) => x.vehicle_number.toUpperCase().replace(/[^A-Z0-9]/g, '') === key) : null;
    if (t) {
      setDriverName((v) => v || t.driver_name || '');
      setDriverPhone((v) => v || t.driver_phone || '');
    }
  };

  const setLine = (i: number, patch: Partial<LineForm>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const setRow = (i: number, r: number, patch: Partial<CellRow>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, rows: l.rows.map((x, k) => (k === r ? { ...x, ...patch } : x)) } : l)));
  const addRow = (i: number) =>
    setLines((ls) => ls.map((l, j) => {
      if (j !== i) return l;
      const next = ALL_CELLS.find((c) => !l.rows.some((x) => x.cell === c));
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

  // a BMC has already sent this tanker's note: the gate only confirms the arrival (Vehicle Entry), it does not type the note again
  const sentByBmc = !isBmc && !!tanker?.has_active_trip && !tanker.is_at_plant;
  const overCapacity = !!tanker && tanker.total_capacity > 0 && totals.litres > tanker.total_capacity;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!tanker) { setError('Choose a registered tanker.'); return; }
    if (isBmc && !lines[0]?.bmc_id) { setError('Your login is not linked to a BMC.'); return; }
    if (isBmc && !dispatchTime) { setError('Enter the dispatch time.'); return; }
    if (sentByBmc) { setError('The BMC has already sent the despatch note for this tanker. Use Vehicle Entry to confirm its arrival.'); return; }
    if (overCapacity) { setError(`The note carries ${totals.litres.toLocaleString('en-IN')} L, more than the tanker capacity of ${tanker.total_capacity.toLocaleString('en-IN')} L.`); return; }
    if (!confirmStep) {
      setConfirmStep(true);
      return;
    }
    const body = {
      dc_number: dcNumber,
      tanker_number: tanker.vehicle_number,
      driver_name: driverName,
      driver_phone: driverPhone,
      dispatch_date: dispatchDate,
      dispatch_time: to12h(dispatchTime),
      ...(isBmc ? {} : { entry_date: entryDate, entry_time: to12h(entryTime) }),
      outlet_seal_no: outletSeal,
      milk_type: milkType,
      vehicle_status: vehicleStatus,
      delay_reason: delayReason,
      advice_no: lines[0]?.advice_no ?? '',
      cells: lines[0]?.rows.filter((c) => Number(c.qty) > 0).map((c) => ({
        cell_key: c.cell, quantity_litres: c.qty, fat_pct: c.fat, snf_pct: c.snf, temperature: c.temp,
        cob: c.cob, manhole_seal_no: c.manhole, valve_seal_no: c.valve,
      })),
      route_name: bmcs.find((b) => b.id === lines[0]?.bmc_id)?.name ?? '',
      client_request_id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      lines: lines.map((l) => ({
        bmc_id: l.bmc_id,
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
      if (isBmc) {
        await api.post('/tanker/bmc-dispatch', body);
        clearDraft();
        onSuccess(`✓ DC ${dcNumber.trim().toUpperCase()} sent: ${tanker.vehicle_number}, ${totals.litres.toLocaleString('en-IN')} L. The gate will confirm it when the tanker arrives.`);
      } else {
        await api.post('/tanker/receipt', body);
        clearDraft();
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
        <div style={{ backgroundColor: '#52525b', color: '#fff', padding: '0.5rem 1rem', fontSize: '0.88rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', display: 'flex', justifyContent: 'space-between' }}>
          <span>{isCc ? 'Dairy to Dairy Dispatch Form' : isBmc ? 'BMCs to Dairy Tanker Dispatch Form — from your BMC' : 'BMCs to Dairy Tanker Dispatch Form (Despatch Note)'}</span>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', color: '#fff', fontSize: '1.1rem', cursor: 'pointer' }}>✕</button>
        </div>

        {isCc ? (
          <div style={{ padding: '1rem 1.5rem 1.25rem' }}><CcToCcForm onClose={onClose} onSuccess={onSuccess} /></div>
        ) : (
        <form
          onSubmit={submit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.target as HTMLElement)?.tagName !== 'BUTTON') {
              e.preventDefault();
            }
          }}
          style={{ padding: '1rem 1.5rem 1.25rem' }}
        >
          {error && <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', padding: '8px 12px', borderRadius: 4, marginBottom: '0.75rem', fontSize: '0.85rem' }}>{error}</div>}
          {hasDraftBanner && (
            <div style={{ backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e40af', padding: '8px 12px', borderRadius: 6, marginBottom: '0.75rem', fontSize: '0.84rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <span>Restored unsaved draft from this browser.</span>
              <button type="button" className="btn-secondary btn-sm" onClick={discardDraft}>Discard draft</button>
            </div>
          )}
          {loading ? <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>Loading…</div> : (
            <>
              <div style={section}>Despatch note</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
                <div><label style={label}>DC No (serial no) *</label><input style={input} value={dcNumber} onChange={(e) => setDcNumber(e.target.value)} required placeholder="e.g. 008081" /></div>
                <div><label style={label}>Dispatch date *</label><input style={input} type="date" value={dispatchDate} onChange={(e) => setDispatchDate(e.target.value)} required /></div>
                <div><label style={label}>Dispatch time{isBmc ? ' *' : ''}</label><input style={input} type="time" value={dispatchTime} onChange={(e) => setDispatchTime(e.target.value)} required={isBmc} /></div>
                <div><label style={label}>Type of milk</label>
                  <select style={input} value={milkType} onChange={(e) => setMilkType(e.target.value)}>{MILK_TYPES.map((m) => <option key={m}>{m}</option>)}</select>
                </div>
              </div>

              <div style={section}>Tanker</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
                <div>
                  <label style={label}>Tanker number * <InlineCreateTanker onCreated={addedTanker} /></label>
                  <SearchSelect value={tanker?.vehicle_number ?? ''} onChange={chooseVehicle} required placeholder="Select a registered tanker"
                    options={toOptions(tankers, (t) => t.vehicle_number, (t) => `${t.vehicle_number}${t.is_at_plant ? ' (at plant)' : ''}`)} />
                  {tankers.length === 0 && <div style={{ color: '#b91c1c', fontSize: '0.75rem', marginTop: 2 }}>No registered tankers found. Register the tanker first.</div>}
                  {sentByBmc && <div style={{ color: '#92400e', background: '#fef3c7', border: '1px solid #fde68a', borderRadius: 4, padding: '4px 8px', fontSize: '0.78rem', marginTop: 4 }}>The BMC has already sent the despatch note{tanker?.active_dc_number ? ` (DC ${tanker.active_dc_number})` : ''} for this tanker. No need to enter it again: confirm its arrival with Vehicle Entry.</div>}
                  {tanker && <div style={{ color: '#475569', fontSize: '0.75rem', marginTop: 2 }}>Capacity {tanker.total_capacity.toLocaleString('en-IN')}</div>}
                </div>
                <div><label style={label}>Driver name *</label><input style={input} value={driverName} onChange={(e) => setDriverName(e.target.value)} required /></div>
                <div><label style={label}>Driver mobile</label><input style={input} value={driverPhone} onChange={(e) => setDriverPhone(e.target.value)} inputMode="tel" /></div>
                <div><label style={label}>Outlet seal no *</label><input style={input} value={outletSeal} onChange={(e) => setOutletSeal(e.target.value)} required /></div>
                <div><label style={label}>Approved / Alternate vehicle</label>
                  <select style={input} value={vehicleStatus} onChange={(e) => setVehicleStatus(e.target.value)}><option value="">—</option><option>Approved</option><option>Alternate</option></select>
                </div>
              </div>

              <div style={section}>Milk despatch details of BMCs</div>
              {lines.map((line, i) => (
                <div key={i} style={{ border: '1px solid #e2e8f0', borderRadius: 6, padding: '0.6rem 0.75rem', marginBottom: 10 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 2fr) minmax(140px, 1fr) auto', gap: 12, alignItems: 'end' }}>
                    <div><label style={label}>{i + 1}. BMC *</label>
                      <SearchSelect value={line.bmc_id} onChange={(v) => setLine(i, { bmc_id: v })} required placeholder="Select BMC…" disabled={isBmc}
                        options={bmcs.map((b) => ({ value: b.id, label: `${b.name} (${b.bmc_code})`, disabled: lines.some((x, j) => j !== i && x.bmc_id === b.id) }))} />
                    </div>
                    <div><label style={label}>Advice no</label><input style={input} value={line.advice_no} onChange={(e) => setLine(i, { advice_no: e.target.value })} /></div>
                    {lines.length > 1 && <button type="button" className="btn-secondary btn-sm" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>Remove</button>}
                  </div>
                  <div style={{ overflowX: 'auto', marginTop: 8 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                      <thead><tr style={{ background: '#f8fafc', color: '#475569', textAlign: 'left' }}>
                        {['Cell', 'Milk (Litres)', 'Fat %', 'SNF %', 'Temp °C', 'COB', 'Manhole seal', 'Valve seal', ''].map((h) => <th key={h} style={{ padding: '4px 6px', whiteSpace: 'nowrap' }}>{h}</th>)}
                      </tr></thead>
                      <tbody>
                        {line.rows.map((c, r) => (
                          <tr key={r} style={{ borderTop: '1px solid #f1f5f9' }}>
                            <td style={{ padding: 3 }}>
                              <select style={{ ...input, minWidth: 120, fontWeight: 700 }} value={c.cell} onChange={(e) => setRow(i, r, { cell: e.target.value })}>
                                {ALL_CELLS.map((k) => <option key={k} value={k} disabled={k !== c.cell && line.rows.some((x) => x.cell === k)}>{CELL_LABEL[k]}</option>)}
                              </select>
                            </td>
                            <td style={{ padding: 3 }}><input style={{ ...input, minWidth: 90 }} type="number" min="0" step="0.01" value={c.qty} onChange={(e) => setRow(i, r, { qty: e.target.value })} placeholder="—" /></td>
                            <td style={{ padding: 3 }}><input style={{ ...input, width: 70 }} type="number" min="0" max="15" step="0.01" value={c.fat} onChange={(e) => setRow(i, r, { fat: e.target.value })} /></td>
                            <td style={{ padding: 3 }}><input style={{ ...input, width: 70 }} type="number" min="0" max="15" step="0.01" value={c.snf} onChange={(e) => setRow(i, r, { snf: e.target.value })} /></td>
                            <td style={{ padding: 3 }}><input style={{ ...input, width: 70 }} type="number" min="0" max="100" step="0.1" value={c.temp} onChange={(e) => setRow(i, r, { temp: e.target.value })} /></td>
                            <td style={{ padding: 3 }}><select style={{ ...input, width: 100 }} value={c.cob} onChange={(e) => setRow(i, r, { cob: e.target.value as CellForm['cob'] })}><option value="">—</option><option>Negative</option><option>Positive</option></select></td>
                            <td style={{ padding: 3 }}><input style={{ ...input, minWidth: 90 }} value={c.manhole} onChange={(e) => setRow(i, r, { manhole: e.target.value })} /></td>
                            <td style={{ padding: 3 }}><input style={{ ...input, minWidth: 90 }} value={c.valve} onChange={(e) => setRow(i, r, { valve: e.target.value })} /></td>
                            <td style={{ padding: 3 }}>{line.rows.length > 1 && <button type="button" className="btn-secondary btn-sm" onClick={() => removeRow(i, r)} aria-label="Remove cell">✕</button>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {line.rows.length < ALL_CELLS.length && <button type="button" className="btn-secondary btn-sm" style={{ marginTop: 6 }} onClick={() => addRow(i)}>+ Add cell</button>}
                  </div>
                </div>
              ))}
              {!isBmc && lines.length < 6 && <button type="button" className="btn-secondary btn-sm" onClick={() => setLines((ls) => [...ls, blankLine()])}>+ Add BMC</button>}

              {!isBmc && (<>
              <div style={section}>Arrival at the dairy</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
                <div><label style={label}>Entry date *</label><input style={input} type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} required /></div>
                <div><label style={label}>Entry time *</label><input style={input} type="time" value={entryTime} onChange={(e) => setEntryTime(e.target.value)} required /></div>
                <div><label style={label}>Reason for delay (if any)</label><input style={input} value={delayReason} onChange={(e) => setDelayReason(e.target.value)} /></div>
                <div><label style={label}>Time between dispatch and entry (HH.MM)</label><input style={{ ...input, background: '#f1f5f9' }} readOnly value={diffText(dispatchDate, dispatchTime, entryDate, entryTime)} /></div>
              </div>
              </>)}

              <div style={{ marginTop: 14, padding: '8px 12px', background: overCapacity ? '#fee2e2' : '#f0fdf4', border: `1px solid ${overCapacity ? '#fecaca' : '#bbf7d0'}`, borderRadius: 6, fontSize: '0.88rem', display: 'flex', gap: 24, flexWrap: 'wrap' }}>
                <span><strong>Total:</strong> {totals.litres.toLocaleString('en-IN')} L{tanker ? ` of ${tanker.total_capacity.toLocaleString('en-IN')}` : ''}</span>
                <span><strong>Fat:</strong> {totals.fat != null ? totals.fat.toFixed(2) : '—'} %</span>
                <span><strong>SNF:</strong> {totals.snf != null ? totals.snf.toFixed(2) : '—'} %</span>
                {overCapacity && <span style={{ color: '#991b1b', fontWeight: 700 }}>More than the tanker can carry</span>}
              </div>

              {confirmStep ? (
                <div style={{ marginTop: 14, padding: '10px 14px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.88rem', color: '#92400e', fontWeight: 600 }}>
                    {isBmc
                      ? `Send ${totals.litres.toLocaleString('en-IN')} L to dairy?`
                      : `Save ${lines.length} BMC${lines.length > 1 ? 's' : ''} (${totals.litres.toLocaleString('en-IN')} L) and move to Gross Weighment?`}
                  </span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="btn-secondary" onClick={() => setConfirmStep(false)} disabled={submitting} style={{ width: 'auto' }}>Back to Edit</button>
                    <button type="submit" className="btn-primary" disabled={submitting || overCapacity || sentByBmc} style={{ width: 'auto', padding: '6px 22px' }}>
                      {submitting ? 'Saving…' : 'Confirm & Save'}
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                  <button type="submit" className="btn-primary" disabled={submitting || overCapacity || sentByBmc} style={{ width: 'auto', padding: '6px 22px' }}>{submitting ? 'Saving…' : isBmc ? 'Send to dairy' : 'Save Milk Receipt'}</button>
                  <button type="button" className="btn-secondary" onClick={onClose} style={{ width: 'auto' }}>Cancel</button>
                </div>
              )}
            </>
          )}
        </form>
        )}
      </div>
    </div>
  );
}
