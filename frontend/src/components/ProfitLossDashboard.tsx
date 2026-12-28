import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { StatCard } from './StatCard';
import { ChartCardShell } from './ChartPrimitives';
import { formatNumber } from '../lib/format';
import { useTranslation } from '../context/LanguageContext';

export interface ProfitLossPoint {
  name: string; result: '' | 'PROFIT' | 'LOSS';
  inv_qty: number; diff_qty: number; diff_fat_kg: number; diff_snf_kg: number; diff_solids_kg: number;
}

const PROFIT = '#2a78d6';
const LOSS = '#e34948';
const FAT = '#2a78d6';
const SNF = '#eb6834';
const signed = (v: number, dp = 2) => `${v > 0 ? '+' : ''}${formatNumber(v, dp)}`;
const tone = (v: number) => (v < 0 ? 'negative' as const : 'positive' as const);
/** One row of height per BMC, so names stay readable however many there are. */
const height = (n: number, row: number) => Math.max(180, n * row + 40);

/** Summary above the BMC Profit & Loss table: who gained, who lost, and by how much. */
export function ProfitLossDashboard({ rows, total }: { rows: ProfitLossPoint[]; total: ProfitLossPoint }) {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const data = rows.filter((r) => r.result !== '');
  if (!data.length) return null;
  const losers = data.filter((r) => r.result === 'LOSS');
  const winners = data.filter((r) => r.result === 'PROFIT');
  const worst = losers[0];
  const best = winners[winners.length - 1];

  const axis = (names: boolean) => [
    <CartesianGrid key="g" horizontal={false} stroke="var(--border)" />,
    <XAxis key="x" type="number" tick={{ fontSize: 11 }} tickFormatter={(v: number) => formatNumber(v, 0)} />,
    <YAxis key="y" type="category" dataKey="name" width={names ? 150 : 0} tick={{ fontSize: 11 }} interval={0} />,
    <ReferenceLine key="0" x={0} stroke="var(--text-muted)" />,
  ];
  const tip = <Tooltip formatter={(v) => `${signed(Number(v))} kg`} cursor={{ fill: 'rgba(100,116,139,0.08)' }} />;

  return (
    <>
      <div className="stats-grid stats-grid-row">
        <StatCard label={ta ? 'லாபத்தில் பி.எம்.சி' : 'BMCs in profit'} value={String(winners.length)} valueTone="positive" sub={best ? `${ta ? 'சிறந்தது' : 'Best'}: ${best.name} (${signed(best.diff_solids_kg)} kg)` : undefined} />
        <StatCard label={ta ? 'நஷ்டத்தில் பி.எம்.சி' : 'BMCs in loss'} value={String(losers.length)} valueTone={losers.length ? 'negative' : undefined} sub={worst ? `${ta ? 'அதிக நஷ்டம்' : 'Worst'}: ${worst.name} (${signed(worst.diff_solids_kg)} kg)` : undefined} />
        <StatCard label={ta ? 'அளவு வித்தியாசம்' : 'Quantity difference'} value={`${signed(total.diff_qty, 0)} L`} valueTone={tone(total.diff_qty)} sub={`${ta ? 'இன்வாய்ஸ்' : 'On'} ${formatNumber(total.inv_qty, 0)} L`} />
        <StatCard label={ta ? 'FAT வித்தியாசம்' : 'Fat difference'} value={`${signed(total.diff_fat_kg)} kg`} valueTone={tone(total.diff_fat_kg)} />
        <StatCard label={ta ? 'SNF வித்தியாசம்' : 'SNF difference'} value={`${signed(total.diff_snf_kg)} kg`} valueTone={tone(total.diff_snf_kg)} />
        <StatCard label={ta ? 'மொத்த திடப்பொருள்' : 'Total solids difference'} value={`${signed(total.diff_solids_kg)} kg`} valueTone={tone(total.diff_solids_kg)} sub={total.result} />
      </div>

      <ChartCardShell
        title={ta ? 'பி.எம்.சி வாரியான லாபம் / நஷ்டம்' : 'Profit / loss by BMC'}
        subtitle={ta ? 'மொத்த திடப்பொருள் வித்தியாசம் (kg FAT + kg SNF)' : 'Total solids difference (kg fat + kg SNF), acknowledged minus invoice'}
        legendItems={[{ color: LOSS, label: ta ? 'நஷ்டம்' : 'Loss' }, { color: PROFIT, label: ta ? 'லாபம்' : 'Profit' }]}
        isEmpty={false}
        emptyMessage=""
      >
        <ResponsiveContainer width="100%" height={height(data.length, 24)}>
          <BarChart data={data} layout="vertical" margin={{ left: 0, right: 16 }}>
            {axis(true)}
            {tip}
            <Bar dataKey="diff_solids_kg" name={ta ? 'வித்தியாசம்' : 'Difference'} barSize={14} radius={[0, 4, 4, 0]}>
              {data.map((r) => <Cell key={r.name} fill={r.result === 'LOSS' ? LOSS : PROFIT} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </ChartCardShell>

      <ChartCardShell
        title={ta ? 'FAT மற்றும் SNF வித்தியாசம்' : 'Fat and SNF difference by BMC'}
        subtitle={ta ? 'நஷ்டம் FAT-ல் இருந்தா SNF-ல் இருந்தா (kg)' : 'Whether the gain or loss comes from fat or from SNF (kg)'}
        legendItems={[{ color: FAT, label: 'Fat kg' }, { color: SNF, label: 'SNF kg' }]}
        isEmpty={false}
        emptyMessage=""
      >
        <ResponsiveContainer width="100%" height={height(data.length, 30)}>
          <BarChart data={data} layout="vertical" margin={{ left: 0, right: 16 }} barGap={2}>
            {axis(true)}
            {tip}
            <Bar dataKey="diff_fat_kg" name="Fat" fill={FAT} barSize={10} radius={[0, 4, 4, 0]} />
            <Bar dataKey="diff_snf_kg" name="SNF" fill={SNF} barSize={10} radius={[0, 4, 4, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCardShell>
    </>
  );
}
