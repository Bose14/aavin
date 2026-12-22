import { useState } from 'react';
import { cachedGet } from '../../lib/cachedGet';
import { formatDateDDMMYYYY, getLocalTodayIso, triggerBlobDownload, viewPdfInTab } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { DataTable } from '../../components/DataTable';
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

interface SheetTable { columns: string[]; rows: (string | number)[][] }
type SheetView = SheetTable & { summary?: SheetTable };
interface AckPdfRow {
  is_total: boolean; tanker: string; inv_no: string; name: string; dest: string; route: string;
  qty: number; fat: number; snf: number; ack_qty: number | null; ack_fat: number | null; ack_snf: number | null;
}

const cellText = (v: string | number) => (typeof v === 'number' ? v.toLocaleString('en-IN', { maximumFractionDigits: 4 }) : v);

/** The statement on screen, with the same columns as the Excel file. */
function SheetTableView({ table }: { table: SheetTable }) {
  return (
    <DataTable
      rows={table.rows.map((cells, i) => ({ cells, i }))}
      columns={table.columns.map((header, c) => ({ key: `${c}-${header}`, header, render: (r: { cells: (string | number)[] }) => cellText(r.cells[c]) }))}
      getRowKey={(r) => String(r.i)}
      getRowClassName={(r) => (r.cells.some((v) => /^(TOTAL|GRAND TOTAL)/.test(String(v))) ? 'dt-row-total' : '')}
      searchable={false}
      paginate={false}
      dense
      emptyMessage="No entries for these dates."
    />
  );
}

function MilkAckReportPage() {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const today = getLocalTodayIso();
  const [from, setFrom] = useState(() => `${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [group, setGroup] = useState<AckGroup>('date');
  const [busy, setBusy] = useState<'' | 'view' | 'xlsx' | 'pdf'>('');
  const [error, setError] = useState('');

  const invalid = !from || !to || from > to;

  // the view belongs to the dates and grouping it was loaded for
  const viewKey = `${from}|${to}|${group}`;
  const [view, setView] = useState<{ key: string; data: SheetView } | null>(null);
  const groupParams: Record<string, string> = group === 'date' ? {} : { group };

  const loadView = async () => {
    const res = await cachedGet<SheetView>('/export/milk-ack', { from, to, format: 'json', ...groupParams });
    return res.data;
  };

  const showView = async () => {
    setBusy('view');
    setError('');
    try {
      setView({ key: viewKey, data: await loadView() });
    } catch {
      setError('Could not load the report. Please try again.');
    } finally {
      setBusy('');
    }
  };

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
      const file = `Milk_ACK_Analytical_${from}_to_${to}.pdf`;
      const subtitle = `Period: ${formatDateDDMMYYYY(from)} to ${formatDateDDMMYYYY(to)}`;
      if (group === 'date') {
        const res = await cachedGet<{ days: { date: string; rows: AckPdfRow[] }[] }>('/receipts/ack', { from, to });
        const num = (v: number | null, dp: number) => (v == null ? '' : v.toFixed(dp));
        downloadTableAsPdf({
          title: 'Milk ACK (Analytical) Report (DATE-WISE)',
          subtitle,
          headers: ['Date', 'Route', 'Dest', 'Tanker', 'Inv no', 'BMC', 'Sent (L)', 'S.Fat%', 'S.SNF%', 'Ack (L)', 'A.Fat%', 'A.SNF%'],
          rows: (res.data.days || []).flatMap((day) => day.rows.map((r) => [
            formatDateDDMMYYYY(day.date), r.route, r.dest, r.tanker, r.inv_no, r.name,
            num(r.qty, 0), num(r.fat, 2), num(r.snf, 2), num(r.ack_qty, 0), num(r.ack_fat, 2), num(r.ack_snf, 2),
          ])),
          filename: file,
        });
      } else {
        // the grouped PDF carries the summary (one line per team / BMC / tanker)
        const summary = (await loadView()).summary ?? { columns: [], rows: [] };
        downloadTableAsPdf({ title: `Milk ACK (Analytical) Report (${group.toUpperCase()}-WISE)`, subtitle, headers: summary.columns, rows: summary.rows, filename: file });
      }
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

      <div className="rf-bar">
        <label className="rf-field">
          {ta ? 'தொடக்கம்' : 'From'}
          <input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} className="rf-input" />
        </label>
        <label className="rf-field">
          {ta ? 'முடிவு' : 'To'}
          <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="rf-input" />
        </label>
        <label className="rf-field">
          {ta ? 'அறிக்கை வகை' : 'Report by'}
          <select value={group} onChange={(e) => setGroup(e.target.value as AckGroup)} className="rf-input">
            {ACK_GROUPS.map((g) => (
              <option key={g.id} value={g.id}>{ta ? (g.id === 'date' ? 'தேதி வாரியாக' : g.id === 'team' ? 'குழு வாரியாக' : g.id === 'bmc' ? 'பி.எம்.சி வாரியாக' : 'டேங்கர் வாரியாக') : g.label}</option>
            ))}
          </select>
        </label>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="rp-pdf" onClick={() => void showView()} disabled={invalid || !!busy}>
            {busy === 'view' ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'பார்' : 'View')}
          </button>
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
      {view?.key === viewKey && view.data.summary && <><h3 style={{ fontSize: '0.95rem', margin: '0 0 6px' }}>Summary</h3><SheetTableView table={view.data.summary} /></>}
      {view?.key === viewKey && <SheetTableView table={view.data} />}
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

      <div className="rf-bar">
        <label className="rf-field">
          {ta ? 'தொடக்கம்' : 'From'}
          <input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} className="rf-input" />
        </label>
        <label className="rf-field">
          {ta ? 'முடிவு' : 'To'}
          <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="rf-input" />
        </label>
        <button
          type="button"
          className="rp-pdf"
          style={{ marginLeft: 'auto' }}
          onClick={() => void viewPdfInTab('/export/recon-report', { from, to }).catch(() => setError('Could not open the report. Allow pop-ups for this site and try again.'))}
          disabled={invalid || busy}
        >
          {ta ? 'பார்' : 'View'}
        </button>
        <button
          type="button"
          className="rp-pdf"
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
