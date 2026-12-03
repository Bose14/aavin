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
interface Head { id: number; kind: 'receipt' | 'disposal'; name: string; source: string | null }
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
  const [formDate, setFormDate] = useState<string | null>(null); // the day being added or edited
  const [formValues, setFormValues] = useState<Record<number, string>>({});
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

  useEffect(() => {
    api.get<Product[]>('/production/products')
      .then((r) => { setProducts(r.data); if (r.data[0]) setProductId(r.data[0].id); else setLoading(false); })
      .catch((err) => { setError(getApiErrorMessage(err, 'Could not load products.')); setLoading(false); });
  }, []);

  const load = useCallback(async () => {
    if (productId == null) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.get<Ledger>(`/production/ledger/${productId}`, { params: range });
      setLedger(res.data);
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

  const openForm = (date: string) => {
    const day = ledger?.days.find((d) => d.date === date);
    const v: Record<number, string> = {};
    for (const h of ledger?.heads ?? []) {
      const q = day?.values[h.id];
      if (!h.source && q != null && q !== 0) v[h.id] = String(q);
    }
    setFormValues(v);
    setFormDate(date);
  };

  const saveForm = async () => {
    if (formDate == null || productId == null) return;
    setSaving(true);
    setError('');
    try {
      await api.put(`/production/ledger/${productId}/entries`, { date: formDate, values: formValues });
      setFormDate(null);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save this day.'));
    } finally {
      setSaving(false);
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
    { key: 'edit', header: '', align: 'right', render: (d) => <button type="button" className="btn-secondary" onClick={() => openForm(d.date)}>Edit</button> },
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
            onEmptyAction={() => openForm(formDefaultDate)}
            filterActions={<button type="button" className="btn-primary" style={{ width: 'auto', padding: '6px 16px' }} onClick={() => openForm(formDefaultDate)}>+ Add entry</button>}
          />
        </>
      )}

      {formDate != null && ledger && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setFormDate(null)}>
          <div className="modal-card" style={{ maxWidth: 720 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">{ledger.product.name}: entry for {ddmmyyyy(formDate)}</div>
            <label style={{ ...labelStyle, maxWidth: 220, marginBottom: 12 }}>
              Date
              <input type="date" value={formDate} min={range.from} max={today < range.to ? today : range.to}
                onChange={(e) => e.target.value && openForm(e.target.value)} style={input} />
            </label>
            {([['Receipts', receipts], ['Used / sold / disposals', disposals]] as const).map(([title, heads]) => (
              <div key={title} style={{ marginBottom: 12 }}>
                <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: 6 }}>{title} ({unit})</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
                  {heads.map((h) => {
                    const auto = ledger.days.find((d) => d.date === formDate)?.values[h.id];
                    return (
                      <label key={h.id} style={labelStyle}>
                        {h.name}{h.source ? ' (automatic)' : ''}
                        {h.source ? (
                          <input readOnly value={fmt(auto, 3)} style={{ ...input, background: '#f1f5f9' }} />
                        ) : (
                          <input value={formValues[h.id] ?? ''} inputMode="decimal"
                            onChange={(e) => setFormValues((v) => ({ ...v, [h.id]: e.target.value }))} style={input} />
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setFormDate(null)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={saving} onClick={() => void saveForm()}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}
    </Page>
  );
}
