import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDateDDMMYYYY, formatLitres, formatShortDate } from '../lib/format';
import { CHART_COLORS } from '../lib/chartTheme';
import { ChartCardShell, TooltipRow } from './ChartPrimitives';

export interface DailyProcessDatum {
  date: string;
  dispatched_count: number;
  dispatched_litres: number;
  received_count: number;
  received_litres: number;
  transit_loss_litres: number;
  qc_rejected_count: number;
  avg_turnaround_min: number | null;
}

// ==========================================
// 1. User-Friendly Milk Volume Chart
// ==========================================

function VolumeTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: DailyProcessDatum }>;
}) {
  const item = payload?.[0]?.payload;
  if (!active || !item) return null;

  const deliveryRate =
    item.dispatched_litres > 0
      ? ((item.received_litres / item.dispatched_litres) * 100).toFixed(1)
      : '100.0';

  return (
    <div className="chart-tooltip" style={{ padding: '10px 14px', borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}>
      <div className="chart-tooltip-header" style={{ marginBottom: 6 }}>
        <strong style={{ fontSize: '0.88rem', color: '#0f172a' }}>{formatDateDDMMYYYY(item.date)}</strong>
      </div>
      <TooltipRow
        color="#258bd6"
        label="Dispatched"
        value={`${formatLitres(item.dispatched_litres, 1)} (${item.dispatched_count} ${item.dispatched_count === 1 ? 'trip' : 'trips'})`}
      />
      <TooltipRow
        color="#10b981"
        label="Silo Received"
        value={formatLitres(item.received_litres, 1)}
        tone="positive"
      />
      <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem' }}>
        <span style={{ color: '#64748b' }}>Delivery Rate:</span>
        <strong style={{ color: Number(deliveryRate) >= 99 ? '#059669' : '#d97706' }}>{deliveryRate}%</strong>
      </div>
    </div>
  );
}

export function MilkVolumeChart({
  data,
  title = 'Daily Milk Volume: Dispatched vs Received',
  emptyActionLabel,
  onEmptyAction,
}: {
  data: DailyProcessDatum[];
  title?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
}) {
  const totalDispatched = data.reduce((sum, d) => sum + (d.dispatched_litres || 0), 0);
  const totalReceived = data.reduce((sum, d) => sum + (d.received_litres || 0), 0);
  const totalTrips = data.reduce((sum, d) => sum + (d.dispatched_count || 0), 0);
  const deliveryPct = totalDispatched > 0 ? ((totalReceived / totalDispatched) * 100).toFixed(1) : '100.0';

  const isEmpty = data.length === 0 || totalDispatched === 0;

  const summaryStrip = !isEmpty ? (
    <div className="chart-summary-strip" style={{ display: 'flex', flexWrap: 'wrap', gap: '1.25rem', paddingBottom: '0.5rem', fontSize: '0.84rem' }}>
      <span>
        Total Dispatched: <strong style={{ color: 'var(--primary)' }}>{formatLitres(totalDispatched, 1)}</strong> ({totalTrips} {totalTrips === 1 ? 'trip' : 'trips'})
      </span>
      <span>
        Received in Silo: <strong style={{ color: '#059669' }}>{formatLitres(totalReceived, 1)}</strong>
      </span>
      <span>
        Delivery Success: <strong style={{ color: Number(deliveryPct) >= 99 ? '#059669' : '#d97706' }}>{deliveryPct}%</strong>
      </span>
    </div>
  ) : undefined;

  const legendItems = [
    { color: '#258bd6', label: 'Dispatched Milk (Lit)' },
    { color: '#10b981', label: 'Silo Received Milk (Lit)' },
  ];

  return (
    <ChartCardShell
      title={title}
      subtitle="Easy comparison of milk sent from BMC against milk received into plant silos"
      summaryStrip={summaryStrip}
      legendItems={legendItems}
      isEmpty={isEmpty}
      emptyMessage="No tanker dispatches recorded in this period."
      emptyActionLabel={emptyActionLabel}
      onEmptyAction={onEmptyAction}
    >
      <div style={{ width: '100%', height: 260 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 10, right: 15, left: 10, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={formatShortDate}
              stroke={CHART_COLORS.axis}
              fontSize={12}
              tickLine={false}
            />
            <YAxis
              stroke={CHART_COLORS.axis}
              fontSize={12}
              tickLine={false}
              tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k Lit` : `${v} Lit`)}
            />
            <Tooltip content={<VolumeTooltip />} />
            <Bar
              dataKey="dispatched_litres"
              name="Dispatched"
              fill="#258bd6"
              radius={[6, 6, 0, 0]}
              maxBarSize={32}
            />
            <Bar
              dataKey="received_litres"
              name="Silo Received"
              fill="#10b981"
              radius={[6, 6, 0, 0]}
              maxBarSize={32}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCardShell>
  );
}
