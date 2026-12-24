import { SheetReportPage } from '../../components/SheetReportPage';
import type { SheetReportConfig } from '../../components/SheetReportPage';
import { formatNumber } from '../../lib/format';

interface Row {
  name: string;
  milk_lit: number; milk_kg: number; lit_fat: number; lit_snf: number; kg_fat: number; kg_snf: number;
  avg_fat: number; avg_snf: number;
}

const KEYS: SheetReportConfig<Row>['keys'] = [
  ['milk_lit', 0], ['milk_kg', 0], ['lit_fat', 2], ['lit_snf', 2], ['kg_fat', 2], ['kg_snf', 2], ['avg_fat', 2], ['avg_snf', 2],
];
const HEAD = ['MILK LIT', 'MILK KG', 'LIT FAT', 'LIT SNF', 'KG FAT', 'KG SNF', 'AVG FAT%', 'AVG SNF%'];

const cfg: SheetReportConfig<Row> = {
  title: { en: 'Daily Milk Procurement – Average', ta: 'தினசரி பால் கொள்முதல் – சராசரி' },
  subtitle: { en: 'Milk procured from all BMCs, morning and evening together, with the weighted average fat and SNF of each day.', ta: 'அனைத்து பி.எம்.சி-களிலிருந்தும் காலை, மாலை சேர்த்து ஒவ்வொரு நாளின் கொள்முதல், சராசரி கொழுப்பு மற்றும் SNF.' },
  endpoint: '/receipts/procurement',
  xlsxEndpoint: '/receipts/procurement/xlsx',
  xlsxFilename: (from, to) => `Daily_Milk_Procurement_${from}_to_${to}.xlsx`,
  pdf: {
    title: 'DAILY MILK PROCUREMENT - AVERAGE',
    filename: (from, to) => `Daily_Milk_Procurement_${from}_to_${to}.pdf`,
    headers: ['DATE', ...HEAD],
    row: (r, label) => [label ?? r.name, ...KEYS.map(([k, dp]) => formatNumber(Number(r[k]), dp))],
  },
  labelColumns: [{ header: 'DATE', value: (r) => r.name }],
  groups: [['Milk', 2], ['Litre basis', 2], ['Kg basis', 2], ['Weighted average', 2]],
  head: HEAD,
  keys: KEYS,
  rowKey: (r) => r.name,
  isDiffKey: () => false,
  footnote: 'From the BMC milk receipts. Milk Kg, Kg Fat and Kg SNF are the litre figures multiplied by the milk density in Settings. Averages are weighted by litres.',
  searchPlaceholder: { en: 'Search date…', ta: 'தேதி தேடு…' },
  noRows: {
    en: (from, to) => `No BMC receipts between ${from} and ${to}.`,
    ta: (from, to) => `${from} முதல் ${to} வரை பி.எம்.சி ரசீது இல்லை.`,
  },
};

export default function AdminProcurementReport() {
  return <SheetReportPage cfg={cfg} />;
}
