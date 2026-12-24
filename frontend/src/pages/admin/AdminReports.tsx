import { cellName } from '../../lib/tankerCells';
import { useEffect, useState } from 'react';
import axios from 'axios';
import api, { getApiErrorMessage } from '../../lib/api';
import { cachedGet } from '../../lib/cachedGet';
import { formatDateDDMMYYYY, getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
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

interface SheetTable { columns: string[]; widths?: number[]; rows: (string | number)[][] }
type SheetView = SheetTable & { summary?: SheetTable };

const cellText = (v: string | number) => (typeof v === 'number' ? v.toLocaleString('en-IN', { maximumFractionDigits: 4 }) : v);
const isTotalRow = (cells: (string | number)[]) => cells.some((v) => /^(TOTAL|GRAND TOTAL)/.test(String(v)));

/** The statement on screen, with the same columns as the Excel file. */
function SheetTableView({ table }: { table: SheetTable }) {
  return (
    <DataTable
      rows={table.rows.map((cells, i) => ({ cells, i }))}
      columns={table.columns.map((header, c) => ({
        key: `${c}-${header}`,
        header,
        render: (r: { cells: (string | number)[] }) => cellText(r.cells[c]),
      }))}
      getRowKey={(r) => String(r.i)}
      getRowClassName={(r) => (isTotalRow(r.cells) ? 'dt-row-total' : '')}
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
  const [busy, setBusy] = useState<'' | 'xlsx' | 'pdf'>('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [error, setError] = useState('');

  const invalid = !from || !to || from > to;

  // the view belongs to the dates and grouping it was loaded for
  const viewKey = `${from}|${to}|${group}`;
  const [view, setView] = useState<{ key: string; data: SheetView } | null>(null);
  const groupParams: Record<string, string> = group === 'date' ? {} : { group };

  // the PDF's own copy: like the Excel file, without the Net Loss columns
  const loadForDownload = async () => {
    const res = await cachedGet<SheetView>('/export/milk-ack', { from, to, format: 'json', download: '1', ...groupParams });
    return res.data;
  };

  useEffect(() => {
    if (invalid) return;
    let cancelled = false;
    setPreviewLoading(true);
    setError('');
    cachedGet<SheetView>('/export/milk-ack', { from, to, format: 'json', ...(group === 'date' ? {} : { group }) })
      .then((res) => {
        if (!cancelled) setView({ key: viewKey, data: res.data });
      })
      .catch(() => {
        if (!cancelled) setError('Could not load the report. Please try again.');
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => { cancelled = true; };
  }, [from, to, group, invalid, viewKey]);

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
      const suffix = group === 'date' ? '' : `_${group}_wise`;
      const file = `Milk_ACK${suffix}_${from}_to_${to}.pdf`;
      const subtitle = `Period: ${formatDateDDMMYYYY(from)} to ${formatDateDDMMYYYY(to)}`;
      const data = await loadForDownload();
      const formatRows = (rows: (string | number)[][]) => rows.map((r) => r.map((c) => (typeof c === 'number' ? cellText(c) : c)));
      if (group !== 'date' && data.summary) {
        downloadTableAsPdf({
          title: `Milk ACK (Analytical) Report (${group.toUpperCase()}-WISE)`,
          subtitle,
          headers: data.summary.columns,
          rows: formatRows(data.summary.rows),
          extraTables: [{ title: 'Milk ACK', headers: data.columns, colWidths: data.widths, rows: formatRows(data.rows) }],
          filename: file,
        });
      } else {
        downloadTableAsPdf({
          title: `Milk ACK (Analytical) Report (${group.toUpperCase()}-WISE)`,
          subtitle,
          headers: data.columns,
          colWidths: data.widths,
          rows: formatRows(data.rows),
          filename: file,
        });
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
      {previewLoading && <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>{ta ? 'அறிக்கை ஏற்றப்படுகிறது…' : 'Loading report preview…'}</p>}
      {view?.key === viewKey && view.data.summary && <><h3 style={{ fontSize: '0.95rem', margin: '0 0 6px' }}>Summary</h3><SheetTableView table={view.data.summary} /></>}
      {view?.key === viewKey && <SheetTableView table={view.data} />}
    </Page>
  );
}

interface ReconLineView {
  cell: string;
  bmc_name: string;
  advice_no: string;
  litres: number;
  fat: number;
  snf: number;
  union: { litres: number; fat: number; snf: number; temp: number | null; mbrt: string } | null;
  to_bmc: { litres: number; fat: number; snf: number } | null;
}
interface ReconTankerView {
  trip_id: string;
  trip_date: string;
  vehicle_number: string;
  dc_number: string;
  lines: ReconLineView[];
}

function ReconciliationReportPage() {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const today = getLocalTodayIso();
  const [from, setFrom] = useState(() => `${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [tankers, setTankers] = useState<ReconTankerView[] | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [error, setError] = useState('');

  const invalid = !from || !to || from > to;

  useEffect(() => {
    if (invalid) {
      setPreviewUrl('');
      setTankers(null);
      return;
    }
    let cancelled = false;
    let objectUrl = '';
    setPreviewLoading(true);
    setError('');
    api.get('/export/recon-report', { params: { from, to, format: 'json' }, responseType: 'blob' })
      .then(async (res) => {
        if (cancelled) return;
        const ct = String(res.headers['content-type'] || '');
        if (ct.includes('application/json')) {
          const parsed = JSON.parse(await (res.data as Blob).text()) as { tankers?: ReconTankerView[] };
          if (!cancelled) {
            setTankers(parsed.tankers ?? []);
            setPreviewUrl('');
          }
        } else {
          const blob = new Blob([res.data], { type: 'application/pdf' });
          objectUrl = URL.createObjectURL(blob);
          setTankers(null);
          setPreviewUrl(objectUrl);
        }
      })
      .catch(async (err: unknown) => {
        if (cancelled) return;
        let msg = getApiErrorMessage(err, 'Could not load the report preview. Please try again.');
        const blobData = (err as { response?: { data?: unknown } })?.response?.data;
        if (blobData instanceof Blob) {
          try {
            const parsed = JSON.parse(await blobData.text()) as { error?: string };
            if (parsed.error) msg = parsed.error;
          } catch { /* ignore non-JSON blob */ }
        }
        setError(msg);
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [from, to, invalid, retryTick]);

  const downloadPdf = async () => {
    setBusy(true);
    setError('');
    try {
      await triggerBlobDownload(
        '/export/recon-report',
        { from, to },
        `Quantity_Quality_Reconciliation_${from}_to_${to}.pdf`,
      );
    } catch (err) {
      const intercepted = axios.isAxiosError(err) && err.code === 'ERR_NETWORK' && !err.response && typeof navigator !== 'undefined' && navigator.onLine && tankers !== null;
      if (!intercepted) setError(getApiErrorMessage(err, 'Could not download the PDF report. Please try again.'));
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
          onClick={() => void downloadPdf()}
          disabled={invalid || busy}
        >
          {busy ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'PDF பதிவிறக்கம்' : 'Download PDF')}
        </button>
      </div>

      {invalid && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{ta ? 'தொடக்க தேதி முடிவு தேதிக்கு முன் இருக்க வேண்டும்.' : 'The From date must be on or before the To date.'}</p>}
      {error && <ErrorBanner message={error} onRetry={() => setRetryTick((n) => n + 1)} />}
      {previewLoading && <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>{ta ? 'அறிக்கை ஏற்றப்படுகிறது…' : 'Loading report preview…'}</p>}
      {!previewLoading && !invalid && tankers && tankers.length === 0 && (
        <p style={{ color: 'var(--text-muted)' }}>No tanker records in this date range.</p>
      )}
      {!previewLoading && !invalid && tankers && tankers.length > 0 && (
        <div style={{ display: 'grid', gap: 16 }}>
          {tankers.map((t) => (
            <div key={t.trip_id} className="card" style={{ padding: 12 }}>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontWeight: 700, marginBottom: 8, fontSize: '0.92rem' }}>
                <span>Vehicle No: {t.vehicle_number}</span>
                <span>DC No: {t.dc_number}</span>
                <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>{formatDateDDMMYYYY(t.trip_date)}</span>
              </div>
              <DataTable
                rows={t.lines.map((l, idx) => ({ ...l, idx }))}
                columns={[
                  { key: 'cell', header: 'Cell', render: (r) => cellName(r.cell) },
                  { key: 'bmc', header: 'BMC', render: (r) => r.bmc_name },
                  { key: 'adv', header: 'Advice No', render: (r) => r.advice_no },
                  { key: 'sl', header: 'Sent (L)', align: 'right', render: (r) => r.litres },
                  { key: 'sf', header: 'S.Fat', align: 'right', render: (r) => r.fat.toFixed(1) },
                  { key: 'ss', header: 'S.SNF', align: 'right', render: (r) => r.snf.toFixed(1) },
                  { key: 'ul', header: 'Union (L)', align: 'right', render: (r) => r.union ? r.union.litres : '—' },
                  { key: 'uf', header: 'U.Fat', align: 'right', render: (r) => r.union ? r.union.fat.toFixed(2) : '—' },
                  { key: 'us', header: 'U.SNF', align: 'right', render: (r) => r.union ? r.union.snf.toFixed(2) : '—' },
                  { key: 'ut', header: 'Temp', align: 'right', render: (r) => r.union?.temp ?? '—' },
                  { key: 'um', header: 'MBRT', align: 'right', render: (r) => r.union?.mbrt || '—' },
                  { key: 'bl', header: 'Ack BMC (L)', align: 'right', render: (r) => r.to_bmc ? r.to_bmc.litres : '—' },
                  { key: 'bf', header: 'B.Fat', align: 'right', render: (r) => r.to_bmc ? r.to_bmc.fat.toFixed(2) : '—' },
                  { key: 'bs', header: 'B.SNF', align: 'right', render: (r) => r.to_bmc ? r.to_bmc.snf.toFixed(2) : '—' },
                ]}
                getRowKey={(r) => `${t.trip_id}-${r.idx}`}
                searchable={false}
                paginate={false}
                dense
              />
            </div>
          ))}
        </div>
      )}
      {!previewLoading && !invalid && !tankers && previewUrl && (
        <iframe
          src={previewUrl}
          title={ta ? 'அளவு மற்றும் தர சமரச அறிக்கை' : 'Quantity And Quality Reconciliation Report'}
          style={{ width: '100%', height: '75vh', minHeight: 520, border: '1px solid var(--border)', borderRadius: 8, background: '#fff' }}
        />
      )}
    </Page>
  );
}

export default function AdminReports({ defaultTab = 'ack' }: { defaultTab?: 'ack' | 'recon' }) {
  if (defaultTab === 'recon') return <ReconciliationReportPage />;
  return <MilkAckReportPage />;
}
