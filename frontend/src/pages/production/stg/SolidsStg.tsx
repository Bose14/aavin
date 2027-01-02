import { useState } from 'react';
import { formatNumber, beyondNorm } from '../../../lib/format';
import { Loss } from '../../../components/UiPrimitives';
import { DataTable } from '../../../components/DataTable';
import type { DataColumn } from '../../../components/DataTable';

export interface Solids { ltr_fat: number | null; ltr_snf: number | null; kg_fat: number; kg_snf: number }
export interface SolidLine extends Solids { label: string; kind: 'line' | 'total' | 'stock' | 'grand' | 'loss'; l: number | null; fat: number | null; snf: number | null }
export interface SolidBlock {
  key: string; title: string; receipts: SolidLine[]; disposals: SolidLine[];
  ob: Solids; received: Solids; disposed: Solids; cb: Solids; loss: Solids; loss_fat_pct: number; loss_snf_pct: number; norm_pct: number;
}

export const LINE_FIELDS: Array<[keyof SolidLine, string, number]> = [
  ['l', 'Lit', 0], ['fat', 'Fat %', 2], ['snf', 'SNF %', 2], ['ltr_fat', 'Ltr Fat', 2], ['ltr_snf', 'Ltr SNF', 2], ['kg_fat', 'Kg Fat', 3], ['kg_snf', 'Kg SNF', 3],
];
export const lineText = (x: SolidLine, key: keyof SolidLine, dp: number) => (x[key] == null ? '' : formatNumber(Number(x[key]), dp));

/** Red only for a fat or SNF loss past the norm. */
export const lossRed = (b: SolidBlock, x: SolidLine, key: keyof SolidLine) =>
  x.kind === 'loss' && ((key === 'kg_fat' && beyondNorm(b.loss_fat_pct, 100, b.norm_pct)) || (key === 'kg_snf' && beyondNorm(b.loss_snf_pct, 100, b.norm_pct)));

const LINE_COLUMNS = (b: SolidBlock, side: string): DataColumn<SolidLine>[] => [
  { key: 'label', header: side, render: (x) => (x.kind === 'line' ? x.label : <strong>{x.label}</strong>) },
  ...LINE_FIELDS.map(([key, title, dp]): DataColumn<SolidLine> => ({
    key, header: title, align: 'right', render: (x) => <Loss on={lossRed(b, x, key)}>{x.kind === 'line' ? lineText(x, key, dp) : <strong>{lineText(x, key, dp)}</strong>}</Loss>,
  })),
];

const GROUPS: Array<['ob' | 'received' | 'disposed' | 'cb' | 'loss', string]> = [['ob', 'Opening'], ['received', 'Receipt'], ['disposed', 'Disposal'], ['cb', 'Closing'], ['loss', 'Loss / gain']];
const kg = (x: number, red: boolean) => <Loss on={red}>{formatNumber(Math.abs(x) < 0.005 ? 0 : x, 2)}</Loss>;

/** Fat and SNF of every STG block: one line each, opening to loss; press a product for its receipt and disposal lines. */
export function SolidsStg({ blocks }: { blocks: SolidBlock[] }) {
  const [open, setOpen] = useState<string[]>([]);
  const toggle = (key: string) => setOpen((o) => (o.includes(key) ? o.filter((k) => k !== key) : [...o, key]));
  const all = open.length === blocks.length;
  const columns: DataColumn<SolidBlock>[] = [
    { key: 'title', header: 'Product', render: (b) => <button type="button" className="btn btn-secondary btn-sm" aria-expanded={open.includes(b.key)} onClick={(e) => { e.stopPropagation(); toggle(b.key); }}>{open.includes(b.key) ? '▾' : '▸'} {b.title}</button> },
    ...GROUPS.flatMap(([k]): DataColumn<SolidBlock>[] => [
      { key: `${k}-fat`, header: 'Kg Fat', align: 'right', render: (b) => kg(b[k].kg_fat, k === 'loss' && beyondNorm(b.loss_fat_pct, 100, b.norm_pct)) },
      { key: `${k}-snf`, header: 'Kg SNF', align: 'right', render: (b) => kg(b[k].kg_snf, k === 'loss' && beyondNorm(b.loss_snf_pct, 100, b.norm_pct)) },
    ]),
  ];
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', margin: '14px 0 6px' }}>
        <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>Press a product to see its lines. Ltr fat = litres × fat %; powders are weighed in kg.</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(all ? [] : blocks.map((b) => b.key))}>{all ? 'Close all' : 'Open all'}</button>
      </div>
      <DataTable rows={blocks} columns={columns} getRowKey={(b) => b.key} onRowClick={(b) => toggle(b.key)} searchable={false} paginate={false} dense tableOnMobile
        headerGroups={[{ label: '', span: 1 }, ...GROUPS.map(([, label]) => ({ label, span: 2 }))]}
        renderDetail={(b) => (open.includes(b.key) ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12, padding: '6px 0 10px' }}>
            <DataTable rows={b.receipts} columns={LINE_COLUMNS(b, 'Receipt')} getRowKey={(x) => `r-${x.label}`} searchable={false} paginate={false} dense tableOnMobile />
            <DataTable rows={b.disposals} columns={LINE_COLUMNS(b, 'Disposal')} getRowKey={(x) => `d-${x.label}`} searchable={false} paginate={false} dense tableOnMobile />
          </div>
        ) : null)} />
    </>
  );
}
