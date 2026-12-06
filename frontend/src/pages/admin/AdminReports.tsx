import { useState } from 'react';
import { cachedGet } from '../../lib/cachedGet';
import { formatDateDDMMYYYY, getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner } from '../../components/UiPrimitives';
import { Page, PageHeader } from '../../components/PageLayout';
import { useTranslation } from '../../context/LanguageContext';

type AckGroup = 'date' | 'team' | 'bmc' | 'tanker';
const ACK_GROUPS: { id: AckGroup; label: string; hint: string }[] = [
  { id: 'date', label: 'Date-wise', hint: 'Every entry by date, with a total after each tanker' },
  { id: 'team', label: 'Team-wise', hint: 'Grouped by team, with a total per team' },
  { id: 'bmc', label: 'BMC-wise', hint: 'Grouped by BMC, with a total per BMC' },
  { id: 'tanker', label: 'Tanker-wise', hint: 'Grouped by tanker, with a total per tanker' },
];

interface AckPdfRow {
  sno: number | null;
  tanker: string;
  dc: string;
  bmc: string;
  cell: string;
  sent_qty: number | null;
  sent_fat: number | null;
  sent_snf: number | null;
  ack_qty: number | null;
  ack_fat: number | null;
  ack_snf: number | null;
}

function MilkAckReportPage() {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const today = getLocalTodayIso();
  const [from, setFrom] = useState(() => `${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [group, setGroup] = useState<AckGroup>('date');
  const [busy, setBusy] = useState<'' | 'xlsx' | 'pdf'>('');
  const [error, setError] = useState('');

  const invalid = !from || !to || from > to;
  const input = { height: 32, padding: '2px 6px', fontSize: '0.85rem', borderRadius: 4, border: '1px solid #cbd5e1' };

  const downloadExcel = async () => {
    setBusy('xlsx');
    setError('');
    try {
      const suffix = group === 'date' ? '' : `_${group}_wise`;
      await triggerBlobDownload(
        '/export/milk-ack',
        { from, to, format: 'xlsx', ...(group === 'date' ? {} : { group }) },
        `Milk_ACK${suffix}_${from}_to_${to}.xlsx`,
      );
    } catch {
      setError('Could not download the Excel report. Please try again.');
    } finally {
      setBusy('');
    }
  };

  const downloadPdf = async () => {
    setBusy('pdf');
    setError('');
    try {
      const res = await cachedGet<{ days: { date: string; rows: AckPdfRow[] }[] }>('/receipts/ack', { from, to });
      const flatRows: (string | number | null)[][] = [];
      for (const day of res.data.days || []) {
        for (const r of day.rows || []) {
          flatRows.push([
            formatDateDDMMYYYY(day.date),
            r.tanker,
            r.dc,
            r.bmc,
            r.cell,
            r.sent_qty != null ? r.sent_qty.toFixed(0) : '—',
            r.sent_fat != null ? r.sent_fat.toFixed(2) : '—',
            r.sent_snf != null ? r.sent_snf.toFixed(2) : '—',
            r.ack_qty != null ? r.ack_qty.toFixed(0) : '—',
            r.ack_fat != null ? r.ack_fat.toFixed(2) : '—',
            r.ack_snf != null ? r.ack_snf.toFixed(2) : '—',
          ]);
        }
      }
      downloadTableAsPdf({
        title: `Milk ACK (Analytical) Report (${group.toUpperCase()}-WISE)`,
        subtitle: `Period: ${formatDateDDMMYYYY(from)} to ${formatDateDDMMYYYY(to)}`,
        headers: ['Date', 'Tanker', 'DC No', 'BMC', 'Cell', 'Sent (L)', 'S.Fat%', 'S.SNF%', 'Ack (L)', 'A.Fat%', 'A.SNF%'],
        rows: flatRows,
        filename: `Milk_ACK_Analytical_${from}_to_${to}.pdf`,
      });
    } catch {
      setError('Could not generate the PDF report. Please try again.');
    } finally {
      setBusy('');
    }
  };

  return (
    <Page>
      <PageHeader
        title={ta ? 'பால் ஒப்புகை (பகுப்பாய்வு) அறிக்கை' : 'Milk ACK (Analytical) Report'}
        subtitle={ta ? 'பால் அனுப்புதல் மற்றும் ஒப்புகை அறிக்கை. Excel அல்லது PDF பதிவிறக்க தேதி மற்றும் தொகுப்பைத் தேர்ந்தெடுக்கவும்.' : 'Milk disposal and acknowledgement statement. Select a date range and grouping to download Excel or PDF.'}
      />

      <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', margin: '12px 0' }}>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          {ta ? 'தொடக்கம்' : 'From'}
          <input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} style={input} />
        </label>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          {ta ? 'முடிவு' : 'To'}
          <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} style={input} />
        </label>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          {ta ? 'அறிக்கை வகை' : 'Report by'}
          <select value={group} onChange={(e) => setGroup(e.target.value as AckGroup)} style={input}>
            {ACK_GROUPS.map((g) => (
              <option key={g.id} value={g.id}>{ta ? (g.id === 'date' ? 'தேதி வாரியாக' : g.id === 'team' ? 'குழு வாரியாக' : g.id === 'bmc' ? 'பி.எம்.சி வாரியாக' : 'டேங்கர் வாரியாக') : g.label}</option>
            ))}
          </select>
        </label>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="rp-pdf" onClick={() => void downloadExcel()} disabled={invalid || !!busy}>
            {busy === 'xlsx' ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'Excel பதிவிறக்கம்' : 'Download Excel')}
          </button>
          <button type="button" className="rp-pdf" onClick={() => void downloadPdf()} disabled={invalid || !!busy}>
            {busy === 'pdf' ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'PDF பதிவிறக்கம்' : 'Download PDF')}
          </button>
        </div>
      </div>

      <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '0 0 12px' }}>
        {ta ? (group === 'date' ? 'தேதி வாரியான அனைத்து பதிவுகள், ஒவ்வொரு டேங்கருக்கும் மொத்தம்.' : group === 'team' ? 'குழு வாரியாக தொகுக்கப்பட்டது.' : group === 'bmc' ? 'பி.எம்.சி வாரியாக தொகுக்கப்பட்டது.' : 'டேங்கர் வாரியாக தொகுக்கப்பட்டது.') : `${ACK_GROUPS.find((g) => g.id === group)?.hint}.`}
      </p>

      {invalid && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{ta ? 'தொடக்க தேதி முடிவு தேதிக்கு முன் இருக்க வேண்டும்.' : 'The From date must be on or before the To date.'}</p>}
      {error && <ErrorBanner message={error} />}
    </Page>
  );
}

function ReconciliationReportPage() {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const today = getLocalTodayIso();
  const [from, setFrom] = useState(() => `${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const invalid = !from || !to || from > to;
  const input = { height: 32, padding: '2px 6px', fontSize: '0.85rem', borderRadius: 4, border: '1px solid #cbd5e1' };

  const downloadPdf = async () => {
    setBusy(true);
    setError('');
    try {
      await triggerBlobDownload(
        '/export/recon-report',
        { from, to },
        `Quantity_Quality_Reconciliation_${from}_to_${to}.pdf`,
      );
    } catch {
      setError('Could not download the PDF report. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page>
      <PageHeader
        title={ta ? 'அளவு மற்றும் தர சமரச அறிக்கை' : 'Quantity And Quality Reconciliation Report'}
        subtitle={ta ? 'ஒவ்வொரு பி.எம்.சி-யும் அனுப்பிய பால், பண்ணை பெற்றது மற்றும் பி.எம்.சி-க்கு ஒப்புதல் அளிக்கப்பட்டது.' : 'What each BMC sent on every tanker, what the union received and what was acknowledged back to each BMC.'}
      />

      <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', margin: '12px 0' }}>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          {ta ? 'தொடக்கம்' : 'From'}
          <input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} style={input} />
        </label>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          {ta ? 'முடிவு' : 'To'}
          <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} style={input} />
        </label>
        <button
          type="button"
          className="rp-pdf"
          style={{ marginLeft: 'auto' }}
          onClick={() => void downloadPdf()}
          disabled={invalid || busy}
        >
          {busy ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'PDF பதிவிறக்கம்' : 'Download PDF')}
        </button>
      </div>

      {invalid && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{ta ? 'தொடக்க தேதி முடிவு தேதிக்கு முன் இருக்க வேண்டும்.' : 'The From date must be on or before the To date.'}</p>}
      {error && <ErrorBanner message={error} />}
    </Page>
  );
}

export default function AdminReports({ defaultTab = 'ack' }: { defaultTab?: 'ack' | 'recon' }) {
  if (defaultTab === 'recon') return <ReconciliationReportPage />;
  return <MilkAckReportPage />;
}
