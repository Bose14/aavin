import { SheetReportPage } from '../../components/SheetReportPage';
import type { NumKey, SheetReportConfig } from '../../components/SheetReportPage';
import { formatNumber as fmt } from '../../lib/format';

interface DmrRow {
  team: string; code: number | null; name: string;
  qty: number; lit_fat: number; lit_snf: number; fat_pct: number; snf_pct: number; sg: number;
  kg: number; kg_fat: number; kg_snf: number;
  inv_qty: number; inv_lit_fat: number; inv_lit_snf: number; inv_fat_pct: number; inv_snf_pct: number;
  diff_qty: number; diff_fat: number; diff_snf: number; estimated_qty: number;
}

const KEYS: Array<NumKey<DmrRow>> = [
  ['qty', 0], ['lit_fat', 3], ['lit_snf', 3], ['fat_pct', 2], ['snf_pct', 2], ['sg', 4], ['kg', 1], ['kg_fat', 3], ['kg_snf', 3],
  ['inv_qty', 0], ['inv_lit_fat', 3], ['inv_lit_snf', 3], ['inv_fat_pct', 2], ['inv_snf_pct', 2],
  ['diff_qty', 0], ['diff_fat', 2], ['diff_snf', 2],
];
const HEAD = ['QTY LIT', 'FAT LIT', 'SNF LIT', 'FAT%', 'SNF%', 'SP.G', 'QTY KG', 'FAT KG', 'SNF KG', 'QTY LIT', 'FAT LIT', 'SNF LIT', 'FAT%', 'SNF%', 'QTY LIT', 'FAT LIT', 'SNF LIT'];

const CONFIG: SheetReportConfig<DmrRow> = {
  title: { en: 'DMR Report', ta: 'DMR அறிக்கை' },
  subtitle: {
    en: "Each BMC's DMR fat and SNF next to the invoice / spot acknowledgement figures, and the difference.",
    ta: 'ஒவ்வொரு பி.எம்.சி-யின் DMR கொழுப்பு & SNF, ஒப்புகை விவரங்கள் மற்றும் வித்தியாசம்.',
  },
  endpoint: '/receipts/dmr-sheet',
  xlsxEndpoint: '/receipts/dmr-sheet/xlsx',
  xlsxFilename: (from, to) => `DMR_${from}_to_${to}.xlsx`,
  pdf: {
    title: 'DMR Report',
    filename: (from, to) => `DMR_${from}_to_${to}.pdf`,
    headers: ['Team', 'Code', 'BMC / CC', ...HEAD, 'ESTIMATED QTY'],
    row: (r, label) => [r.team, String(r.code ?? ''), label ?? r.name, ...KEYS.map(([k, dp]) => fmt(Number(r[k]), dp)), fmt(r.estimated_qty)],
  },
  labelColumns: [
    { header: 'Team', value: (r) => r.team },
    { header: 'Code', value: (r) => r.code ?? '' },
    { header: 'BMC', value: (r) => r.name },
  ],
  groups: [['DMR', 9], ['INVOICE / Spt.Ack', 5], ['DIFF', 3]],
  head: HEAD,
  keys: KEYS,
  rowKey: (r) => `${r.code ?? ''}-${r.name}`,
  isDiffKey: (k) => k.startsWith('diff'),
  notice: (t) => (t.estimated_qty > 0 ? `${fmt(t.estimated_qty)} L in this period has no BMC fat/SNF record yet, so the invoice figures are used for it (no difference).` : null),
  footnote: 'Diff = invoice / spot acknowledgement minus DMR. SP.G = 1 + 4 x (SNF - 0.2 x Fat - 0.36) / 1000, and kg = litres x SP.G.',
  noRows: {
    en: (from, to) => `No BMC dispatches for ${from} – ${to}.`,
    ta: (from, to) => `${from} – ${to} காலத்திற்கு பி.எம்.சி அனுப்புதல் இல்லை.`,
  },
};

export default function AdminDmrReport() {
  return <SheetReportPage cfg={CONFIG} />;
}
