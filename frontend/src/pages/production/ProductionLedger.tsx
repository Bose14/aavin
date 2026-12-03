import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';
import SearchSelect from '../../components/SearchSelect';
import { toOptions } from '../../lib/searchOptions';

interface Product { id: number; code: string; name: string; unit: string }
interface Head { id: number; kind: 'receipt' | 'disposal'; name: string; source: string | null }
interface Day { date: string; ob: number; values: Record<string, number>; total_receipts: number; total_disposals: number; cb: number }
interface Ledger { product: Product; heads: Head[]; opening: { as_of: string; qty: number } | null; days: Day[] }

const fmt = (v: number | null | undefined, dp = 0) => (v == null ? '' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: 3 }));
const cell = { padding: '3px 6px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' as const, textAlign: 'right' as const };
const head = { ...cell, fontWeight: 600, background: 'var(--surface-2, #f1f5f9)', whiteSpace: 'normal' as const, minWidth: 80, verticalAlign: 'bottom' as const };

export default function ProductionLedger() {
  const today = getLocalTodayIso();
  const [products, setProducts] = useState<Product[]>([]);
  const [productId, setProductId] = useState<number | null>(null);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [edits, setEdits] = useState<Record<string, Record<number, string>>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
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
      setEdits({});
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

  const setCell = (date: string, id: number, v: string) =>
    setEdits((e) => ({ ...e, [date]: { ...(e[date] ?? {}), [id]: v } }));

  const saveDay = async (day: Day) => {
    const typed = edits[day.date];
    if (!typed || productId == null) return;
    setSaving(day.date);
    setError('');
    try {
      await api.put(`/production/ledger/${productId}/entries`, { date: day.date, values: typed });
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save this day.'));
    } finally {
      setSaving('');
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
  const cellVal = (d: Day, h: Head) => edits[d.date]?.[h.id] ?? (d.values[h.id] != null ? String(d.values[h.id]) : '');

  const renderHead = (h: Head, d: Day) => (
    <td key={h.id} style={cell}>
      {h.source ? <span title="Filled in automatically from the acknowledged milk (Milk ACK), not the invoice quantity">{fmt(d.values[h.id])}</span> : (
        <input
          value={cellVal(d, h)} inputMode="decimal" aria-label={`${h.name} ${d.date}`}
          onChange={(e) => setCell(d.date, h.id, e.target.value)}
          style={{ width: 80, textAlign: 'right', padding: '2px 4px', fontSize: '0.8rem', border: '1px solid #e2e8f0', borderRadius: 3 }}
        />
      )}
    </td>
  );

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
    const rows = ledger.days.map((d) => [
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
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', fontSize: '0.85rem' }}>
            <thead>
              <tr>
                <th style={{ ...head, textAlign: 'left' }}>Date</th>
                <th style={head}>O/B</th>
                {receipts.map((h) => <th key={h.id} style={head}>{h.name}</th>)}
                <th style={head}>Total receipts</th>
                {disposals.map((h) => <th key={h.id} style={head}>{h.name}</th>)}
                <th style={head}>Total disposals</th>
                <th style={head}>C/B</th>
                <th style={head} />
              </tr>
            </thead>
            <tbody>
              {ledger.days.map((d) => (
                <tr key={d.date}>
                  <td style={{ ...cell, textAlign: 'left' }}>{`${d.date.slice(8, 10)}/${d.date.slice(5, 7)}`}</td>
                  <td style={cell}>{fmt(d.ob)}</td>
                  {receipts.map((h) => renderHead(h, d))}
                  <td style={{ ...cell, fontWeight: 600 }}>{fmt(d.total_receipts)}</td>
                  {disposals.map((h) => renderHead(h, d))}
                  <td style={{ ...cell, fontWeight: 600 }}>{fmt(d.total_disposals)}</td>
                  <td style={{ ...cell, fontWeight: 700, color: d.cb < 0 ? 'var(--danger)' : undefined }}>{fmt(d.cb)}</td>
                  <td style={cell}>
                    {edits[d.date] && (
                      <button type="button" className="rp-pdf" disabled={saving === d.date} onClick={() => void saveDay(d)}>
                        {saving === d.date ? 'Saving…' : 'Save'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
