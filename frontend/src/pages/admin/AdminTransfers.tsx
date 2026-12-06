import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso } from '../../lib/format';
import { ConfirmDialog, ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';
import SearchSelect from '../../components/SearchSelect';
import { toOptions } from '../../lib/searchOptions';
import ReceiptEntryModal from '../../components/ReceiptEntryModal';
import { useTranslation } from '../../context/LanguageContext';

interface Product { id: number; code: string; name: string; unit: string }
interface Destination { id: string; code: string; name: string }
interface Variance { qty_diff: number; qty_diff_pct: number | null; fat_kg_diff: number | null; snf_kg_diff: number | null }
interface Transfer {
  id: number; product_id: number; destination_id: number; transfer_date: string; sent_at: string | null;
  vehicle_number: string; driver_name: string | null; driver_phone: string | null; dc_number: string | null; seal_number: string | null;
  sent_qty: number; sent_fat_pct: number | null; sent_snf_pct: number | null;
  status: 'in_transit' | 'received' | 'rejected';
  received_at: string | null; received_qty: number | null; received_fat_pct: number | null; received_snf_pct: number | null;
  received_gross_kg: number | null; received_tare_kg: number | null; received_ref: string | null; remarks: string | null;
  product_name: string; unit: string; destination_code: string; destination_name: string; variance: Variance | null;
  /** compartments of a transfer typed from a despatch note (the totals come from them) */
  cells?: unknown[] | null;
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const n = (v: number | null | undefined, dp = 0) => (v == null ? '—' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: 3 }));
const cell = { padding: '4px 8px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' as const };
const input = { height: 32, padding: '2px 8px', fontSize: '0.85rem', borderRadius: 4, border: '1px solid #cbd5e1', width: '100%', boxSizing: 'border-box' as const };
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000);
  return d.toISOString().slice(0, 16);
};
const fromLocalInput = (v: string) => (v ? new Date(`${v}:00+05:30`).toISOString() : '');

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>{label}{children}</label>;
}

/** 'dispatch': what we sent to another dairy. 'ack': what the other dairy reports back (the acknowledgement). */
export default function AdminTransfers({ view = 'dispatch' }: { view?: 'dispatch' | 'ack' }) {
  const isAck = view === 'ack';
  const [showDispatchForm, setShowDispatchForm] = useState(false);
  const today = getLocalTodayIso();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState<Transfer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [receipt, setReceipt] = useState<{ t: Transfer; v: Record<string, string> } | null>(null);
  const [deleting, setDeleting] = useState<Transfer | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const range = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
  }, [month]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get<Transfer[]>('/transfers', { params: { ...range, ...(status ? { status } : {}) } });
      setRows(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the transfers.'));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [range, status]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    api.get<{ products: Product[]; destinations: Destination[] }>('/transfers/options')
      .then((r) => { setProducts(r.data.products); setDestinations(r.data.destinations); })
      .catch((err) => setError(getApiErrorMessage(err, 'Could not load products and destinations.')));
  }, []);

  const openEdit = (t: Transfer) => {
    setEditingId(t.id);
    setFormError('');
    setForm({
      product_id: String(t.product_id), destination_id: String(t.destination_id), transfer_date: t.transfer_date, sent_at: toLocalInput(t.sent_at),
      vehicle_number: t.vehicle_number, driver_name: t.driver_name ?? '', driver_phone: t.driver_phone ?? '', dc_number: t.dc_number ?? '', seal_number: t.seal_number ?? '',
      sent_qty: String(t.sent_qty), sent_fat_pct: t.sent_fat_pct == null ? '' : String(t.sent_fat_pct), sent_snf_pct: t.sent_snf_pct == null ? '' : String(t.sent_snf_pct), remarks: t.remarks ?? '',
    });
  };
  const save = async () => {
    if (!form) return;
    setSaving(true);
    setFormError('');
    try {
      const body = { ...form, sent_at: fromLocalInput(form.sent_at) };
      if (editingId) await api.put(`/transfers/${editingId}`, body); else await api.post('/transfers', body);
      setForm(null);
      await load();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Could not save the transfer.'));
    } finally {
      setSaving(false);
    }
  };

  const openReceipt = (t: Transfer) => {
    setFormError('');
    setReceipt({
      t, v: {
        status: t.status === 'rejected' ? 'rejected' : 'received', received_at: toLocalInput(t.received_at ?? new Date().toISOString()),
        received_qty: t.received_qty == null ? '' : String(t.received_qty), received_fat_pct: t.received_fat_pct == null ? '' : String(t.received_fat_pct),
        received_snf_pct: t.received_snf_pct == null ? '' : String(t.received_snf_pct), received_gross_kg: t.received_gross_kg == null ? '' : String(t.received_gross_kg),
        received_tare_kg: t.received_tare_kg == null ? '' : String(t.received_tare_kg), received_ref: t.received_ref ?? '', remarks: t.remarks ?? '',
      },
    });
  };
  const saveReceipt = async () => {
    if (!receipt) return;
    setSaving(true);
    setFormError('');
    try {
      await api.post(`/transfers/${receipt.t.id}/receipt`, { ...receipt.v, received_at: fromLocalInput(receipt.v.received_at) });
      setReceipt(null);
      await load();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Could not save the receipt.'));
    } finally {
      setSaving(false);
    }
  };
  const undoReceipt = async (t: Transfer) => {
    try { await api.delete(`/transfers/${t.id}/receipt`); await load(); } catch (err) { setError(getApiErrorMessage(err, 'Could not undo the receipt.')); }
  };
  const remove = async () => {
    if (!deleting) return;
    setSaving(true);
    try { await api.delete(`/transfers/${deleting.id}`); setDeleting(null); await load(); } catch (err) { setError(getApiErrorMessage(err, 'Could not delete the transfer.')); setDeleting(null); } finally { setSaving(false); }
  };

  const lockedTotals = !!(editingId && rows.find((r) => r.id === editingId)?.cells?.length);
  const set = (k: string, v: string) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const setR = (k: string, v: string) => setReceipt((r) => (r ? { ...r, v: { ...r.v, [k]: v } } : r));
  const pUnit = products.find((p) => String(p.id) === form?.product_id)?.unit ?? '';

  const { lang } = useTranslation();
  const ta = lang === 'ta';
  return (
    <Page>
      <PageHeader
        title={isAck ? (ta ? 'பிற பண்ணைக்கு மாற்றம்: ஒப்புதல்' : 'Transfer to Other Dairy: Acknowledgement') : (ta ? 'பிற பண்ணைக்கு மாற்றம்: பண்ணை முதல் பண்ணை அனுப்புதல்' : 'Transfer to Other Dairy: Dairy to Dairy Dispatch')}
        subtitle={isAck ? (ta ? 'ஒவ்வொரு அனுப்புதலுக்கும் பிற பண்ணை தெரிவிக்கும் விவரங்களைப் பதிவு செய்க: பெறப்பட்ட அளவு, கொழுப்பு, SNF.' : 'Record what the other dairy reports back for each dispatch: quantity received, fat, SNF and their reference.') : (ta ? 'நமது பண்ணையிலிருந்து பிற பண்ணைக்கு அனுப்பப்பட்ட பால் மற்றும் பொருட்கள்.' : 'Milk and products sent from our dairy to another dairy. The other dairy\'s acknowledgement is recorded under Acknowledgement.')}
      />
      <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', margin: '12px 0' }}>
        <Field label={ta ? 'மாதம்' : 'Month'}><input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ ...input, width: 150 }} /></Field>
        <Field label={ta ? 'நிலை' : 'Status'}>
          <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ ...input, width: 150 }}>
            <option value="">{ta ? 'அனைத்தும்' : 'All'}</option><option value="in_transit">{ta ? 'பயணத்தில்' : 'In transit'}</option><option value="received">{ta ? 'பெறப்பட்டது' : 'Received'}</option><option value="rejected">{ta ? 'நிராகரிக்கப்பட்டது' : 'Rejected'}</option>
          </select>
        </Field>
        {!isAck && <button type="button" className="btn-primary" style={{ width: 'auto' }} onClick={() => setShowDispatchForm(true)}>+ {ta ? 'பண்ணை முதல் பண்ணை அனுப்புதல் படிவம்' : 'Dairy to Dairy Dispatch Form'}</button>}
      </div>
      {destinations.length === 0 && !loading && <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{ta ? 'இந்த பிரிவுக்கு இன்னும் சேருமிடப் பண்ணைகள் அமைக்கப்படவில்லை.' : 'No destination dairies are set up for this unit yet.'}</p>}
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {showDispatchForm && (
        <ReceiptEntryModal mode="cc" onClose={() => setShowDispatchForm(false)} onSuccess={() => { void load(); }} />
      )}
      {loading ? (
        <PageLoader />
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', fontSize: '0.85rem', minWidth: 1100 }}>
            <thead>
              <tr>{(ta ? ['தேதி', 'பொருள்', 'சேருமிடம்', 'வாகனம்', 'DC எண்', 'அனுப்பியது', 'கொழுப்பு %', 'SNF %', 'நிலை', ...(isAck ? ['பெறப்பட்டது', 'வித்தியாசம்'] : []), ''] : ['Date', 'Product', 'To', 'Vehicle', 'DC no', 'Sent', 'Fat %', 'SNF %', 'Status', ...(isAck ? ['Received', 'Difference'] : []), '']).map((h) => (
                <th key={h} style={{ ...cell, textAlign: 'left', fontWeight: 600, background: 'var(--surface-2, #f1f5f9)' }}>{h}</th>))}</tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={isAck ? 12 : 10} style={{ ...cell, color: 'var(--text-muted)' }}>{ta ? 'இந்த காலத்தில் மாற்றங்கள் இல்லை.' : 'No transfers in this period.'}</td></tr>}
              {rows.map((t) => (
                <tr key={t.id}>
                  <td style={cell}>{ddmm(t.transfer_date)}</td>
                  <td style={cell}>{t.product_name}</td>
                  <td style={cell}>{t.destination_name || t.destination_code}</td>
                  <td style={cell}>{t.vehicle_number}</td>
                  <td style={cell}>{t.dc_number ?? ''}</td>
                  <td style={{ ...cell, textAlign: 'right' }}>{n(t.sent_qty)} {t.unit}</td>
                  <td style={{ ...cell, textAlign: 'right' }}>{n(t.sent_fat_pct, 2)}</td>
                  <td style={{ ...cell, textAlign: 'right' }}>{n(t.sent_snf_pct, 2)}</td>
                  <td style={cell}><StatusBadge tone={t.status === 'received' ? 'green' : t.status === 'rejected' ? 'red' : 'amber'}>{t.status === 'in_transit' ? (ta ? 'பயணத்தில்' : 'In transit') : t.status === 'received' ? (ta ? 'பெறப்பட்டது' : 'Received') : (ta ? 'நிராகரிக்கப்பட்டது' : 'Rejected')}</StatusBadge></td>
                  {isAck && <td style={{ ...cell, textAlign: 'right' }}>{t.received_qty == null ? '—' : `${n(t.received_qty)} ${t.unit}`}</td>}
                  {isAck && (
                    <td style={{ ...cell, textAlign: 'right', color: t.variance && t.variance.qty_diff > 0 ? 'var(--danger)' : undefined }}>
                      {t.variance ? `${n(t.variance.qty_diff)}${t.variance.qty_diff_pct != null ? ` (${n(t.variance.qty_diff_pct, 2)}%)` : ''}` : '—'}
                    </td>
                  )}
                  <td style={{ ...cell, display: 'flex', gap: 6 }}>
                    {isAck ? (
                      <>
                        <button type="button" className="btn-secondary" onClick={() => openReceipt(t)}>{t.status === 'in_transit' ? (ta ? 'ஒப்புதல் பதிவு' : 'Record acknowledgement') : (ta ? 'ஒப்புதல் திருத்து' : 'Edit acknowledgement')}</button>
                        {t.status !== 'in_transit' && <button type="button" className="btn-secondary" onClick={() => void undoReceipt(t)}>{ta ? 'ரத்து' : 'Undo'}</button>}
                      </>
                    ) : (
                      <>
                        <button type="button" className="btn-secondary" onClick={() => openEdit(t)}>{ta ? 'திருத்து' : 'Edit'}</button>
                        <button type="button" className="btn-secondary" onClick={() => setDeleting(t)}>{ta ? 'நீக்கு' : 'Delete'}</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {form && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: 640, width: '95%', maxHeight: '90vh', overflowY: 'auto' }}>
            <h3 className="modal-title">{editingId ? 'Edit transfer' : 'New transfer'}</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label="Product"><SearchSelect value={String(form.product_id)} onChange={(v) => set('product_id', v)} options={toOptions(products, (p) => String(p.id), (p) => `${p.name} (${p.unit})`)} /></Field>
              <Field label="Destination dairy"><SearchSelect value={String(form.destination_id)} onChange={(v) => set('destination_id', v)} options={toOptions(destinations, (d) => String(d.id), (d) => `${d.name} (${d.code})`)} /></Field>
              <Field label="Transfer date"><input type="date" value={form.transfer_date} onChange={(e) => set('transfer_date', e.target.value)} style={input} /></Field>
              <Field label="Dispatched at"><input type="datetime-local" value={form.sent_at} onChange={(e) => set('sent_at', e.target.value)} style={input} /></Field>
              <Field label="Vehicle number"><input value={form.vehicle_number} onChange={(e) => set('vehicle_number', e.target.value)} style={input} /></Field>
              <Field label="DC / challan no"><input value={form.dc_number} onChange={(e) => set('dc_number', e.target.value)} style={input} /></Field>
              <Field label="Driver"><input value={form.driver_name} onChange={(e) => set('driver_name', e.target.value)} style={input} /></Field>
              <Field label="Driver phone"><input value={form.driver_phone} onChange={(e) => set('driver_phone', e.target.value)} style={input} /></Field>
              <Field label={`Quantity sent (${pUnit})`}><input inputMode="decimal" value={form.sent_qty} disabled={lockedTotals} onChange={(e) => set('sent_qty', e.target.value)} style={input} /></Field>
              <Field label="Seal number"><input value={form.seal_number} onChange={(e) => set('seal_number', e.target.value)} style={input} /></Field>
              <Field label="Fat %"><input inputMode="decimal" value={form.sent_fat_pct} disabled={lockedTotals} onChange={(e) => set('sent_fat_pct', e.target.value)} style={input} /></Field>
              <Field label="SNF %"><input inputMode="decimal" value={form.sent_snf_pct} disabled={lockedTotals} onChange={(e) => set('sent_snf_pct', e.target.value)} style={input} /></Field>
            </div>
            {lockedTotals && <p style={{ margin: '8px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>The quantity, fat and SNF come from the compartments typed on the despatch note, so they cannot be changed here.</p>}
            <div style={{ marginTop: 10 }}><Field label="Remarks"><input value={form.remarks} onChange={(e) => set('remarks', e.target.value)} style={input} /></Field></div>
            {formError && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{formError}</p>}
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setForm(null)} disabled={saving}>Cancel</button>
              <button type="button" className="btn-primary" style={{ width: 'auto' }} onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}

      {receipt && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: 640, width: '95%', maxHeight: '90vh', overflowY: 'auto' }}>
            <h3 className="modal-title">Receipt reported by {receipt.t.destination_name || receipt.t.destination_code}</h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0 0 10px' }}>
              We sent {n(receipt.t.sent_qty)} {receipt.t.unit} of {receipt.t.product_name} on {ddmm(receipt.t.transfer_date)} (vehicle {receipt.t.vehicle_number}).
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label="Outcome"><select value={receipt.v.status} onChange={(e) => setR('status', e.target.value)} style={input}><option value="received">Accepted</option><option value="rejected">Rejected</option></select></Field>
              <Field label="Received at"><input type="datetime-local" value={receipt.v.received_at} onChange={(e) => setR('received_at', e.target.value)} style={input} /></Field>
              <Field label={`Quantity received (${receipt.t.unit})`}><input inputMode="decimal" value={receipt.v.received_qty} onChange={(e) => setR('received_qty', e.target.value)} style={input} /></Field>
              <Field label="Their reference / challan no"><input value={receipt.v.received_ref} onChange={(e) => setR('received_ref', e.target.value)} style={input} /></Field>
              <Field label="Fat % (their QC)"><input inputMode="decimal" value={receipt.v.received_fat_pct} onChange={(e) => setR('received_fat_pct', e.target.value)} style={input} /></Field>
              <Field label="SNF % (their QC)"><input inputMode="decimal" value={receipt.v.received_snf_pct} onChange={(e) => setR('received_snf_pct', e.target.value)} style={input} /></Field>
              <Field label="Gross weight (kg)"><input inputMode="decimal" value={receipt.v.received_gross_kg} onChange={(e) => setR('received_gross_kg', e.target.value)} style={input} /></Field>
              <Field label="Tare weight (kg)"><input inputMode="decimal" value={receipt.v.received_tare_kg} onChange={(e) => setR('received_tare_kg', e.target.value)} style={input} /></Field>
            </div>
            <div style={{ marginTop: 10 }}><Field label="Remarks"><input value={receipt.v.remarks} onChange={(e) => setR('remarks', e.target.value)} style={input} /></Field></div>
            {formError && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{formError}</p>}
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setReceipt(null)} disabled={saving}>Cancel</button>
              <button type="button" className="btn-primary" style={{ width: 'auto' }} onClick={() => void saveReceipt()} disabled={saving}>{saving ? 'Saving…' : 'Save receipt'}</button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete this transfer?"
        message={deleting ? `${n(deleting.sent_qty)} ${deleting.unit} of ${deleting.product_name} sent to ${deleting.destination_name || deleting.destination_code} on ${ddmm(deleting.transfer_date)} will be removed and added back to the product's stock.` : ''}
        confirmLabel="Delete"
        danger
        loading={saving}
        onConfirm={() => void remove()}
        onCancel={() => setDeleting(null)}
      />
    </Page>
  );
}
