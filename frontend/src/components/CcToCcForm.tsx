import { useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { getLocalTodayIso } from '../lib/format';

interface Product { id: number; code: string; name: string; unit: string }
interface Destination { id: string; code: string; name: string }

const label: React.CSSProperties = { display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#1e293b', marginBottom: 3 };
const input: React.CSSProperties = { width: '100%', padding: '6px 8px', border: '1px solid #cbd5e1', borderRadius: 4, fontSize: '0.88rem' };

const localNow = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

/**
 * CC to CC: milk or product sent from our dairy to another chilling centre / dairy.
 * Saved as a dairy transfer (admin only), so it also reduces the stock and shows on the Transfers page.
 */
export default function CcToCcForm({ onClose, onSuccess }: { onClose: () => void; onSuccess: (message: string) => void }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [f, setF] = useState<Record<string, string>>({
    product_id: '', destination_id: '', transfer_date: getLocalTodayIso(), sent_at: localNow(),
    vehicle_number: '', driver_name: '', driver_phone: '', dc_number: '', seal_number: '',
    sent_qty: '', sent_fat_pct: '', sent_snf_pct: '', remarks: '',
  });
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    let alive = true;
    api.get<{ products: Product[]; destinations: Destination[] }>('/transfers/options')
      .then((r) => {
        if (!alive) return;
        setProducts(r.data.products);
        setDestinations(r.data.destinations);
        setF((x) => ({ ...x, product_id: String(r.data.products.find((p) => p.code === 'WHOLE_MILK')?.id ?? r.data.products[0]?.id ?? ''), destination_id: r.data.destinations[0]?.id ?? '' }));
      })
      .catch((err) => { if (alive) setError(getApiErrorMessage(err, 'Could not load the destinations.')); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const unit = products.find((p) => String(p.id) === f.product_id)?.unit ?? 'L';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await api.post('/transfers', { ...f, sent_at: new Date(f.sent_at).toISOString() });
      const dest = destinations.find((d) => d.id === f.destination_id);
      onSuccess(`✓ ${f.sent_qty} ${unit} sent to ${dest?.name ?? 'the other CC'} (${f.vehicle_number.toUpperCase()}). It is on the Transfers page.`);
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
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
        <div><label style={label}>Destination CC / dairy *</label>
          <select style={input} value={f.destination_id} onChange={(e) => set('destination_id', e.target.value)} required>
            {destinations.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.code})</option>)}
          </select>
        </div>
        <div><label style={label}>Product *</label>
          <select style={input} value={f.product_id} onChange={(e) => set('product_id', e.target.value)} required>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.unit})</option>)}
          </select>
        </div>
        <div><label style={label}>Date *</label><input style={input} type="date" value={f.transfer_date} onChange={(e) => set('transfer_date', e.target.value)} required /></div>
        <div><label style={label}>Dispatched at *</label><input style={input} type="datetime-local" value={f.sent_at} onChange={(e) => set('sent_at', e.target.value)} required /></div>
        <div><label style={label}>Vehicle number *</label><input style={input} value={f.vehicle_number} onChange={(e) => set('vehicle_number', e.target.value)} required /></div>
        <div><label style={label}>DC / challan no</label><input style={input} value={f.dc_number} onChange={(e) => set('dc_number', e.target.value)} /></div>
        <div><label style={label}>Driver name</label><input style={input} value={f.driver_name} onChange={(e) => set('driver_name', e.target.value)} /></div>
        <div><label style={label}>Driver mobile</label><input style={input} value={f.driver_phone} onChange={(e) => set('driver_phone', e.target.value)} inputMode="tel" /></div>
        <div><label style={label}>Quantity sent ({unit}) *</label><input style={input} type="number" min="0" step="0.01" value={f.sent_qty} onChange={(e) => set('sent_qty', e.target.value)} required /></div>
        <div><label style={label}>Seal number</label><input style={input} value={f.seal_number} onChange={(e) => set('seal_number', e.target.value)} /></div>
        <div><label style={label}>Fat %</label><input style={input} type="number" min="0" max="15" step="0.01" value={f.sent_fat_pct} onChange={(e) => set('sent_fat_pct', e.target.value)} /></div>
        <div><label style={label}>SNF %</label><input style={input} type="number" min="0" max="15" step="0.01" value={f.sent_snf_pct} onChange={(e) => set('sent_snf_pct', e.target.value)} /></div>
      </div>
      <div style={{ marginTop: 12 }}><label style={label}>Remarks</label><input style={input} value={f.remarks} onChange={(e) => set('remarks', e.target.value)} /></div>
      <p style={{ fontSize: '0.78rem', color: '#64748b', margin: '10px 0 0' }}>
        The other CC's own gate and QC are not entered here. Add what they report back later on the Transfers page.
      </p>
      <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
        <button type="submit" className="btn-primary" disabled={saving} style={{ width: 'auto', padding: '6px 22px' }}>{saving ? 'Saving…' : 'Save Transfer'}</button>
        <button type="button" className="btn-secondary" onClick={onClose} style={{ width: 'auto' }}>Cancel</button>
      </div>
    </form>
  );
}
