import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { StatCard } from '../../components/StatCard';
import SearchSelect from '../../components/SearchSelect';
import { toOptions } from '../../lib/searchOptions';

interface Product { id: number; code: string; name: string; unit: string }
interface Head { id: number; kind: 'receipt' | 'disposal'; name: string; source: string | null; code: string }
interface MType { code: string; direction: 'in' | 'out'; label: string; needs_party: boolean; needs_remark: boolean }
interface Party { id: number; name: string; kind: string; is_active: boolean }
interface Line {
  id: number; entry_date: string; type_code: string; qty: number; party_id: number | null; party_name: string | null;
  account: string | null; reference: string | null; remark: string | null; status: 'active' | 'void'; void_reason: string | null;
  created_by_name: string | null;
}
interface LineForm { id: number | null; date: string; type_code: string; qty: string; party_id: string; account: string; reference: string; remark: string; reason: string }
interface AuditRow { id: number; line_id: number | null; action: string; reason: string | null; user_name: string | null; at: string; old_values: Record<string, unknown> | null; new_values: Record<string, unknown> | null }
const PARTY_KINDS = [['union', 'Union'], ['dairy', 'Dairy'], ['customer', 'Customer'], ['godown', 'Godown'], ['plant', 'Plant'], ['other', 'Other']];
const ACCOUNTS = ['TCMPF', 'SALEM', 'CUDDALORE', 'OTHER'];
const emptyForm = (date: string): LineForm => ({ id: null, date, type_code: '', qty: '', party_id: '', account: '', reference: '', remark: '', reason: '' });
interface Day { date: string; ob: number; values: Record<string, number>; total_receipts: number; total_disposals: number; cb: number }
interface Ledger { product: Product; heads: Head[]; opening: { as_of: string; qty: number } | null; days: Day[] }

const fmt = (v: number | null | undefined, dp = 0) => (v == null ? '' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: 3 }));
const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const labelStyle = { display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' } as const;

export default function ProductionLedger() {
  const today = getLocalTodayIso();
  const [products, setProducts] = useState<Product[]>([]);
  const [productId, setProductId] = useState<number | null>(null);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [types, setTypes] = useState<MType[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [dayOpen, setDayOpen] = useState<string | null>(null); // the day whose entries are listed
  const [form, setForm] = useState<LineForm | null>(null);
  const [cancelling, setCancelling] = useState<{ id: number; reason: string } | null>(null);
  const [newParty, setNewParty] = useState<{ name: string; kind: string } | null>(null);
  const [audit, setAudit] = useState<AuditRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [openDate, setOpenDate] = useState(`${today.slice(0, 7)}-01`);
  const [openQty, setOpenQty] = useState('');

  const range = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
  }, [month]);

  const loadParties = useCallback(async () => {
    const r = await api.get<Party[]>('/production/parties');
    setParties(r.data);
  }, []);
  useEffect(() => {
    api.get<MType[]>('/production/movement-types').then((r) => setTypes(r.data)).catch(() => undefined);
    void loadParties().catch(() => undefined);
    api.get<Product[]>('/production/products')
      .then((r) => { setProducts(r.data); if (r.data[0]) setProductId(r.data[0].id); else setLoading(false); })
      .catch((err) => { setError(getApiErrorMessage(err, 'Could not load products.')); setLoading(false); });
  }, [loadParties]);

  const load = useCallback(async () => {
    if (productId == null) return;
    setLoading(true);
    setError('');
    try {
      const [res, ln] = await Promise.all([
        api.get<Ledger>(`/production/ledger/${productId}`, { params: range }),
        api.get<Line[]>(`/production/ledger/${productId}/lines`, { params: range }),
      ]);
      setLedger(res.data);
      setLines(ln.data);
      if (res.data.opening) { setOpenDate(res.data.opening.as_of); setOpenQty(String(res.data.opening.qty)); }
      else { setOpenDate(range.from); setOpenQty(''); }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the ledger.'));
      setLedger(null);
    } finally {
      setLoading(false);
    }
  }, [productId, range]);
  useEffect(() => { void load(); }, [load]);

  const receipts = ledger?.heads.filter((h) => h.kind === 'receipt') ?? [];
  const disposals = ledger?.heads.filter((h) => h.kind === 'disposal') ?? [];
  const unit = ledger?.product.unit ?? '';

  // Only days up to today that actually have an entry (or the opening day): no empty rows for dates that have not happened.
  const shownDays = useMemo(() => {
    if (!ledger) return [] as Day[];
    const openOn = ledger.opening?.as_of;
    return ledger.days
      .filter((d) => d.date <= today && (d.total_receipts !== 0 || d.total_disposals !== 0 || d.date === openOn))
      .slice()
      .reverse();
  }, [ledger, today]);

  const summary = useMemo(() => {
    const days = (ledger?.days ?? []).filter((d) => d.date <= today);
    const last = days[days.length - 1];
    return {
      opening: days[0]?.ob ?? 0,
      receivedMonth: days.reduce((t, d) => t + d.total_receipts, 0),
      usedMonth: days.reduce((t, d) => t + d.total_disposals, 0),
      closing: last?.cb ?? 0,
      today: days.find((d) => d.date === today) ?? null,
    };
  }, [ledger, today]);

  const typeOf = (code: string) => types.find((t) => t.code === code);
  const typeLabel = (code: string) => typeOf(code)?.label ?? code;
  const dayLines = useMemo(() => lines.filter((l) => l.entry_date === dayOpen), [lines, dayOpen]);

  const openNew = (date: string) => setForm(emptyForm(date));
  const openEdit = (l: Line) => setForm({
    id: l.id, date: l.entry_date, type_code: l.type_code, qty: String(l.qty), party_id: l.party_id == null ? '' : String(l.party_id),
    account: l.account ?? '', reference: l.reference ?? '', remark: l.remark ?? '', reason: '',
  });

  const saveForm = async () => {
    if (!form || productId == null) return;
    setSaving(true);
    setError('');
    try {
      const body = { date: form.date, type_code: form.type_code, qty: form.qty, party_id: form.party_id, account: form.account, reference: form.reference, remark: form.remark };
      if (form.id == null) await api.post(`/production/ledger/${productId}/lines`, body);
      else await api.put(`/production/lines/${form.id}`, { ...body, reason: form.reason });
      setForm(null);
      setDayOpen(form.date);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save this entry.'));
    } finally {
      setSaving(false);
    }
  };

  const cancelLine = async () => {
    if (!cancelling) return;
    setSaving(true);
    setError('');
    try {
      await api.post(`/production/lines/${cancelling.id}/void`, { reason: cancelling.reason });
      setCancelling(null);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not cancel this entry.'));
    } finally {
      setSaving(false);
    }
  };

  const addParty = async () => {
    if (!newParty) return;
    setError('');
    try {
      const r = await api.post<Party>('/production/parties', newParty);
      await loadParties();
      setForm((f) => (f ? { ...f, party_id: String(r.data.id) } : f));
      setNewParty(null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not add the party.'));
    }
  };

  const showAudit = async () => {
    setError('');
    try {
      const r = await api.get<AuditRow[]>('/production/audit', { params: range });
      setAudit(r.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the change history.'));
    }
  };

  const saveOpening = async () => {
    if (productId == null) return;
    setError('');
    try {
      await api.put(`/production/ledger/${productId}/opening`, { as_of: openDate, qty: openQty });
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save the opening balance.'));
    }
  };

  const download = async () => {
    if (!ledger) return;
    try {
      await triggerBlobDownload(`/production/ledger/${ledger.product.id}/xlsx`, range, `Ledger_${ledger.product.code}_${month}.xlsx`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    }
  };

  const input = { height: 32, padding: '2px 6px', fontSize: '0.85rem', borderRadius: 4, border: '1px solid #cbd5e1' };
  const downloadPdf = () => {
    if (!ledger) return;
    const headers = [
      'Date',
      'O/B',
      ...receipts.map((h) => h.name),
      'Total receipts',
      ...disposals.map((h) => h.name),
      'Total disposals',
      'C/B',
    ];
    const rows = ledger.days.filter((d) => d.date <= today && (d.total_receipts !== 0 || d.total_disposals !== 0)).map((d) => [
      `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}`,
      fmt(d.ob),
      ...receipts.map((h) => fmt(d.values[String(h.id)] ?? 0)),
      fmt(d.total_receipts),
      ...disposals.map((h) => fmt(d.values[String(h.id)] ?? 0)),
      fmt(d.total_disposals),
      fmt(d.cb),
    ]);
    downloadTableAsPdf({
      title: `${ledger.product.name} Ledger`,
      subtitle: `Month: ${month} | Unit: ${ledger.product.unit}`,
      headers,
      rows,
      filename: `${ledger.product.code}_${month}.pdf`,
    });
  };

  const formDefaultDate = today >= range.from && today <= range.to ? today : range.to;
  const columns: DataColumn<Day>[] = [
    { key: 'date', header: 'Date', sortValue: (d) => d.date, render: (d) => ddmmyyyy(d.date) },
    { key: 'ob', header: 'Opening', align: 'right', render: (d) => fmt(d.ob, 1) },
    { key: 'in', header: 'Received', align: 'right', render: (d) => fmt(d.total_receipts, 1) },
    { key: 'out', header: 'Used / sold', align: 'right', render: (d) => fmt(d.total_disposals, 1) },
    { key: 'cb', header: 'Closing', align: 'right', render: (d) => <strong style={{ color: d.cb < 0 ? 'var(--danger)' : undefined }}>{fmt(d.cb, 1)}</strong> },
    { key: 'edit', header: '', align: 'right', render: (d) => <button type="button" className="btn-secondary" onClick={() => setDayOpen(d.date)}>Entries</button> },
  ];

  return (
    <Page>
      <PageHeader title="Product Stock Ledgers" subtitle="Daily opening balance, receipts, disposals and closing balance of each product. Each day's closing balance becomes the next day's opening balance." />
      <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', margin: '12px 0' }}>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          Product
          <SearchSelect style={{ width: 260 }} value={productId == null ? '' : String(productId)} onChange={(v) => v && setProductId(Number(v))}
            options={toOptions(products, (p) => String(p.id), (p) => `${p.name} (${p.unit})`)} />
        </label>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          Month
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} style={input} />
        </label>
        <button type="button" className="rp-pdf" disabled={!ledger} onClick={() => void download()}>Download Excel</button>
        <button type="button" className="rp-pdf" disabled={!ledger} onClick={downloadPdf}>Download PDF</button>
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap', margin: '0 0 12px', fontSize: '0.8rem' }}>
        <span style={{ color: 'var(--text-muted)' }}>Opening balance on</span>
        <input type="date" value={openDate} onChange={(e) => setOpenDate(e.target.value)} style={input} aria-label="Opening date" />
        <input value={openQty} inputMode="decimal" placeholder={unit} onChange={(e) => setOpenQty(e.target.value)} style={{ ...input, width: 110 }} aria-label="Opening quantity" />
        <button type="button" className="rp-pdf" disabled={!openQty.trim() || !openDate} onClick={() => void saveOpening()}>Save opening</button>
        {!ledger?.opening && !loading && <span style={{ color: 'var(--text-muted)' }}>Set this once to start the ledger.</span>}
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading ? (
        <PageLoader />
      ) : ledger && (
        <>
          <div className="stats-grid">
            <StatCard label="Opening balance" value={`${fmt(summary.opening, 1)} ${unit}`} sub={`Start of ${month}`} />
            {summary.today && <StatCard label="Received today" value={`${fmt(summary.today.total_receipts, 1)} ${unit}`} sub={`Used / sold today: ${fmt(summary.today.total_disposals, 1)} ${unit}`} valueTone="positive" />}
            <StatCard label="Received this month" value={`${fmt(summary.receivedMonth, 1)} ${unit}`} sub="Total receipts so far" />
            <StatCard label="Used / sold this month" value={`${fmt(summary.usedMonth, 1)} ${unit}`} sub="Total disposals so far" />
            <StatCard label="Closing balance" value={`${fmt(summary.closing, 1)} ${unit}`} sub="Stock in hand now" valueTone={summary.closing < 0 ? 'negative' : undefined} />
          </div>
          <DataTable<Day>
            rows={shownDays}
            columns={columns}
            getRowKey={(d) => d.date}
            searchable={false}
            pageSize={31}
            emptyMessage="No entries this month yet."
            emptyActionLabel="Add entry"
            onEmptyAction={() => openNew(formDefaultDate)}
            filterActions={<><button type="button" className="btn-secondary" onClick={() => void showAudit()}>Change history</button><button type="button" className="btn-primary" style={{ width: 'auto', padding: '6px 16px' }} onClick={() => openNew(formDefaultDate)}>+ Add entry</button></>}
          />
        </>
      )}

      {dayOpen != null && ledger && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setDayOpen(null)}>
          <div className="modal-card" style={{ maxWidth: 860 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">{ledger.product.name}: entries for {ddmmyyyy(dayOpen)}</div>
            {ledger.heads.filter((h) => h.source).map((h) => {
              const q = ledger.days.find((d) => d.date === dayOpen)?.values[h.id];
              return q ? <div key={h.id} style={{ fontSize: '0.85rem', marginBottom: 6 }}>{h.name}: <strong>{fmt(q, 3)} {unit}</strong> <span style={{ color: 'var(--text-muted)' }}>(automatic)</span></div> : null;
            })}
            <div className="table-scroll-container">
              <table className="data-table">
                <thead><tr><th>Type</th><th>Party</th><th>Account</th><th style={{ textAlign: 'right' }}>Qty ({unit})</th><th>Reference / remark</th><th>Entered by</th><th /></tr></thead>
                <tbody>
                  {dayLines.length === 0 && <tr><td colSpan={7} style={{ color: 'var(--text-muted)' }}>No manual entries on this day.</td></tr>}
                  {dayLines.map((l) => (
                    <tr key={l.id} style={l.status === 'void' ? { opacity: 0.55, textDecoration: 'line-through' } : undefined}>
                      <td>{typeLabel(l.type_code)}</td>
                      <td>{l.party_name ?? ''}</td>
                      <td>{l.account ?? ''}</td>
                      <td style={{ textAlign: 'right' }}>{fmt(l.qty, 3)}</td>
                      <td>{[l.reference, l.remark].filter(Boolean).join(' · ')}{l.status === 'void' && l.void_reason ? ` (cancelled: ${l.void_reason})` : ''}</td>
                      <td>{l.created_by_name ?? ''}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {l.status === 'active' && (
                          <>
                            <button type="button" className="btn-secondary" onClick={() => openEdit(l)}>Edit</button>{' '}
                            <button type="button" className="btn-secondary" onClick={() => setCancelling({ id: l.id, reason: '' })}>Cancel</button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setDayOpen(null)}>Close</button>
              <button type="button" className="btn-primary" onClick={() => openNew(dayOpen)}>+ Add entry</button>
            </div>
          </div>
        </div>
      )}

      {form && ledger && (() => {
        const t = typeOf(form.type_code);
        const set = (patch: Partial<LineForm>) => setForm((f) => (f ? { ...f, ...patch } : f));
        const ok = !!t && Number(form.qty) > 0 && (!t.needs_party || form.party_id) && (!t.needs_remark || form.remark.trim()) && (form.id == null || form.reason.trim());
        return (
          <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setForm(null)}>
            <div className="modal-card" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-title">{form.id == null ? 'Add entry' : 'Edit entry'}: {ledger.product.name}</div>
              <div style={{ display: 'grid', gap: 10 }}>
                <label style={labelStyle}>Date
                  <input type="date" value={form.date} max={today} onChange={(e) => e.target.value && set({ date: e.target.value })} style={input} />
                </label>
                <label style={labelStyle}>Type of entry
                  <SearchSelect value={form.type_code} onChange={(v) => set({ type_code: v })} placeholder="Choose…"
                    options={[
                      ...toOptions(types.filter((x) => x.direction === 'in'), (x) => x.code, (x) => `IN · ${x.label}`),
                      ...toOptions(types.filter((x) => x.direction === 'out'), (x) => x.code, (x) => `OUT · ${x.label}`),
                    ]} />
                </label>
                <label style={labelStyle}>Quantity ({unit})
                  <input value={form.qty} inputMode="decimal" onChange={(e) => set({ qty: e.target.value })} style={input} />
                </label>
                <div style={labelStyle}>
                  <span>Party{t?.needs_party ? ' (required)' : ' (optional)'}</span>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <div style={{ flex: 1 }}>
                      <SearchSelect value={form.party_id} onChange={(v) => set({ party_id: v })} placeholder="Choose…"
                        options={toOptions(parties.filter((p) => p.is_active), (p) => String(p.id), (p) => p.name)} />
                    </div>
                    <button type="button" className="btn-secondary" onClick={() => setNewParty({ name: '', kind: 'union' })}>+ New party</button>
                  </div>
                </div>
                <label style={labelStyle}>Account (optional)
                  <select value={form.account} onChange={(e) => set({ account: e.target.value })} style={input}>
                    <option value="">None</option>
                    {ACCOUNTS.map((a) => <option key={a} value={a}>{a}</option>)}
                  </select>
                </label>
                <label style={labelStyle}>Reference (invoice / DC number, optional)
                  <input value={form.reference} onChange={(e) => set({ reference: e.target.value })} style={input} maxLength={100} />
                </label>
                <label style={labelStyle}>Remark{t?.needs_remark ? ' (reason required)' : ' (optional)'}
                  <input value={form.remark} onChange={(e) => set({ remark: e.target.value })} style={input} maxLength={500} />
                </label>
                {form.id != null && (
                  <label style={labelStyle}>Reason for this change (required)
                    <input value={form.reason} onChange={(e) => set({ reason: e.target.value })} style={input} maxLength={500} />
                  </label>
                )}
              </div>
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setForm(null)}>Cancel</button>
                <button type="button" className="btn-primary" disabled={saving || !ok} onClick={() => void saveForm()}>{saving ? 'Saving…' : 'Save'}</button>
              </div>
            </div>
          </div>
        );
      })()}

      {newParty && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setNewParty(null)}>
          <div className="modal-card" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">New party</div>
            <div style={{ display: 'grid', gap: 10 }}>
              <label style={labelStyle}>Name
                <input value={newParty.name} onChange={(e) => setNewParty({ ...newParty, name: e.target.value })} style={input} maxLength={120} />
              </label>
              <label style={labelStyle}>Kind
                <select value={newParty.kind} onChange={(e) => setNewParty({ ...newParty, kind: e.target.value })} style={input}>
                  {PARTY_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setNewParty(null)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={!newParty.name.trim()} onClick={() => void addParty()}>Add party</button>
            </div>
          </div>
        </div>
      )}

      {cancelling && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setCancelling(null)}>
          <div className="modal-card" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">Cancel this entry?</div>
            <p style={{ fontSize: '0.85rem', margin: '0 0 8px' }}>The entry stays in the history but no longer counts in the stock.</p>
            <label style={labelStyle}>Reason (required)
              <input value={cancelling.reason} onChange={(e) => setCancelling({ ...cancelling, reason: e.target.value })} style={input} maxLength={500} />
            </label>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setCancelling(null)}>Keep entry</button>
              <button type="button" className="btn-primary" disabled={saving || !cancelling.reason.trim()} onClick={() => void cancelLine()}>Cancel entry</button>
            </div>
          </div>
        </div>
      )}

      {audit && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setAudit(null)}>
          <div className="modal-card" style={{ maxWidth: 900 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">Change history: {month}</div>
            <div className="table-scroll-container">
              <table className="data-table">
                <thead><tr><th>When</th><th>By</th><th>Action</th><th>Entry</th><th>Reason</th></tr></thead>
                <tbody>
                  {audit.length === 0 && <tr><td colSpan={5} style={{ color: 'var(--text-muted)' }}>No changes recorded this month.</td></tr>}
                  {audit.map((a) => {
                    const n = a.new_values ?? a.old_values;
                    return (
                      <tr key={a.id}>
                        <td>{new Date(a.at).toLocaleString('en-IN')}</td>
                        <td>{a.user_name ?? ''}</td>
                        <td>{a.action === 'create' ? 'Added' : a.action === 'edit' ? 'Edited' : 'Cancelled'}</td>
                        <td>{n ? `${ddmmyyyy(String(n.entry_date))} · ${typeLabel(String(n.type_code))} · ${fmt(Number(n.qty), 3)}${a.action === 'edit' && a.old_values ? ` (was ${fmt(Number(a.old_values.qty), 3)})` : ''}` : ''}</td>
                        <td>{a.reason ?? ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="modal-actions"><button type="button" className="btn-secondary" onClick={() => setAudit(null)}>Close</button></div>
          </div>
        </div>
      )}
    </Page>
  );
}
