import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload, ddmmyyyy } from '../../lib/format';
import { ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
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

  const keyed = rows.map((r, i) => ({ ...r, k: i }));
  type K = Row & { k: number };
  const diff = (get: (r: K) => number | null, dp: number): DataColumn<K>['render'] => (r) => (r.acked ? <span style={{ color: diffColor(get(r)) }}>{f(get(r), dp)}</span> : '');
  const ack = (get: (r: K) => number | null, dp: number): DataColumn<K>['render'] => (r) => (r.acked ? f(get(r), dp) : '');
  const text = (key: string, header: string, get: (r: K) => string | number | null): DataColumn<K> => ({
    key, header, render: (r) => get(r) ?? '', sortValue: (r) => get(r) ?? '', searchValue: (r) => String(get(r) ?? ''),
  });
  const num = (key: string, header: string, get: (r: K) => number | null, dp: number, footer?: string): DataColumn<K> => ({
    key, header, align: 'right', render: (r) => f(get(r), dp), sortValue: (r) => get(r) ?? 0, footerCell: footer,
  });
  const columns: DataColumn<K>[] = [
    { key: 'date', header: 'Date', render: (r) => ddmmyyyy(r.date), sortValue: (r) => r.date, searchValue: (r) => ddmmyyyy(r.date), footerCell: <strong>Total ({rows.length} loads)</strong> },
    text('shift', 'Shift', (r) => r.shift),
    text('invoice', 'Invoice / DC', (r) => r.invoice_no),
    text('code', 'Code', (r) => r.source_code),
    text('source', 'Received from', (r) => r.source),
    text('tanker', 'Tanker', (r) => r.tanker),
    text('milk', 'Milk', (r) => r.milk_type),
    num('inv_qty', 'Qty (L)', (r) => r.inv_qty, 0, f(sum('inv_qty'))),
    num('inv_fat', 'Fat %', (r) => r.inv_fat_pct, 2),
    num('inv_snf', 'SNF %', (r) => r.inv_snf_pct, 2),
    num('inv_fat_kg', 'Fat kg', (r) => r.inv_fat_kg, 2, f(sum('inv_fat_kg'), 2)),
    num('inv_snf_kg', 'SNF kg', (r) => r.inv_snf_kg, 2, f(sum('inv_snf_kg'), 2)),
    { key: 'ack_qty', header: 'Qty (L)', align: 'right', render: (r) => (r.acked ? f(r.ack_qty) : <span style={{ color: '#b45309' }}>Not ack.</span>), sortValue: (r) => r.ack_qty ?? 0, footerCell: f(sumA('ack_qty')) },
    { key: 'ack_fat', header: 'Fat %', align: 'right', render: ack((r) => r.ack_fat_pct, 2) },
    { key: 'ack_snf', header: 'SNF %', align: 'right', render: ack((r) => r.ack_snf_pct, 2) },
    { key: 'ack_fat_kg', header: 'Fat kg', align: 'right', render: ack((r) => r.ack_fat_kg, 2), footerCell: f(sumA('ack_fat_kg'), 2) },
    { key: 'ack_snf_kg', header: 'SNF kg', align: 'right', render: ack((r) => r.ack_snf_kg, 2), footerCell: f(sumA('ack_snf_kg'), 2) },
    { key: 'diff_qty', header: 'Qty (L)', align: 'right', render: diff((r) => r.diff_qty, 1), sortValue: (r) => r.diff_qty ?? 0, footerCell: f(sumA('diff_qty'), 1) },
    { key: 'diff_fat', header: 'Fat kg', align: 'right', render: diff((r) => r.diff_fat_kg, 1), footerCell: f(sumA('diff_fat_kg'), 1) },
    { key: 'diff_snf', header: 'SNF kg', align: 'right', render: diff((r) => r.diff_snf_kg, 1), footerCell: f(sumA('diff_snf_kg'), 1) },
  ];

  return (
    <Page>
      <PageHeader title={ta ? 'பால் வரவு பதிவேடு (படிவம் 1)' : 'Milk Receipt Register (Form 1)'} subtitle={ta ? 'ஒவ்வொரு டேங்கர் சுமையும்: பி.எம்.சி இன்வாய்ஸ் vs பண்ணை ஒப்புதல் மற்றும் வித்தியாசம்.' : 'Each tanker load: as per the BMC invoice against as per the dairy acknowledgement, with the difference. Up to 31 days at a time.'} />
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      <DataTable
        rows={keyed}
        columns={columns}
        getRowKey={(r) => String(r.k)}
        loading={loading}
        paginate={false}
        dense
        showTotalsRow
        headerGroups={[{ label: '', span: 7 }, { label: 'As per invoice', span: 5 }, { label: 'As per acknowledgement', span: 5 }, { label: 'Difference', span: 3 }]}
        emptyMessage={ta ? 'இந்த காலத்தில் டேங்கர் சுமைகள் இல்லை.' : 'No tanker loads in this period.'}
        filters={[
          { key: 'from', label: ta ? 'தொடக்கம்' : 'From', type: 'date', value: from, max: to, onChange: (v) => v && setFrom(v) },
          { key: 'to', label: ta ? 'முடிவு' : 'To', type: 'date', value: to, min: from, max: today, onChange: (v) => v && setTo(v) },
        ]}
        filterActions={<button type="button" className="rp-pdf" disabled={busy} onClick={() => void download()}>{busy ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'Excel பதிவிறக்கம்' : 'Download Excel')}</button>}
      />
    </Page>
  );
}
