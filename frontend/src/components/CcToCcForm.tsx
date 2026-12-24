import { fitRowsToCells, tankerCellKeys } from '../lib/tankerCells';
import { useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { getLocalTodayIso, mobile10 } from '../lib/format';
import SearchSelect from './SearchSelect';
import InlineCreateTanker from './InlineCreateTanker';
import InlineAddDestination from './InlineAddDestination';
import InlineAddProduct from './InlineAddProduct';
import { toOptions } from '../lib/searchOptions';
import { MILK_MODES } from '../lib/milkMode';

interface Product { id: number; code: string; name: string; unit: string }
interface Destination { id: string; code: string; name: string }
interface TankerOption { id: string | number; vehicle_number: string; driver_name?: string | null; driver_phone?: string | null; total_capacity?: number; cells?: Array<{ cell_key: string }> }
interface CellRow { cell: string; qty: string; fat: string; snf: string; cob: '' | 'Negative' | 'Positive'; temp: string; mbrt: string; seal: string }

const CELL_LABEL: Record<string, string> = { FC: 'Front (FC)', MC: 'Middle (MC)', BC: 'Rear (RC)' };
/** The two milks go by their dispatch names on this note. */
const DISPATCH_NAME: Record<string, string> = { WHOLE_MILK: 'Raw Chilled Milk (RCM)', SKIM_MILK: 'Separated Skimmed Milk (SSM)' };
const blankRow = (cell: string): CellRow => ({ cell, qty: '', fat: '', snf: '', cob: 'Negative', temp: '', mbrt: '', seal: '' });

const label: React.CSSProperties = { display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#1e293b', marginBottom: 3 };
const input: React.CSSProperties = { width: '100%', padding: '6px 8px', border: '1px solid #cbd5e1', borderRadius: 4, fontSize: '0.88rem' };
const section: React.CSSProperties = { fontSize: '0.8rem', fontWeight: 800, color: 'var(--primary-dark)', textTransform: 'uppercase', letterSpacing: '0.04em', margin: '1rem 0 0.5rem', borderBottom: '1px solid #e2e8f0', paddingBottom: 4 };
const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 };

const localNow = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
/** stored time -> datetime-local value */
const local = (v: string | null | undefined) => {
  if (!v) return '';
  const d = new Date(v);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
const str = (v: unknown) => (v == null ? '' : String(v));

/** A saved dispatch, as GET /transfers returns it, opened again to edit it. */
export interface SavedDispatch {
  id: number; product_id: number; destination_id: number; dc_number: string | null; transfer_date: string; sent_at: string | null;
  empty_arrival_at?: string | null; expected_delivery_at?: string | null; vehicle_number: string; transporter?: string | null; vehicle_status?: string | null;
  driver_name: string | null; driver_phone?: string | null; seal_number?: string | null; door_seal_no?: string | null;
  sealed_by?: string | null; tested_by?: string | null; incharge_name?: string | null; remarks?: string | null;
  sent_qty: number; sent_fat_pct: number | null; sent_snf_pct: number | null;
  milk_mode?: string | null;
  cells?: Array<{ cell_key: string; quantity_litres: number; fat_pct: number | null; snf_pct: number | null; cob: CellRow['cob'] | null; temperature: number | null; mbrt: string | null; seal_no: string | null }> | null;
}
const savedRows = (t: SavedDispatch): CellRow[] => (t.cells?.length
  ? t.cells.map((c) => ({ cell: c.cell_key, qty: str(c.quantity_litres), fat: str(c.fat_pct), snf: str(c.snf_pct), cob: c.cob ?? '', temp: str(c.temperature), mbrt: str(c.mbrt), seal: str(c.seal_no) }))
  // saved without compartments: its totals are shown as one
  : [{ ...blankRow('FC'), cob: '', qty: str(t.sent_qty), fat: str(t.sent_fat_pct), snf: str(t.sent_snf_pct) }]);
/** datetime-local value -> ISO, or undefined when empty */
const iso = (v: string) => (v ? new Date(v).toISOString() : undefined);

/**
 * CC to CC: milk or product sent from our dairy to another chilling centre / dairy, as on the CC to CC despatch
 * note. Saved as a dairy transfer (admin only), so it also reduces the stock and shows on the Transfers page.
 */
export default function CcToCcForm({ onClose, onSuccess, edit }: { onClose: () => void; onSuccess: (message: string) => void; edit?: SavedDispatch }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [tankers, setTankers] = useState<TankerOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [f, setF] = useState<Record<string, string>>({
    product_id: '', destination_id: '', dc_number: '', transfer_date: getLocalTodayIso(), sent_at: localNow(),
    empty_arrival_at: '', expected_delivery_at: '', vehicle_number: '', transporter: '', vehicle_status: '',
    driver_name: '', driver_phone: '', milk_mode: '', door_seal_no: '', sealed_by: '', tested_by: '', incharge_name: '', remarks: '',
  });
  const [rows, setRows] = useState<CellRow[]>([blankRow('FC')]);
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  // the compartments offered are the cells this tanker was created with
  const cellKeys = useMemo(() => tankerCellKeys(tankers.find((x) => x.vehicle_number === f.vehicle_number)), [tankers, f.vehicle_number]);
  useEffect(() => {
    setRows((rs) => (rs.every((r) => cellKeys.includes(r.cell)) ? rs : fitRowsToCells(rs, cellKeys)));
  }, [cellKeys]);
  // choosing a registered tanker fills the driver it last had
  const chooseTanker = (value: string) => {
    const t = tankers.find((x) => x.vehicle_number === value);
    setF((x) => ({ ...x, vehicle_number: value, driver_name: x.driver_name || t?.driver_name || '', driver_phone: x.driver_phone || mobile10(t?.driver_phone || '') }));
  };
  // a tanker created from inside this form: refresh the list and pick it
  const addedTanker = async (vehicleNumber: string) => {
    try {
      const t = await api.get<TankerOption[]>('/tanker/registered');
      setTankers(Array.isArray(t.data) ? t.data : []);
    } catch { /* the new tanker is still selected below */ }
    set('vehicle_number', vehicleNumber);
  };
  const setRow = (r: number, patch: Partial<CellRow>) => setRows((rs) => rs.map((x, k) => (k === r ? { ...x, ...patch } : x)));

  useEffect(() => {
    let alive = true;
    Promise.all([api.get<{ products: Product[]; destinations: Destination[] }>('/transfers/options'), api.get<TankerOption[]>('/tanker/registered')])
      .then(([r, t]) => {
        if (!alive) return;
        setTankers(Array.isArray(t.data) ? t.data : []);
        setProducts(r.data.products);
        setDestinations(r.data.destinations);
        if (edit) {
          setF({
            product_id: str(edit.product_id), destination_id: str(edit.destination_id), dc_number: str(edit.dc_number), transfer_date: edit.transfer_date, sent_at: local(edit.sent_at),
            empty_arrival_at: local(edit.empty_arrival_at), expected_delivery_at: local(edit.expected_delivery_at), vehicle_number: edit.vehicle_number,
            transporter: str(edit.transporter), vehicle_status: str(edit.vehicle_status), driver_name: str(edit.driver_name), driver_phone: str(edit.driver_phone), milk_mode: str(edit.milk_mode),
            door_seal_no: str(edit.door_seal_no), sealed_by: str(edit.sealed_by), tested_by: str(edit.tested_by), incharge_name: str(edit.incharge_name), remarks: str(edit.remarks),
          });
          setRows(savedRows(edit));
          return;
        }
        setF((x) => ({
          ...x,
          product_id: String(r.data.products.find((p) => p.code === 'SKIM_MILK')?.id ?? r.data.products.find((p) => p.code === 'WHOLE_MILK')?.id ?? r.data.products[0]?.id ?? ''),
          destination_id: r.data.destinations[0]?.id ?? '',
        }));
      })
      .catch((err) => { if (alive) setError(getApiErrorMessage(err, 'Could not load the destinations.')); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [edit]);

  const unit = products.find((p) => String(p.id) === f.product_id)?.unit ?? 'L';
  const totals = useMemo(() => {
    let litres = 0; let fat = 0; let snf = 0; let fb = 0; let sb = 0;
    for (const c of rows) {
      const q = Number(c.qty);
      if (!Number.isFinite(q) || q <= 0) continue;
      litres += q;
      if (c.fat !== '') { fat += q * Number(c.fat); fb += q; }
      if (c.snf !== '') { snf += q * Number(c.snf); sb += q; }
    }
    return { litres, fat: fb ? fat / fb : null, snf: sb ? snf / sb : null };
  }, [rows]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const used = rows.filter((c) => Number(c.qty) > 0);
    if (!/^\d{10}$/.test(f.driver_phone)) { setError('Enter the driver mobile number (10 digits).'); return; }
    if (used.length === 0) { setError('Enter the litres of at least one compartment.'); return; }
    setSaving(true);
    try {
      const body = {
        ...f,
        // not on this form (set from the Transfers page), so it is sent back as it was
        ...(edit ? { seal_number: edit.seal_number ?? '' } : {}),
        sent_at: iso(f.sent_at),
        empty_arrival_at: iso(f.empty_arrival_at) ?? null,
        expected_delivery_at: iso(f.expected_delivery_at) ?? null,
        cells: used.map((c) => ({
          cell_key: c.cell, quantity_litres: c.qty, fat_pct: c.fat, snf_pct: c.snf, cob: c.cob, temperature: c.temp, mbrt: c.mbrt, seal_no: c.seal,
        })),
      };
      if (edit) await api.put(`/transfers/${edit.id}`, body); else await api.post('/transfers', body);
      const dest = destinations.find((d) => d.id === f.destination_id);
      onSuccess(edit ? `✓ DC ${f.dc_number.trim().toUpperCase()} updated.` : `✓ DC ${f.dc_number.trim().toUpperCase()}: ${totals.litres.toLocaleString('en-IN')} ${unit} sent to ${dest?.name ?? 'the other CC'} (${f.vehicle_number.toUpperCase()}). It is listed under Dairy to Metro / Union Dispatches.`);
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save the transfer.'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>Loading…</div>;
  return (
    <form onSubmit={submit}>
      {error && <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', padding: '8px 12px', borderRadius: 4, marginBottom: '0.75rem', fontSize: '0.85rem' }}>{error}</div>}

      <div style={{ ...section, marginTop: 0 }}>Dispatch note</div>
      <div style={grid}>
        <div><label style={label}>Serial no (DC no) *</label><input style={input} value={f.dc_number} onChange={(e) => set('dc_number', e.target.value)} required placeholder="e.g. 190" /></div>
        <div><label style={label}>Destination CC / dairy * <InlineAddDestination onCreated={(d) => { setDestinations((l) => [...l, d]); set('destination_id', String(d.id)); }} /></label>
          <SearchSelect value={f.destination_id} onChange={(v) => set('destination_id', v)} required placeholder="Select destination…"
            options={toOptions(destinations, (d) => String(d.id), (d) => `${d.name} (${d.code})`)} />
        </div>
        <div><label style={label}>Product * <InlineAddProduct onCreated={(p) => { setProducts((l) => [...l, p]); set('product_id', String(p.id)); }} /></label>
          <SearchSelect value={f.product_id} onChange={(v) => set('product_id', v)} required placeholder="Select product…"
            options={toOptions(products, (p) => String(p.id), (p) => `${DISPATCH_NAME[p.code] ?? p.name} (${p.unit})`)} />
        </div>
        <div><label style={label}>Mode of milk *</label>
          <select style={input} value={f.milk_mode} onChange={(e) => set('milk_mode', e.target.value)} required>
            <option value="">Select…</option>{MILK_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </div>
        <div><label style={label}>Date of dispatch *</label><input style={input} type="date" value={f.transfer_date} onChange={(e) => set('transfer_date', e.target.value)} required /></div>
        <div><label style={label}>Time of dispatch *</label><input style={input} type="datetime-local" value={f.sent_at} onChange={(e) => set('sent_at', e.target.value)} required /></div>
        <div><label style={label}>Empty tanker arrival (date and time)</label><input style={input} type="datetime-local" value={f.empty_arrival_at} onChange={(e) => set('empty_arrival_at', e.target.value)} /></div>
        <div><label style={label}>Anticipated delivery (date and time)</label><input style={input} type="datetime-local" value={f.expected_delivery_at} onChange={(e) => set('expected_delivery_at', e.target.value)} /></div>
      </div>

      <div style={section}>Tanker</div>
      <div style={grid}>
        <div><label style={label}>Tanker number * <InlineCreateTanker onCreated={addedTanker} /></label>
          <SearchSelect value={f.vehicle_number} onChange={chooseTanker} required placeholder="Select a registered tanker"
            options={toOptions(f.vehicle_number && !tankers.some((t) => t.vehicle_number === f.vehicle_number) ? [...tankers, { id: 'saved', vehicle_number: f.vehicle_number }] : tankers, (t) => t.vehicle_number, (t) => t.vehicle_number)} />
          {tankers.length === 0 && <div style={{ color: '#b91c1c', fontSize: '0.75rem', marginTop: 2 }}>No registered tankers found.</div>}
        </div>
        <div><label style={label}>Transport contractor / union</label><input style={input} value={f.transporter} onChange={(e) => set('transporter', e.target.value)} /></div>
        <div><label style={label}>Approved / Alternate</label>
          <select style={input} value={f.vehicle_status} onChange={(e) => set('vehicle_status', e.target.value)}><option value="">—</option><option>Approved</option><option>Alternate</option></select>
        </div>
        <div><label style={label}>Driver name</label><input style={input} value={f.driver_name} onChange={(e) => set('driver_name', e.target.value)} /></div>
        <div><label style={label}>Driver mobile *</label><input style={input} value={f.driver_phone} onChange={(e) => set('driver_phone', mobile10(e.target.value))} inputMode="numeric" maxLength={10} pattern="[0-9]{10}" title="10-digit mobile number" required /></div>
      </div>

      <div style={section}>Milk dispatch details (compartments)</div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
          <thead><tr style={{ background: '#f8fafc', color: '#475569', textAlign: 'left' }}>
            {['Compartment', `Quantity (${unit})`, 'Fat %', 'SNF %', 'COB', 'Temp °C', 'MBRT', 'Seal no', ''].map((h) => <th key={h} style={{ padding: '4px 6px', whiteSpace: 'nowrap' }}>{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((c, r) => (
              <tr key={r} style={{ borderTop: '1px solid #f1f5f9' }}>
                <td style={{ padding: 3 }}>
                  <select style={{ ...input, minWidth: 120, fontWeight: 700 }} value={c.cell} onChange={(e) => setRow(r, { cell: e.target.value })}>
                    {cellKeys.map((k) => <option key={k} value={k} disabled={k !== c.cell && rows.some((x) => x.cell === k)}>{CELL_LABEL[k]}</option>)}
                  </select>
                </td>
                <td style={{ padding: 3 }}><input style={{ ...input, minWidth: 90 }} type="number" min="0" step="0.01" value={c.qty} onChange={(e) => setRow(r, { qty: e.target.value })} /></td>
                <td style={{ padding: 3 }}><input style={{ ...input, width: 70 }} type="number" min="0" max="15" step="0.01" value={c.fat} onChange={(e) => setRow(r, { fat: e.target.value })} /></td>
                <td style={{ padding: 3 }}><input style={{ ...input, width: 70 }} type="number" min="0" max="15" step="0.01" value={c.snf} onChange={(e) => setRow(r, { snf: e.target.value })} /></td>
                <td style={{ padding: 3 }}><select style={{ ...input, width: 100 }} value={c.cob} onChange={(e) => setRow(r, { cob: e.target.value as CellRow['cob'] })}><option value="">—</option><option>Negative</option><option>Positive</option></select></td>
                <td style={{ padding: 3 }}><input style={{ ...input, width: 70 }} type="number" min="0" max="100" step="0.1" value={c.temp} onChange={(e) => setRow(r, { temp: e.target.value })} /></td>
                <td style={{ padding: 3 }}><input style={{ ...input, minWidth: 110 }} value={c.mbrt} onChange={(e) => setRow(r, { mbrt: e.target.value })} placeholder="e.g. about 6 hours" /></td>
                <td style={{ padding: 3 }}><input style={{ ...input, minWidth: 90 }} value={c.seal} onChange={(e) => setRow(r, { seal: e.target.value })} /></td>
                <td style={{ padding: 3 }}>{rows.length > 1 && <button type="button" className="btn-secondary btn-sm" onClick={() => setRows((rs) => rs.filter((_, k) => k !== r))} aria-label="Remove compartment">✕</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length < cellKeys.length && (
          <button type="button" className="btn-secondary btn-sm" style={{ marginTop: 6 }}
            onClick={() => setRows((rs) => [...rs, blankRow(cellKeys.find((k) => !rs.some((x) => x.cell === k)) ?? cellKeys[0])])}>+ Add compartment</button>
        )}
      </div>
      <div style={{ marginTop: 10, padding: '8px 12px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 6, fontSize: '0.88rem', display: 'flex', gap: 24, flexWrap: 'wrap' }}>
        <span><strong>Total:</strong> {totals.litres.toLocaleString('en-IN')} {unit}</span>
        <span><strong>Fat:</strong> {totals.fat != null ? totals.fat.toFixed(2) : '—'} %</span>
        <span><strong>SNF:</strong> {totals.snf != null ? totals.snf.toFixed(2) : '—'} %</span>
      </div>

      <div style={section}>Seals and sign-off</div>
      <div style={grid}>
        <div><label style={label}>Door seal</label><input style={input} value={f.door_seal_no} onChange={(e) => set('door_seal_no', e.target.value)} /></div>
        <div><label style={label}>Sealed by</label><input style={input} value={f.sealed_by} onChange={(e) => set('sealed_by', e.target.value)} /></div>
        <div><label style={label}>Quality tested by</label><input style={input} value={f.tested_by} onChange={(e) => set('tested_by', e.target.value)} /></div>
        <div><label style={label}>CC / Dairy in-charge</label><input style={input} value={f.incharge_name} onChange={(e) => set('incharge_name', e.target.value)} /></div>
      </div>
      <div style={{ marginTop: 12 }}><label style={label}>Remarks</label><input style={input} value={f.remarks} onChange={(e) => set('remarks', e.target.value)} /></div>
      <p style={{ fontSize: '0.78rem', color: '#64748b', margin: '10px 0 0' }}>
        The other CC's own gate and QC are not entered here. Add what they report back later on the Transfers page.
      </p>
      <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
        <button type="submit" className="btn-primary" disabled={saving} style={{ width: 'auto', padding: '6px 22px' }}>{saving ? 'Saving…' : edit ? 'Save changes' : 'Save Transfer'}</button>
        <button type="button" className="btn-secondary" onClick={onClose} style={{ width: 'auto' }}>Cancel</button>
      </div>
    </form>
  );
}
