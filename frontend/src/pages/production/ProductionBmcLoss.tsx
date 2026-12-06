import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { ErrorBanner } from '../../components/UiPrimitives';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';
import { useTranslation } from '../../context/LanguageContext';

interface Row {
  code: number | null; name: string; kind: string; loads: number; not_acked: number;
  inv_qty: number; inv_fat_kg: number; inv_snf_kg: number; ack_qty: number; ack_fat_kg: number; ack_snf_kg: number;
  diff_qty: number; diff_fat_kg: number; diff_snf_kg: number; diff_qty_pct: number | null; diff_fat_pct: number | null; diff_snf_pct: number | null;
}

const f = (v: number | null, dp = 0) => (v == null ? '' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
const td = { padding: '4px 8px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' as const, textAlign: 'right' as const };
const tl = { ...td, textAlign: 'left' as const };
const th = { ...td, background: '#f8fafc', fontWeight: 700, textAlign: 'center' as const };
const diffColor = (v: number | null) => (v == null || v === 0 ? undefined : v < 0 ? '#b91c1c' : '#15803d');

/** Audit formats 8 and 9: per BMC over a period, milk sent against milk acknowledged and the loss as a percentage. */
export default function ProductionBmcLoss() {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const today = getLocalTodayIso();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [data, setData] = useState<{ rows: Row[]; total: Row } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get<{ rows: Row[]; total: Row }>('/production/reports/bmc-loss', { params: { from, to } });
      setData(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the report.'));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [from, to]);
  useEffect(() => { void load(); }, [load]);

  const download = async () => {
    setBusy(true);
    setError('');
    try {
      await triggerBlobDownload('/production/reports/bmc-loss/xlsx', { from, to }, `BMC_wise_Receipt_and_Loss_${from}_to_${to}.xlsx`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    } finally {
      setBusy(false);
    }
  };
  const input = { height: 32, padding: '2px 6px', fontSize: '0.85rem', borderRadius: 4, border: '1px solid #cbd5e1' };
  const line = (r: Row, bold = false) => (
    <tr key={r.name + r.code} style={bold ? { fontWeight: 700, background: '#f1f5f9' } : undefined}>
      <td style={tl}>{r.code ?? ''}</td><td style={tl}>{r.name}</td><td style={td}>{r.loads}</td>
      <td style={{ ...td, color: r.not_acked ? '#b45309' : undefined }}>{r.not_acked || ''}</td>
      <td style={td}>{f(r.inv_qty)}</td><td style={td}>{f(r.inv_fat_kg, 1)}</td><td style={td}>{f(r.inv_snf_kg, 1)}</td>
      <td style={td}>{f(r.ack_qty)}</td><td style={td}>{f(r.ack_fat_kg, 1)}</td><td style={td}>{f(r.ack_snf_kg, 1)}</td>
      <td style={{ ...td, color: diffColor(r.diff_qty) }}>{f(r.diff_qty, 1)}</td>
      <td style={{ ...td, color: diffColor(r.diff_fat_kg) }}>{f(r.diff_fat_kg, 1)}</td>
      <td style={{ ...td, color: diffColor(r.diff_snf_kg) }}>{f(r.diff_snf_kg, 1)}</td>
      <td style={td}>{f(r.diff_qty_pct, 2)}</td><td style={td}>{f(r.diff_fat_pct, 2)}</td><td style={td}>{f(r.diff_snf_pct, 2)}</td>
    </tr>
  );

  return (
    <Page>
      <PageHeader title={ta ? 'பி.எம்.சி வாரியான வரவு & இழப்பு' : 'BMC-wise Receipt and Loss'} subtitle={ta ? 'ஒவ்வொரு பி.எம்.சி-க்கும் அனுப்பப்பட்ட பால் vs ஒப்புக்கொள்ளப்பட்ட பால் மற்றும் இழப்பு சதவீதம்.' : 'For each BMC: milk sent on its invoices against milk acknowledged, with the loss in litres, fat and SNF and as a percentage. Only acknowledged loads count towards the difference.'} />
      <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', margin: '12px 0' }}>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>{ta ? 'தொடக்கம்' : 'From'}<input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} style={input} /></label>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>{ta ? 'முடிவு' : 'To'}<input type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} style={input} /></label>
        <button type="button" className="rp-pdf" disabled={busy} onClick={() => void download()}>{busy ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'Excel பதிவிறக்கம்' : 'Download Excel')}</button>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading ? (
        <div style={{ padding: '2rem 0', display: 'flex', justifyContent: 'center' }}><LoadingSpinner size="md" label={ta ? 'ஏற்றுகிறது…' : 'Loading…'} /></div>
      ) : !data || data.rows.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>{ta ? 'இந்த காலத்தில் டேங்கர் சுமைகள் இல்லை.' : 'No tanker loads in this period.'}</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', fontSize: '0.82rem', minWidth: 1200 }}>
            <thead>
              <tr>
                <th style={th} colSpan={4}> </th><th style={th} colSpan={3}>Sent (invoice)</th><th style={th} colSpan={3}>Received (acknowledged)</th>
                <th style={th} colSpan={3}>Difference</th><th style={th} colSpan={3}>Difference %</th>
              </tr>
              <tr>
                {['Code', 'BMC / CC', 'Loads', 'Not ack.', 'Qty (L)', 'Fat kg', 'SNF kg', 'Qty (L)', 'Fat kg', 'SNF kg', 'Qty (L)', 'Fat kg', 'SNF kg', 'Qty', 'Fat', 'SNF']
                  .map((h, i) => <th key={i} style={th}>{h}</th>)}
              </tr>
            </thead>
            <tbody>{data.rows.map((r) => line(r))}{line(data.total, true)}</tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
