import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { ErrorBanner } from '../../components/UiPrimitives';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';
import { useTranslation } from '../../context/LanguageContext';

interface Row {
  date: string; shift: string; invoice_no: string; source_code: number | null; source: string; tanker: string; milk_type: string;
  inv_qty: number; inv_fat_pct: number; inv_snf_pct: number; inv_fat_kg: number; inv_snf_kg: number;
  acked: boolean;
  ack_qty: number | null; ack_fat_pct: number | null; ack_snf_pct: number | null; ack_fat_kg: number | null; ack_snf_kg: number | null;
  diff_qty: number | null; diff_fat_kg: number | null; diff_snf_kg: number | null;
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const f = (v: number | null, dp = 0) => (v == null ? '' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
const td = { padding: '4px 8px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' as const, textAlign: 'right' as const };
const tl = { ...td, textAlign: 'left' as const };
const th = { ...td, background: '#f8fafc', fontWeight: 700, textAlign: 'center' as const };
const diffColor = (v: number | null) => (v == null || v === 0 ? undefined : v < 0 ? '#b91c1c' : '#15803d');

/** DMPDD Form 1: what each BMC sent on its invoice against what the dairy acknowledged, per tanker load. */
export default function ProductionReceiptRegister() {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const today = getLocalTodayIso();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get<{ rows: Row[] }>('/production/reports/receipt-register', { params: { from, to } });
      setRows(res.data.rows);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the register.'));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [from, to]);
  useEffect(() => { void load(); }, [load]);

  const download = async () => {
    setBusy(true);
    setError('');
    try {
      await triggerBlobDownload('/production/reports/receipt-register/xlsx', { from, to }, `Milk_Receipt_Register_${from}_to_${to}.xlsx`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    } finally {
      setBusy(false);
    }
  };

  const sum = (k: 'inv_qty' | 'inv_fat_kg' | 'inv_snf_kg') => rows.reduce((s, r) => s + r[k], 0);
  const sumA = (k: 'ack_qty' | 'ack_fat_kg' | 'ack_snf_kg' | 'diff_qty' | 'diff_fat_kg' | 'diff_snf_kg') => rows.reduce((s, r) => s + (r[k] ?? 0), 0);
  const input = { height: 32, padding: '2px 6px', fontSize: '0.85rem', borderRadius: 4, border: '1px solid #cbd5e1' };

  return (
    <Page>
      <PageHeader title={ta ? 'பால் வரவு பதிவேடு (படிவம் 1)' : 'Milk Receipt Register (Form 1)'} subtitle={ta ? 'ஒவ்வொரு டேங்கர் சுமையும்: பி.எம்.சி இன்வாய்ஸ் vs பண்ணை ஒப்புதல் மற்றும் வித்தியாசம்.' : 'Each tanker load: as per the BMC invoice against as per the dairy acknowledgement, with the difference. Up to 31 days at a time.'} />
      <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', margin: '12px 0' }}>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>{ta ? 'தொடக்கம்' : 'From'}<input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} style={input} /></label>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>{ta ? 'முடிவு' : 'To'}<input type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} style={input} /></label>
        <button type="button" className="rp-pdf" disabled={busy} onClick={() => void download()}>{busy ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'Excel பதிவிறக்கம்' : 'Download Excel')}</button>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading ? (
        <div style={{ padding: '2rem 0', display: 'flex', justifyContent: 'center' }}><LoadingSpinner size="md" label={ta ? 'ஏற்றுகிறது…' : 'Loading…'} /></div>
      ) : rows.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>{ta ? 'இந்த காலத்தில் டேங்கர் சுமைகள் இல்லை.' : 'No tanker loads in this period.'}</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', fontSize: '0.82rem', minWidth: 1300 }}>
            <thead>
              <tr>
                <th style={th} colSpan={7}> </th>
                <th style={th} colSpan={5}>As per invoice</th>
                <th style={th} colSpan={5}>As per acknowledgement</th>
                <th style={th} colSpan={3}>Difference</th>
              </tr>
              <tr>
                {['Date', 'Shift', 'Invoice / DC', 'Code', 'Received from', 'Tanker', 'Milk',
                  'Qty (L)', 'Fat %', 'SNF %', 'Fat kg', 'SNF kg', 'Qty (L)', 'Fat %', 'SNF %', 'Fat kg', 'SNF kg', 'Qty (L)', 'Fat kg', 'SNF kg']
                  .map((h, i) => <th key={i} style={th}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td style={tl}>{ddmm(r.date)}</td><td style={tl}>{r.shift}</td><td style={tl}>{r.invoice_no}</td><td style={tl}>{r.source_code ?? ''}</td>
                  <td style={tl}>{r.source}</td><td style={tl}>{r.tanker}</td><td style={tl}>{r.milk_type}</td>
                  <td style={td}>{f(r.inv_qty)}</td><td style={td}>{f(r.inv_fat_pct, 2)}</td><td style={td}>{f(r.inv_snf_pct, 2)}</td><td style={td}>{f(r.inv_fat_kg, 2)}</td><td style={td}>{f(r.inv_snf_kg, 2)}</td>
                  {r.acked ? (
                    <>
                      <td style={td}>{f(r.ack_qty)}</td><td style={td}>{f(r.ack_fat_pct, 2)}</td><td style={td}>{f(r.ack_snf_pct, 2)}</td><td style={td}>{f(r.ack_fat_kg, 2)}</td><td style={td}>{f(r.ack_snf_kg, 2)}</td>
                      <td style={{ ...td, color: diffColor(r.diff_qty) }}>{f(r.diff_qty, 1)}</td>
                      <td style={{ ...td, color: diffColor(r.diff_fat_kg) }}>{f(r.diff_fat_kg, 1)}</td>
                      <td style={{ ...td, color: diffColor(r.diff_snf_kg) }}>{f(r.diff_snf_kg, 1)}</td>
                    </>
                  ) : <td style={{ ...tl, color: '#b45309' }} colSpan={8}>Not acknowledged yet</td>}
                </tr>
              ))}
              <tr style={{ fontWeight: 700, background: '#f1f5f9' }}>
                <td style={tl} colSpan={7}>Total ({rows.length} loads)</td>
                <td style={td}>{f(sum('inv_qty'))}</td><td style={td} /><td style={td} /><td style={td}>{f(sum('inv_fat_kg'), 2)}</td><td style={td}>{f(sum('inv_snf_kg'), 2)}</td>
                <td style={td}>{f(sumA('ack_qty'))}</td><td style={td} /><td style={td} /><td style={td}>{f(sumA('ack_fat_kg'), 2)}</td><td style={td}>{f(sumA('ack_snf_kg'), 2)}</td>
                <td style={td}>{f(sumA('diff_qty'), 1)}</td><td style={td}>{f(sumA('diff_fat_kg'), 1)}</td><td style={td}>{f(sumA('diff_snf_kg'), 1)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
