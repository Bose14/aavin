import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, ddmmyyyy } from '../../lib/format';
import { ConfirmDialog, ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import ReceiptEntryModal from '../../components/ReceiptEntryModal';
import { useTranslation } from '../../context/LanguageContext';
import type { SavedDispatch } from '../../components/CcToCcForm';
import { milkModeLabel } from '../../lib/milkMode';

interface Variance { qty_diff: number; qty_diff_pct: number | null; fat_kg_diff: number | null; snf_kg_diff: number | null }
type Transfer = SavedDispatch & {
  status: 'in_transit' | 'received' | 'rejected';
  received_at: string | null; received_qty: number | null; received_fat_pct: number | null; received_snf_pct: number | null;
  received_gross_kg: number | null; received_tare_kg: number | null; received_ref: string | null;
  product_name: string; unit: string; destination_code: string; destination_name: string; variance: Variance | null;
};

const n = (v: number | null | undefined, dp = 0) => (v == null ? '—' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: 3 }));
const input = { height: 32, padding: '2px 8px', fontSize: '0.85rem', borderRadius: 4, border: '1px solid #cbd5e1', width: '100%', boxSizing: 'border-box' as const };
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000);
  return d.toISOString().slice(0, 16);
};
const fromLocalInput = (v: string) => (v ? new Date(`${v}:00+05:30`).toISOString() : '');

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="rf-field">{label}{children}</label>;
}

/** 'dispatch': what we sent to another dairy. 'ack': what the other dairy reports back (the acknowledgement). */
export default function AdminTransfers({ view = 'dispatch' }: { view?: 'dispatch' | 'ack' }) {
  const isAck = view === 'ack';
  const [showDispatchForm, setShowDispatchForm] = useState(false);
  const today = getLocalTodayIso();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState<Transfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Transfer | null>(null);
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

  const setR = (k: string, v: string) => setReceipt((r) => (r ? { ...r, v: { ...r.v, [k]: v } } : r));

  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const statusLabel = (t: Transfer) => (t.status === 'in_transit' ? (ta ? 'பயணத்தில்' : 'In transit') : t.status === 'received' ? (ta ? 'பெறப்பட்டது' : 'Received') : (ta ? 'நிராகரிக்கப்பட்டது' : 'Rejected'));
  const columns: DataColumn<Transfer>[] = [
    { key: 'date', header: ta ? 'தேதி' : 'Date', render: (t) => ddmmyyyy(t.transfer_date), sortValue: (t) => t.transfer_date, searchValue: (t) => `${t.product_name} ${t.destination_name} ${t.destination_code} ${t.vehicle_number} ${t.dc_number ?? ''}` },
    { key: 'product', header: ta ? 'பொருள்' : 'Product', render: (t) => t.product_name, sortValue: (t) => t.product_name },
    { key: 'to', header: ta ? 'சேருமிடம்' : 'To', render: (t) => t.destination_name || t.destination_code, sortValue: (t) => t.destination_name },
    { key: 'vehicle', header: ta ? 'வாகனம்' : 'Vehicle', render: (t) => t.vehicle_number, sortValue: (t) => t.vehicle_number },
    { key: 'dc', header: ta ? 'DC எண்' : 'DC no', render: (t) => t.dc_number ?? '' },
    { key: 'mode', header: ta ? 'பால் பயன்பாடு' : 'Mode of milk', render: (t) => milkModeLabel(t.milk_mode) },
    { key: 'sent', header: ta ? 'அனுப்பியது' : 'Sent', align: 'right', render: (t) => `${n(t.sent_qty)} ${t.unit}`, sortValue: (t) => t.sent_qty },
    { key: 'fat', header: ta ? 'கொழுப்பு %' : 'Fat %', align: 'right', render: (t) => n(t.sent_fat_pct, 2) },
    { key: 'snf', header: 'SNF %', align: 'right', render: (t) => n(t.sent_snf_pct, 2) },
    { key: 'status', header: ta ? 'நிலை' : 'Status', render: (t) => <StatusBadge tone={t.status === 'received' ? 'green' : t.status === 'rejected' ? 'red' : 'amber'}>{statusLabel(t)}</StatusBadge>, sortValue: (t) => t.status },
    ...(isAck ? [
      { key: 'received', header: ta ? 'பெறப்பட்டது' : 'Received', align: 'right' as const, render: (t: Transfer) => (t.received_qty == null ? '—' : `${n(t.received_qty)} ${t.unit}`) },
      {
        key: 'diff', header: ta ? 'வித்தியாசம்' : 'Difference', align: 'right' as const,
        render: (t: Transfer) => (
          <span style={{ color: t.variance && t.variance.qty_diff > 0 ? 'var(--danger)' : undefined }}>
            {t.variance ? `${n(t.variance.qty_diff)}${t.variance.qty_diff_pct != null ? ` (${n(t.variance.qty_diff_pct, 2)}%)` : ''}` : '—'}
          </span>
        ),
      },
    ] : []),
    {
      key: 'actions', header: '', render: (t) => (
        <span style={{ display: 'flex', gap: 6 }}>
          {isAck ? (
            <>
              <button type="button" className="btn-secondary" onClick={() => openReceipt(t)}>{t.status === 'in_transit' ? (ta ? 'ஒப்புதல் பதிவு' : 'Record acknowledgement') : (ta ? 'ஒப்புதல் திருத்து' : 'Edit acknowledgement')}</button>
              {t.status !== 'in_transit' && <button type="button" className="btn-secondary" onClick={() => void undoReceipt(t)}>{ta ? 'ரத்து' : 'Undo'}</button>}
            </>
          ) : (
            <>
              <button type="button" className="btn-secondary" onClick={() => setEditing(t)}>{ta ? 'திருத்து' : 'Edit / Modify'}</button>
              <button type="button" className="btn-secondary" onClick={() => setDeleting(t)}>{ta ? 'நீக்கு' : 'Delete'}</button>
            </>
          )}
        </span>
      ),
    },
  ];
  return (
    <Page>
      <PageHeader
        title={isAck ? (ta ? 'பிற பண்ணைக்கு மாற்றம்: ஒப்புதல்' : 'Transfer to Other Dairy: Acknowledgement') : (ta ? 'பிற பண்ணைக்கு மாற்றம்: பண்ணை முதல் மெட்ரோ / யூனியன் அனுப்புதல்' : 'Transfer to Other Dairy: Dairy to Metro / Union Dispatch')}
        subtitle={isAck ? (ta ? 'ஒவ்வொரு அனுப்புதலுக்கும் பிற பண்ணை தெரிவிக்கும் விவரங்களைப் பதிவு செய்க: பெறப்பட்ட அளவு, கொழுப்பு, SNF.' : 'Record what the other dairy reports back for each dispatch: quantity received, fat, SNF and their reference.') : (ta ? 'நமது பண்ணையிலிருந்து பிற பண்ணைக்கு அனுப்பப்பட்ட பால் மற்றும் பொருட்கள்.' : 'Milk and products sent from our dairy to another dairy. The other dairy\'s acknowledgement is recorded under Acknowledgement.')}
      />
      <div className="rf-bar">
        <Field label={ta ? 'மாதம்' : 'Month'}><input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ ...input, width: 150 }} /></Field>
        <Field label={ta ? 'நிலை' : 'Status'}>
          <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ ...input, width: 150 }}>
            <option value="">{ta ? 'அனைத்தும்' : 'All'}</option><option value="in_transit">{ta ? 'பயணத்தில்' : 'In transit'}</option><option value="received">{ta ? 'பெறப்பட்டது' : 'Received'}</option><option value="rejected">{ta ? 'நிராகரிக்கப்பட்டது' : 'Rejected'}</option>
          </select>
        </Field>
        {!isAck && <button type="button" className="btn-primary" style={{ width: 'auto' }} onClick={() => setShowDispatchForm(true)}>+ {ta ? 'பண்ணை முதல் மெட்ரோ / யூனியன் அனுப்புதல் படிவம்' : 'Dairy to Metro / Union Dispatch Form'}</button>}
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {showDispatchForm && (
        <ReceiptEntryModal mode="cc" onClose={() => setShowDispatchForm(false)} onSuccess={() => { void load(); }} />
      )}
      <DataTable
        loading={loading}
        rows={rows}
        columns={columns}
        getRowKey={(t) => String(t.id)}
        searchPlaceholder={ta ? 'தேடு: தயாரிப்பு, சேருமிடம், வாகனம், DC' : 'Search product, destination, vehicle or DC'}
        emptyMessage={ta ? 'இந்த காலத்தில் மாற்றங்கள் இல்லை.' : 'No transfers in this period.'}
      />

      {editing && <ReceiptEntryModal mode="cc" editTransfer={editing} onClose={() => setEditing(null)} onSuccess={() => { void load(); }} />}

      {receipt && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: 640, width: '95%', maxHeight: '90vh', overflowY: 'auto' }}>
            <h3 className="modal-title">Receipt reported by {receipt.t.destination_name || receipt.t.destination_code}</h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0 0 10px' }}>
              We sent {n(receipt.t.sent_qty)} {receipt.t.unit} of {receipt.t.product_name} on {ddmmyyyy(receipt.t.transfer_date)} (vehicle {receipt.t.vehicle_number}).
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
        message={deleting ? `${n(deleting.sent_qty)} ${deleting.unit} of ${deleting.product_name} sent to ${deleting.destination_name || deleting.destination_code} on ${ddmmyyyy(deleting.transfer_date)} will be removed and added back to the product's stock.` : ''}
        confirmLabel="Delete"
        danger
        loading={saving}
        onConfirm={() => void remove()}
        onCancel={() => setDeleting(null)}
      />
    </Page>
  );
}
