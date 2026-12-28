import { SheetReportPage } from '../../components/SheetReportPage';
import type { NumKey, SheetReportConfig } from '../../components/SheetReportPage';
import { formatNumber as fmt } from '../../lib/format';

interface DmrRow {
  name: string; pending_qty: number;
  qty: number; lit_fat: number; lit_snf: number;
  ack_qty: number; ack_lit_fat: number; ack_lit_snf: number;
  diff_qty: number; diff_fat: number; diff_snf: number;
  kg30: number; kg30_lit: number; kg30_lit_fat: number; kg30_lit_snf: number;
  p032_fat: number; p032_snf: number; total_fat: number; total_snf: number;
  excess_fat: number; excess_snf: number;
}

const KEYS: Array<NumKey<DmrRow>> = [
  ['qty', 0], ['lit_fat', 2], ['lit_snf', 2], ['ack_qty', 1], ['ack_lit_fat', 2], ['ack_lit_snf', 2],
  ['diff_qty', 1], ['diff_fat', 2], ['diff_snf', 2], ['kg30', 2], ['kg30_lit', 2], ['kg30_lit_fat', 2], ['kg30_lit_snf', 2],
  ['p032_fat', 2], ['p032_snf', 2], ['total_fat', 2], ['total_snf', 2], ['excess_fat', 2], ['excess_snf', 2],
];
const HEAD = ['QTY (L)', 'LIT FAT', 'LIT SNF', 'QTY (L)', 'LIT FAT', 'LIT SNF', 'QTY (L)', 'LIT FAT', 'LIT SNF', 'MILK KG', 'MILK LIT', 'LIT FAT', 'LIT SNF', '0.032 FAT', '0.032 SNF', 'TOTAL FAT', 'TOTAL SNF', 'LIT FAT', 'LIT SNF'];

const CONFIG: SheetReportConfig<DmrRow> = {
  title: { en: 'BMC DMR Loss Report', ta: 'பி.எம்.சி DMR இழப்பு அறிக்கை' },
  subtitle: {
    en: "Each BMC's collected (BMC Receipts) and acknowledged milk for the period, the difference, the tender norms and the excess or short against them.",
    ta: 'ஒவ்வொரு பி.எம்.சி-யின் சேகரிக்கப்பட்ட (BMC Receipts) மற்றும் ஒப்புக்கொள்ளப்பட்ட பால், வித்தியாசம், விதிமுறைகள் மற்றும் கூடுதல் / குறைவு.',
  },
  endpoint: '/receipts/dmr',
  xlsxEndpoint: '/receipts/dmr/xlsx',
  xlsxFilename: (from, to) => `BMC_DMR_Loss_${from}_to_${to}.xlsx`,
  pdf: {
    title: 'BMC DMR Loss Report',
    filename: (from, to) => `BMC_DMR_Loss_${from}_to_${to}.pdf`,
    headers: ['BMC', 'PENDING QTY', ...HEAD],
    row: (r, label) => [label ?? r.name, fmt(r.pending_qty), ...KEYS.map(([k, dp]) => fmt(Number(r[k]), dp))],
  },
  labelColumns: [{ header: 'BMC', value: (r) => r.name }],
  groups: [['DMR', 3], ['Acknowledgement', 3], ['Actual Diff', 3], ['Tanker Tender Norms', 8], ['Excess / Short', 2]],
  head: HEAD,
  keys: KEYS,
  rowKey: (r) => r.name,
  isDiffKey: (k) => k.startsWith('diff') || k.startsWith('excess'),
  notice: (t) => (t.ack_qty <= 0
    ? 'No acknowledged tanker for these dates yet, so the acknowledgement, difference and norms are empty.'
    : t.pending_qty > 0
      ? `${fmt(t.pending_qty)} L on tankers is not acknowledged yet. The difference is worked from the acknowledged tankers only, so it can still change.`
      : null),
  footnote: 'DMR = AM + PM receipts of the chosen dates, at the DC fat / SNF of the tankers (From date to the day after To). Difference = tanker acknowledged - DC, as a rate on the DMR litres. Excess / short = difference + norms (30 kg per tanker + 0.032%). A minus figure is a shortage beyond the norms.',
  noRows: {
    en: (from, to) => `No BMC dispatches for ${from} – ${to}.`,
    ta: (from, to) => `${from} – ${to} காலத்திற்கு பி.எம்.சி அனுப்புதல் இல்லை.`,
  },
};

export default function AdminBmcDmr() {
  return <SheetReportPage cfg={CONFIG} />;
}
