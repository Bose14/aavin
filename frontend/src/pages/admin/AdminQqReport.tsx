import { useCallback, useEffect, useState } from 'react';
import { cachedGet } from '../../lib/cachedGet';
import { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload, ddmmyyyy, formatNumber } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { DataTable } from '../../components/DataTable';
import type { DataColumn, TableFilter } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import { useTranslation } from '../../context/LanguageContext';

interface QqRow {
  bmc: string; dest: string; tanker: string; invoice_no: string;
  qty: number; fat: number; snf: number;
  ack_qty: number | null; ack_fat: number | null; ack_snf: number | null;
  diff_qty: number | null; diff_fat: number | null; diff_snf: number | null;
}
interface QqReport { title: string; rows: QqRow[]; dates?: string[] }

type NumKey = 'qty' | 'fat' | 'snf' | 'ack_qty' | 'ack_fat' | 'ack_snf' | 'diff_qty' | 'diff_fat' | 'diff_snf';
/** Number columns in sheet order: key, heading, decimals, totalled. */
const NUMBERS: Array<[NumKey, string, number, boolean]> = [
  ['qty', 'Qty in lit', 0, true], ['fat', 'Fat%', 2, false], ['snf', 'SNF%', 2, false],
  ['ack_qty', 'ACK Qty', 0, true], ['ack_fat', 'Fat%', 2, false], ['ack_snf', 'SNF%', 2, false],
  ['diff_qty', 'Qty in lit', 0, true], ['diff_fat', 'Fat%', 2, false], ['diff_snf', 'SNF%', 2, false],
];
const GROUPS = [{ label: '', span: 5 }, { label: 'Invoice', span: 3 }, { label: 'Acknowledged', span: 3 }, { label: 'Difference in', span: 3 }];
const NOTE = [
  'IN THE ATTACHED BMC REPORT (INVOICE & ACKNOWLEDGEMENT). THE HIGHLIGHTED VALUES IN FAT% & SNF% OF DIFFERENCE COLUMN',
  'IS SUBMITTED FOR KIND PERUSAL & FURTHER ACTION IN THIS REGARD OF THE CONCERN.',
];

const show = (v: number | null, dp: number) => (v == null ? '' : formatNumber(v, dp));
const distinct = (rows: QqRow[], key: 'bmc' | 'dest' | 'tanker', all: string) => [
  { value: '', label: all },
  ...[...new Set(rows.map((r) => r[key]).filter(Boolean))].sort().map((v) => ({ value: v, label: v })),
];

/** Q & Q report: one day's invoice vs acknowledgement per BMC, as on the union's daily sheet. */
export default function AdminQqReport() {
  const ta = useTranslation().lang === 'ta';
  const today = getLocalTodayIso();
  const [date, setDate] = useState(today);
  const [picked, setPicked] = useState({ bmc: '', dest: '', tanker: '' });
  const [report, setReport] = useState<QqReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setReport((await cachedGet<QqReport>('/receipts/qq', { date })).data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the report.'));
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [date]);
  useEffect(() => { void load(); }, [load]);

  const chooseDate = (value: string) => { setDate(value); setPicked({ bmc: '', dest: '', tanker: '' }); };

  const all = report?.rows ?? [];
  const rows = all.filter((r) => (!picked.bmc || r.bmc === picked.bmc) && (!picked.dest || r.dest === picked.dest) && (!picked.tanker || r.tanker === picked.tanker));
  const total = (k: NumKey) => rows.reduce((t, r) => t + (r[k] ?? 0), 0);
  const sno = new Map(rows.map((r, i) => [r, i + 1]));

  const columns: DataColumn<QqRow>[] = [
    { key: 'sno', header: 'S.No', render: (r) => sno.get(r), footerCell: '' },
    { key: 'bmc', header: 'Name of the BMC', sortValue: (r) => r.bmc, render: (r) => r.bmc, footerCell: 'TOTAL' },
    { key: 'dest', header: 'Dest', sortValue: (r) => r.dest, render: (r) => r.dest },
    { key: 'tanker', header: 'Tanker No', sortValue: (r) => r.tanker, render: (r) => r.tanker },
    { key: 'invoice', header: 'Invoice No', sortValue: (r) => r.invoice_no, render: (r) => r.invoice_no },
    ...NUMBERS.map(([key, header, dp, totalled]): DataColumn<QqRow> => ({
      key, header, align: 'right',
      sortValue: (r) => r[key] ?? 0,
      render: (r) => <span style={{ color: key.startsWith('diff') && (r[key] ?? 0) < 0 ? 'var(--danger)' : undefined }}>{show(r[key], dp)}</span>,
      footerCell: totalled ? formatNumber(total(key), dp) : '',
    })),
  ];

  const pick = (key: keyof typeof picked, label: string, allLabel: string): TableFilter => ({
    key, label, type: 'select', value: picked[key], options: distinct(all, key, allLabel), onChange: (v) => setPicked((p) => ({ ...p, [key]: v })),
  });

  const downloadExcel = async () => {
    setBusy(true);
    setError('');
    try {
      const params = { date, name: picked.bmc, dest: picked.dest, tanker: picked.tanker };
      await triggerBlobDownload('/receipts/qq/xlsx', params, `Q_and_Q_Report_${date}.xlsx`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    } finally {
      setBusy(false);
    }
  };

  const downloadPdf = () => {
    if (!report) return;
    downloadTableAsPdf({
      title: report.title,
      subtitle: `Date: ${ddmmyyyy(date)}`,
      headers: ['S.No', 'Name of the BMC', 'Dest', 'Tanker No', 'Invoice No', ...NUMBERS.map((n) => n[1])],
      headerGroups: GROUPS,
      rows: [
        ...rows.map((r, i) => [i + 1, r.bmc, r.dest, r.tanker, r.invoice_no, ...NUMBERS.map(([k, , dp]) => show(r[k], dp))]),
        ['', 'TOTAL', '', '', '', ...NUMBERS.map(([k, , dp, totalled]) => (totalled ? formatNumber(total(k), dp) : ''))],
      ],
      redNegativeCols: [11, 12, 13],
      footer: [...NOTE, '', `${' '.repeat(180)}DM(Dg)${' '.repeat(30)}AGM(Dg)`],
      filename: `Q_and_Q_Report_${date}.pdf`,
    });
  };

  const hasRows = !loading && rows.length > 0;
  return (
    <Page>
      <PageHeader
        title={ta ? 'அளவு & தர (Q & Q) அறிக்கை' : 'Q & Q Report'}
        subtitle={ta ? 'ஒவ்வொரு பி.எம்.சி-யின் இன்வாய்ஸ், பெறப்பட்ட ஒப்புகை மற்றும் வித்தியாசம் – ஒரு நாளுக்கு.' : 'Each BMC’s invoice quantity, fat and SNF, what was acknowledged, and the difference, for one day.'}
      />
      <div className="rf-bar">
        <label className="rf-field">
          {ta ? 'தேதி' : 'Date'}
          <input type="date" value={date} max={today} onChange={(e) => { if (e.target.value) chooseDate(e.target.value); }} className="rf-input" />
        </label>
        <button type="button" className="rp-pdf" disabled={busy || !hasRows} onClick={() => void downloadExcel()}>{busy ? (ta ? 'தயாராகிறது…' : 'Preparing…') : (ta ? 'Excel பதிவிறக்கம்' : 'Download Excel')}</button>
        <button type="button" className="rp-pdf" disabled={!hasRows} onClick={downloadPdf}>{ta ? 'PDF பதிவிறக்கம்' : 'Download PDF'}</button>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading && <PageLoader />}
      {!loading && !error && all.length === 0 && (
        <p style={{ color: 'var(--text-muted)' }}>
          {ta
            ? `${ddmmyyyy(date)} தேதியிட்ட, QC மற்றும் காலி எடை முடிந்த டேங்கர் இல்லை. டேங்கர் அனுப்பப்பட்ட தேதியில் காட்டப்படும்.`
            : `No tanker dated ${ddmmyyyy(date)} with QC and tare weight done. A tanker is listed under its dispatch date, not the day it was tested.`}
        </p>
      )}
      {!loading && all.length === 0 && (report?.dates?.length ?? 0) > 0 && (
        <div className="rf-bar">
          <span>{ta ? 'தரவு உள்ள தேதிகள்:' : 'Dates with data:'}</span>
          {report!.dates!.map((d) => <button key={d} type="button" className="rp-chip" onClick={() => chooseDate(d)}>{ddmmyyyy(d)}</button>)}
        </div>
      )}
      {!loading && all.length > 0 && (
        <DataTable
          rows={rows}
          columns={columns}
          getRowKey={(r) => `${r.tanker}-${r.bmc}-${r.invoice_no}-${r.qty}`}
          filters={[pick('bmc', 'BMC', 'All BMCs'), pick('dest', 'Destination', 'All destinations'), pick('tanker', 'Tanker', 'All tankers')]}
          headerGroups={GROUPS}
          searchable={false}
          paginate={false}
          dense
          showTotalsRow
        />
      )}
    </Page>
  );
}
