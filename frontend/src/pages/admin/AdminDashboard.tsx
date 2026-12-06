import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { cachedGet } from '../../lib/cachedGet';
import { useAuth } from '../../context/AuthContext';
import { useTranslation } from '../../context/LanguageContext';
import { useDairyUnitSettings } from '../../hooks/useDairyUnitSettings';
import { formatDateDDMMYYYY, formatLitres, getLocalTodayIso } from '../../lib/format';
import { StatCard } from '../../components/StatCard';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { ErrorBanner, PageLoader, StatusBadge } from '../../components/UiPrimitives';
import { MilkVolumeChart } from '../../components/ProcessCharts';
import { Page, PageHeader } from '../../components/PageLayout';

interface ProcessKPIs {
  total_dispatched_count: number;
  total_dispatched_litres: number;
  completed_count: number;
  completed_litres: number;
  transit_loss_litres: number;
  transit_loss_pct: number;
  transit_loss_tone: 'green' | 'amber' | 'red';
}

interface BmcScorecardRow {
  bmc_id: string;
  name: string;
  bmc_code: string;
  dispatched_count: number;
  dispatched_litres: number;
  received_litres: number;
  transit_loss_litres: number;
  transit_loss_pct: number;
  health: 'ok' | 'warn' | 'danger';
}

interface ProcessAnalyticsResponse {
  period: string;
  date_range: { from: string; to: string };
  kpis: ProcessKPIs;
  bmc_performance: BmcScorecardRow[];
  daily_trend: Array<{
    date: string;
    dispatched_count: number;
    dispatched_litres: number;
    received_count: number;
    received_litres: number;
    transit_loss_litres: number;
    qc_rejected_count: number;
    avg_turnaround_min: number | null;
  }>;
}

interface MilkRow { bmc_id: string; quantity_litres: number; rejection_qty?: number | null; bmcs?: { name: string; bmc_code: string } | null }

type Row = BmcScorecardRow & { collected_litres: number };

export default function AdminDashboard() {
  const { profile } = useAuth();
  const { t, lang } = useTranslation();
  const ta = lang === 'ta';
  const navigate = useNavigate();
  const { settings } = useDairyUnitSettings();

  const [period, setPeriod] = useState<'today' | 'week' | 'month' | 'year' | 'custom'>('today');
  const [customFrom, setCustomFrom] = useState(() => getLocalTodayIso());
  const [customTo, setCustomTo] = useState(() => getLocalTodayIso());
  const [appliedCustom, setAppliedCustom] = useState(() => ({ from: getLocalTodayIso(), to: getLocalTodayIso() }));

  const [data, setData] = useState<ProcessAnalyticsResponse | null>(null);
  const [collectedByBmc, setCollectedByBmc] = useState<Record<string, number>>({});
  const [bmcInfo, setBmcInfo] = useState<Record<string, { name: string; bmc_code: string }>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [available, setAvailable] = useState<{ in_stock: number | null; in_transit: number } | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string> = { period };
      if (period === 'custom') {
        params.from = appliedCustom.from;
        params.to = appliedCustom.to;
      }
      const res = await cachedGet<ProcessAnalyticsResponse>('/analytics/process', params);
      setData(res.data);
      // Milk collected at the BMCs over the same dates (net of rejections)
      const milk = await cachedGet<MilkRow[]>('/milk', { from: res.data.date_range.from, to: res.data.date_range.to });
      const byBmc: Record<string, number> = {};
      const info: Record<string, { name: string; bmc_code: string }> = {};
      for (const m of milk.data || []) {
        const net = Number(m.quantity_litres) - Number(m.rejection_qty ?? 0);
        byBmc[m.bmc_id] = (byBmc[m.bmc_id] ?? 0) + net;
        if (m.bmcs) info[m.bmc_id] = m.bmcs;
      }
      setCollectedByBmc(byBmc);
      setBmcInfo(info);
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Failed to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [period, appliedCustom]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  // Milk held in the dairy right now (all received, minus sent to other dairies). Not tied to the period.
  useEffect(() => {
    cachedGet<{ rows: Array<{ code: string; in_stock: number | null; in_transit: number }> }>('/transfers/stock-now')
      .then((res) => setAvailable(res.data.rows.find((r) => r.code === 'WHOLE_MILK') ?? null))
      .catch(() => setAvailable(null));
  }, []);

  const rows: Row[] = useMemo(() => {
    if (!data) return [];
    const byId = new Map<string, Row>();
    for (const b of data.bmc_performance) byId.set(String(b.bmc_id), { ...b, collected_litres: collectedByBmc[b.bmc_id] ?? 0 });
    // BMCs that collected milk but have not dispatched yet in this period
    for (const [id, litres] of Object.entries(collectedByBmc)) {
      if (byId.has(id)) continue;
      const info = bmcInfo[id];
      byId.set(id, {
        bmc_id: id, name: info?.name ?? 'BMC', bmc_code: info?.bmc_code ?? '', dispatched_count: 0, dispatched_litres: 0,
        received_litres: 0, transit_loss_litres: 0, transit_loss_pct: 0, health: 'ok', collected_litres: litres,
      });
    }
    return [...byId.values()].sort((a, b) => b.collected_litres - a.collected_litres || a.name.localeCompare(b.name));
  }, [data, collectedByBmc, bmcInfo]);

  const totalCollected = Object.values(collectedByBmc).reduce((s, v) => s + v, 0);
  const sum = (f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0);

  const columns: DataColumn<Row>[] = [
    {
      key: 'name',
      header: ta ? 'சேகரிப்பு மையம் (BMC)' : 'Collection Unit (BMC)',
      sortValue: (b) => b.name,
      searchValue: (b) => `${b.name} ${b.bmc_code}`,
      render: (b) => (
        <button type="button" className="btn-link" style={{ marginLeft: 0, textAlign: 'left', fontWeight: 600 }} onClick={() => navigate(`/admin/tanker?bmc_id=${b.bmc_id}`)}>
          {b.name} <span className="unit-code">{b.bmc_code}</span>
        </button>
      ),
      footerCell: <strong>{ta ? `மொத்தம் (${rows.length})` : `Total (${rows.length})`}</strong>,
    },
    { key: 'collected', header: ta ? 'சேகரிப்பு (Lit)' : 'Collected (Lit)', align: 'right', sortValue: (b) => b.collected_litres, render: (b) => formatLitres(b.collected_litres, 1), footerCell: <strong>{formatLitres(sum((r) => r.collected_litres), 1)}</strong> },
    { key: 'trips', header: ta ? 'டேங்கர்கள்' : 'Tankers', align: 'right', sortValue: (b) => b.dispatched_count, render: (b) => b.dispatched_count, footerCell: <strong>{sum((r) => r.dispatched_count)}</strong> },
    { key: 'dispatched', header: ta ? 'அனுப்பியது (Lit)' : 'Dispatched (Lit)', align: 'right', sortValue: (b) => b.dispatched_litres, render: (b) => formatLitres(b.dispatched_litres, 1), footerCell: <strong>{formatLitres(sum((r) => r.dispatched_litres), 1)}</strong> },
    { key: 'received', header: ta ? 'பெறப்பட்டது (Lit)' : 'Received (Lit)', align: 'right', sortValue: (b) => b.received_litres, render: (b) => (b.received_litres > 0 ? formatLitres(b.received_litres, 1) : '-'), footerCell: <strong>{formatLitres(sum((r) => r.received_litres), 1)}</strong> },
    {
      key: 'loss',
      header: ta ? 'போக்குவரத்து இழப்பு' : 'Transit Loss',
      align: 'right',
      sortValue: (b) => b.transit_loss_pct,
      render: (b) => {
        if (b.dispatched_litres === 0 || b.received_litres === 0) return '-';
        const tone = b.transit_loss_pct >= (settings.transit_loss_danger_pct ?? 2.0) ? 'red' : b.transit_loss_pct >= (settings.transit_loss_warn_pct ?? 1.0) ? 'amber' : 'green';
        return <StatusBadge tone={tone}>{b.transit_loss_litres > 0 ? `-${formatLitres(b.transit_loss_litres, 1)}` : '0 Lit'} ({b.transit_loss_pct}%)</StatusBadge>;
      },
    },
  ];

  const rangeFrom = data?.date_range?.from;
  const rangeTo = data?.date_range?.to;

  return (
    <Page>
      <PageHeader
        title={<>{profile?.dairy_units?.name ?? (ta ? 'பால் பண்ணை' : 'Dairy Plant')} {ta ? 'பகுப்பாய்வு' : 'Analytics'}</>}
        subtitle={rangeFrom && rangeTo ? <>{formatDateDDMMYYYY(rangeFrom)} {ta ? 'முதல்' : 'to'} {formatDateDDMMYYYY(rangeTo)}</> : undefined}
      >
        <div className="header-actions" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div className="period-tabs" style={{ background: '#f1f5f9', padding: '3px', borderRadius: 8, display: 'flex', gap: '2px' }}>
            {(['today', 'week', 'month', 'year', 'custom'] as const).map((pr) => (
              <button
                key={pr}
                type="button"
                className={`tab ${period === pr ? 'active' : ''}`}
                onClick={() => setPeriod(pr)}
                style={{
                  border: 'none', borderRadius: 6, padding: '5px 12px', fontSize: '0.82rem', fontWeight: period === pr ? 700 : 500, cursor: 'pointer',
                  backgroundColor: period === pr ? 'var(--primary)' : 'transparent', color: period === pr ? '#ffffff' : '#475569',
                }}
              >
                {pr === 'today' ? (ta ? 'இன்று' : 'Today') : t(pr as any)}
              </button>
            ))}
          </div>
          {period === 'custom' && (
            <div className="custom-range-bar" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} style={{ height: 32, padding: '2px 6px', fontSize: '0.8rem', borderRadius: 4, border: '1px solid #cbd5e1' }} />
              <span className="custom-range-sep" style={{ fontSize: '0.78rem', color: '#64748b' }}>{ta ? 'முதல்' : 'to'}</span>
              <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} style={{ height: 32, padding: '2px 6px', fontSize: '0.8rem', borderRadius: 4, border: '1px solid #cbd5e1' }} />
              <button type="button" className="btn-secondary btn-sm" onClick={() => setAppliedCustom({ from: customFrom, to: customTo })} style={{ height: 32, padding: '0 8px', fontSize: '0.8rem' }}>
                {t('apply')}
              </button>
            </div>
          )}
        </div>
      </PageHeader>

      {error && <ErrorBanner message={error} onRetry={fetchData} />}

      {loading ? (
        <PageLoader />
      ) : data ? (
        <>
          <div className="stats-grid motion-stagger">
            <StatCard label={ta ? 'மொத்த சேகரிப்பு (Lit)' : 'Total Litres Collected'} value={formatLitres(totalCollected, 1)} sub={ta ? 'பி.எம்.சி-களில் (நிராகரிப்பு கழித்து)' : 'At the BMCs (net of rejections)'} onClick={() => navigate('/admin/milk')} />
            {available && (
              <StatCard
                label={ta ? 'பண்ணையில் உள்ள பால் இருப்பு' : 'Milk Available in Dairy'}
                value={formatLitres(available.in_stock ?? 0, 1)}
                sub={available.in_transit > 0 ? (ta ? `${formatLitres(available.in_transit, 1)} அனுப்பப்பட்டது, ஒப்புதல் நிலுவை` : `${formatLitres(available.in_transit, 1)} sent out, not yet acknowledged`) : (ta ? 'பெறப்பட்ட பால் கழித்தல் பிற பண்ணைக்கு அனுப்பியது' : 'Received milk minus sent to other dairies')}
                valueTone={(available.in_stock ?? 0) < 0 ? 'negative' : undefined}
                onClick={() => navigate('/admin/transfers')}
              />
            )}
            <StatCard label={ta ? 'பி.எம்.சி-களிலிருந்து அனுப்பியது' : 'Dispatched from BMCs'} value={formatLitres(data.kpis.total_dispatched_litres, 1)} sub={ta ? `${data.kpis.total_dispatched_count} டேங்கர்கள்` : `${data.kpis.total_dispatched_count} tankers`} onClick={() => navigate('/admin/tanker')} />
            <StatCard
              label={ta ? 'பண்ணையில் பெறப்பட்டது' : 'Received at Dairy'}
              value={formatLitres(data.kpis.completed_litres, 1)}
              sub={ta ? `${data.kpis.completed_count} டேங்கர்கள் முடிந்தது` : `${data.kpis.completed_count} tankers completed`}
              positive={data.kpis.completed_count > 0}
              onClick={() => navigate('/admin/tanker?tab=processed')}
            />
            <StatCard
              label={ta ? 'போக்குவரத்து இழப்பு' : 'Transit Loss'}
              value={`${formatLitres(data.kpis.transit_loss_litres, 1)} (${data.kpis.transit_loss_pct}%)`}
              valueTone={data.kpis.transit_loss_tone === 'red' ? 'negative' : data.kpis.transit_loss_tone === 'amber' ? 'warning' : 'positive'}
              sub={data.kpis.completed_count > 0 ? (ta ? `${data.kpis.completed_count} பெறப்பட்ட பயணங்களில்` : `Across ${data.kpis.completed_count} received trips`) : (ta ? 'வரவுகளுக்காக காத்திருக்கிறது' : 'Waiting for receipts')}
              onClick={() => navigate('/admin/tanker')}
            />
          </div>

          <MilkVolumeChart
            data={data.daily_trend}
            title={ta ? 'தினசரி பால் அளவு: அனுப்பியது vs பெறப்பட்டது' : 'Daily Milk Volume: Dispatched vs Received'}
            emptyActionLabel={ta ? 'டேங்கர் பதிவுகளுக்குச் செல்க' : 'Go to Tanker Records'}
            onEmptyAction={() => navigate('/admin/tanker')}
          />

          <DataTable
            rows={rows}
            columns={columns}
            getRowKey={(b) => b.bmc_id}
            getRowClassName={(b) => (b.health === 'danger' ? 'row-danger' : b.health === 'warn' ? 'row-warn' : '')}
            searchPlaceholder={ta ? 'பி.எம்.சி பெயர் அல்லது குறியீடு தேடு…' : 'Search BMC name or code…'}
            emptyMessage={ta ? 'இந்த காலத்திற்கு சேகரிப்பு அல்லது அனுப்புதல் பதிவுகள் இல்லை.' : 'No collections or dispatches recorded for this period.'}
            pageSize={25}
            pageSizeOptions={[25, 50, 100]}
            showTotalsRow
          />
        </>
      ) : null}
    </Page>
  );
}
