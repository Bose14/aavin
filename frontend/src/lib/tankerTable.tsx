import { formatDateDDMMYYYY, formatTime12 } from './format';
import type { DataColumn } from '../components/DataTable';
import { TankerTimeline } from '../components/TankerTimeline';
import { WeighmentSlipButton } from '../components/WeighmentSlipButton';

/** One tanker table for every page (admin Tanker Records, BMC Tanker Dispatch): same columns, same colours. */
export function buildTankerColumns(opts: { unionName: string; serialById: Map<string, number>; onOpen: (row: any) => void; lang?: 'en' | 'ta'; slip?: boolean }): DataColumn<any>[] {
  const { unionName, serialById, onOpen, lang = 'en' } = opts;
  const ta = lang === 'ta';
  const STATUS_TEXT: Record<string, string> = ta
    ? { in_transit: 'பயணத்தில்', received: 'பெறப்பட்டது', rejected: 'நிராகரிக்கப்பட்டது' }
    : { in_transit: 'In transit', received: 'Received', rejected: 'Rejected' };
    const entryAt = (r: any): string | null => {
      if (r.is_transfer) return r.sent_at || null;
      const first = r.journey?.timelineSteps?.[0]?.done_at;
      return first || r.created_at || null;
    };
    const entryText = (r: any) => {
      const at = entryAt(r);
      if (!at) return r.date ? formatDateDDMMYYYY(r.date) : '—';
      const d = new Date(at);
      if (Number.isNaN(d.getTime())) return formatDateDDMMYYYY(r.date);
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(d);
      const g = (t: string) => parts.find((x) => x.type === t)?.value ?? '';
      return `${g('day')}/${g('month')}/${g('year')} ${formatTime12(d)}`;
    };
    // From: every BMC that loaded the tanker (the union itself for a transfer sent out). To: the union, or the other dairy for a transfer.
    const fromText = (r: any): string => {
      if (r.is_transfer) return unionName;
      const comps = (r.compartments || r.journey?.compartments || r.stage_data?.compartments || []) as Array<{ bmc_name?: string }>;
      const names = [...new Set(comps.map((c) => c.bmc_name).filter((n): n is string => !!n))];
      if (names.length) return names.join(', ');
      return r.bmcs?.name ? `${r.bmcs.name}[${r.bmcs.bmc_code ?? ''}]` : 'BMC';
    };
    const toText = (r: any): string => (r.is_transfer ? r.destination_name || '—' : r.destination_id && r.destination ? r.destination : unionName);
    // The team that did the latest step (Gate, QC, Unloading ...), not the person
    const lastModified = (r: any): string => {
      if (r.is_transfer) return '—';
      const steps = (r.journey?.timelineSteps ?? []) as Array<{ done_at?: string | null; teamLabel?: string }>;
      const done = steps.filter((st) => st.done_at && st.teamLabel).sort((x, y) => String(y.done_at).localeCompare(String(x.done_at)));
      return done[0]?.teamLabel || '—';
    };
    const statusText = (r: any) => (
      r.is_transfer
        ? `${ta ? 'பண்ணை முதல் மெட்ரோ / யூனியன்' : 'Dairy to Metro / Union'} · ${STATUS_TEXT[r.status] ?? r.status}`
        : r.journey?.tripStatusLabel || (ta ? 'வழியில்' : 'On the way')
    );

    const TA_HEADERS: Record<string, string> = {
      sno: 'வ.எண்',
      tanker: 'டேங்கர்',
      entry: 'உள்நுழைவு நேரம்',
      product: 'பொருள்',
      from: 'இருந்து',
      to: 'சேருமிடம்',
      purpose: 'நோக்கம்',
      status: 'நிலை',
      progress: '7-படி நிலை',
      modified: 'கடைசி மாற்றம்',
    };

    const cols: DataColumn<any>[] = [
      { key: 'sno', header: 'S.No', sortValue: (r) => serialById.get(r.id) ?? 0, render: (r) => serialById.get(r.id) ?? '' },
      {
        key: 'tanker', header: 'Tanker',
        sortValue: (r) => r.tanker_number || r.vehicle_number || '',
        searchValue: (r) => `${r.tanker_number || r.vehicle_number || ''} ${r.driver_name || ''} ${r.seal_number || ''} ${r.dc_number || r.stage_data?.dc_number || ''}`,
        render: (r) => <span className="tk-chip">{r.tanker_number || r.vehicle_number}</span>,
      },
      ...(opts.slip ? [{ key: 'slip', header: ta ? 'எடைச் சீட்டு' : 'Weighment slip', render: (r: any) => (r.is_transfer || r.direct_dispatch ? '—' : <WeighmentSlipButton kind="tanker" id={r.id} slipNo={r.weighment_slip_no} />) }] : []),
      { key: 'entry', header: 'Entry Time', sortValue: (r) => entryAt(r) || String(r.date), render: entryText },
      { key: 'product', header: 'Product', sortValue: (r) => (r.is_transfer ? r.product_name || '' : 'Milk'), render: (r) => (r.is_transfer ? r.product_name || '—' : (ta ? 'பால்' : 'Milk')) },
      { key: 'from', header: 'From', sortValue: fromText, searchValue: fromText, render: (r) => <span className="tk-wrap">{fromText(r)}</span> },
      { key: 'to', header: 'To', sortValue: toText, searchValue: toText, render: toText },
      { key: 'purpose', header: 'Purpose', sortValue: (r) => (r.is_transfer ? 'Transfer' : 'Purchase'), render: (r) => (r.is_transfer ? (ta ? 'மாற்றம்' : 'Transfer') : (ta ? 'கொள்முதல்' : 'Purchase')) },
      { key: 'status', header: 'Status', sortValue: statusText, render: statusText },
      { key: 'progress', header: '7-Dot Progress', render: (r) => (r.is_transfer ? '—' : <TankerTimeline journey={r.journey} variant="mini" onStepClick={() => onOpen(r)} />) },
      { key: 'modified', header: 'Last Modified', sortValue: lastModified, render: lastModified },
    ];
    return ta ? cols.map((c) => ({ ...c, header: TA_HEADERS[c.key] ?? c.header })) : cols;
}

// Row colour by status: green once the tanker has exited, red when QC rejected, amber while it is in the plant
export function tankerRowTone(r: any): string {
    if (r.is_transfer) return r.status === 'received' ? 'tk-row-green' : r.status === 'rejected' ? 'tk-row-red' : 'tk-row-amber';
    const st = r.journey?.tripStatus;
    if (st === 'exited') return 'tk-row-green';
    if (st === 'qc_rejected') return 'tk-row-red';
    if (!st || st === 'on_the_way') return 'tk-row-grey';
    return 'tk-row-amber';
  }
