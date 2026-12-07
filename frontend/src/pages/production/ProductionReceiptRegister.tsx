import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload, ddmmyyyy } from '../../lib/format';
import { ErrorBanner } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';
import { useTranslation } from '../../context/LanguageContext';

interface Row {
  date: string; shift: string; invoice_no: string; source_code: number | null; source: string; tanker: string; milk_type: string;
  inv_qty: number; inv_fat_pct: number; inv_snf_pct: number; inv_fat_kg: number; inv_snf_kg: number;
  acked: boolean;
  ack_qty: number | null; ack_fat_pct: number | null; ack_snf_pct: number | null; ack_fat_kg: number | null; ack_snf_kg: number | null;
  diff_qty: number | null; diff_fat_kg: number | null; diff_snf_kg: number | null;
}

const f = (v: number | null, dp = 0) => (v == null ? '' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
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

  return (
    <Page>
      <PageHeader title={ta ? 'பால் வரவு பதிவேடு (படிவம் 1)' : 'Milk Receipt Register (Form 1)'} subtitle={ta ? 'ஒவ்வொரு டேங்கர் சுமையும்: பி.எம்.சி இன்வாய்ஸ் vs பண்ணை ஒப்புதல் மற்றும் வித்தியாசம்.' : 'Each tanker load: as per the BMC invoice against as per the dairy acknowledgement, with the difference. Up to 31 days at a time.'} />
      <div className="rf-bar">
        <label className="rf-field">{ta ? 'தொடக்கம்' : 'From'}<input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="field-input" /></label>
        <label className="rf-field">{ta ? 'முடிவு' : 'To'}<input type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} className="field-input" /></label>
        <button type="button" className="rp-pdf" disabled={busy} onClick={() => void download()}>{busy ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'Excel பதிவிறக்கம்' : 'Download Excel')}</button>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading ? (
        <PageLoader />
      ) : rows.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>{ta ? 'இந்த காலத்தில் டேங்கர் சுமைகள் இல்லை.' : 'No tanker loads in this period.'}</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data-grid data-grid--tight" style={{ fontSize: '0.82rem', minWidth: 1300 }}>
            <thead>
              <tr>
                <th className="c" colSpan={7}> </th>
                <th className="c" colSpan={5}>As per invoice</th>
                <th className="c" colSpan={5}>As per acknowledgement</th>
                <th className="c" colSpan={3}>Difference</th>
              </tr>
              <tr>
                {['Date', 'Shift', 'Invoice / DC', 'Code', 'Received from', 'Tanker', 'Milk',
                  'Qty (L)', 'Fat %', 'SNF %', 'Fat kg', 'SNF kg', 'Qty (L)', 'Fat %', 'SNF %', 'Fat kg', 'SNF kg', 'Qty (L)', 'Fat kg', 'SNF kg']
                  .map((h, i) => <th key={i} className="c">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td className="l">{ddmmyyyy(r.date)}</td><td className="l">{r.shift}</td><td className="l">{r.invoice_no}</td><td className="l">{r.source_code ?? ''}</td>
                  <td className="l">{r.source}</td><td className="l">{r.tanker}</td><td className="l">{r.milk_type}</td>
                  <td>{f(r.inv_qty)}</td><td>{f(r.inv_fat_pct, 2)}</td><td>{f(r.inv_snf_pct, 2)}</td><td>{f(r.inv_fat_kg, 2)}</td><td>{f(r.inv_snf_kg, 2)}</td>
                  {r.acked ? (
                    <>
                      <td>{f(r.ack_qty)}</td><td>{f(r.ack_fat_pct, 2)}</td><td>{f(r.ack_snf_pct, 2)}</td><td>{f(r.ack_fat_kg, 2)}</td><td>{f(r.ack_snf_kg, 2)}</td>
                      <td style={{ color: diffColor(r.diff_qty) }}>{f(r.diff_qty, 1)}</td>
                      <td style={{ color: diffColor(r.diff_fat_kg) }}>{f(r.diff_fat_kg, 1)}</td>
                      <td style={{ color: diffColor(r.diff_snf_kg) }}>{f(r.diff_snf_kg, 1)}</td>
                    </>
                  ) : <td className="l" style={{ color: '#b45309' }} colSpan={8}>Not acknowledged yet</td>}
                </tr>
              ))}
              <tr style={{ fontWeight: 700, background: '#f1f5f9' }}>
                <td className="l" colSpan={7}>Total ({rows.length} loads)</td>
                <td>{f(sum('inv_qty'))}</td><td /><td /><td>{f(sum('inv_fat_kg'), 2)}</td><td>{f(sum('inv_snf_kg'), 2)}</td>
                <td>{f(sumA('ack_qty'))}</td><td /><td /><td>{f(sumA('ack_fat_kg'), 2)}</td><td>{f(sumA('ack_snf_kg'), 2)}</td>
                <td>{f(sumA('diff_qty'), 1)}</td><td>{f(sumA('diff_fat_kg'), 1)}</td><td>{f(sumA('diff_snf_kg'), 1)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
