import { SheetReportPage } from '../../components/SheetReportPage';
import type { NumKey, SheetReportConfig } from '../../components/SheetReportPage';
import { formatNumber as fmt } from '../../lib/format';
import { ProfitLossDashboard } from '../../components/ProfitLossDashboard';

interface Row {
  code: number | null; name: string; result: '' | 'PROFIT' | 'LOSS'; pending_qty: number;
  inv_qty: number; inv_fat: number; inv_snf: number; inv_fat_kg: number; inv_snf_kg: number;
  ack_qty: number; ack_fat: number; ack_snf: number; ack_fat_kg: number; ack_snf_kg: number;
  diff_qty: number; diff_fat_kg: number; diff_snf_kg: number; diff_solids_kg: number;
}

const KEYS: Array<NumKey<Row>> = [
  ['inv_qty', 0], ['inv_fat', 2], ['inv_snf', 2], ['inv_fat_kg', 2], ['inv_snf_kg', 2],
  ['ack_qty', 0], ['ack_fat', 2], ['ack_snf', 2], ['ack_fat_kg', 2], ['ack_snf_kg', 2],
  ['diff_qty', 0], ['diff_fat_kg', 2], ['diff_snf_kg', 2], ['diff_solids_kg', 2],
];
const HEAD = ['QTY (L)', 'FAT %', 'SNF %', 'KG FAT', 'KG SNF', 'QTY (L)', 'FAT %', 'SNF %', 'KG FAT', 'KG SNF', 'QTY (L)', 'KG FAT', 'KG SNF', 'KG SOLIDS'];

const CONFIG: SheetReportConfig<Row> = {
  title: { en: 'BMC Profit & Loss', ta: 'பி.எம்.சி லாப / நஷ்ட அறிக்கை' },
  subtitle: {
    en: "Each BMC's invoice quantity, fat and SNF against what the union acknowledged, with the biggest loss first.",
    ta: 'ஒவ்வொரு பி.எம்.சி-யின் இன்வாய்ஸ் அளவு, FAT, SNF மற்றும் ஒப்புக்கொள்ளப்பட்ட அளவு. அதிக நஷ்டம் முதலில்.',
  },
  dashboard: (rows, total) => <ProfitLossDashboard rows={rows} total={total} />,
  endpoint: '/receipts/profit-loss',
  xlsxEndpoint: '/receipts/profit-loss/xlsx',
  xlsxFilename: (from, to) => `BMC_Profit_Loss_${from}_to_${to}.xlsx`,
  pdf: {
    title: 'BMC Profit & Loss - Invoice vs Acknowledgement',
    filename: (from, to) => `BMC_Profit_Loss_${from}_to_${to}.pdf`,
    headers: ['BMC', 'RESULT', ...HEAD],
    row: (r, label) => [label ?? r.name, r.result, ...KEYS.map(([k, dp]) => fmt(Number(r[k]), dp))],
  },
  labelColumns: [
    { header: 'BMC', value: (r) => r.name },
    { header: 'Result', value: (r) => <strong style={{ color: r.result === 'LOSS' ? 'var(--danger)' : undefined }}>{r.result}</strong> },
  ],
  groups: [['Invoice', 5], ['Acknowledgement', 5], ['Difference', 4]],
  head: HEAD,
  keys: KEYS,
  rowKey: (r) => `${r.code}-${r.name}`,
  isDiffKey: (k) => k.startsWith('diff'),
  notice: (t) => (t.pending_qty > 0 ? `${fmt(t.pending_qty)} L on invoices is not acknowledged yet and is left out until it is.` : null),
  footnote: 'Difference = acknowledged - invoice. PROFIT / LOSS is decided on total solids (kg fat + kg SNF). Tanker norms are not applied.',
  noRows: {
    en: (from, to) => `No BMC dispatches for ${from} – ${to}.`,
    ta: (from, to) => `${from} – ${to} காலத்திற்கு பி.எம்.சி அனுப்புதல் இல்லை.`,
  },
};

export default function AdminBmcProfitLoss() {
  return <SheetReportPage cfg={CONFIG} />;
}
