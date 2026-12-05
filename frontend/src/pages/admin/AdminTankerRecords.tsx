import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TankerDetailsModal from '../../components/TankerDetailsModal';
import api from '../../lib/api';
import { cachedGet, STALE } from '../../lib/cachedGet';
import {
  formatDateDDMMYYYY,
  triggerBlobDownload,
} from '../../lib/format';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { ErrorBanner } from '../../components/UiPrimitives';
import { TankerTimeline } from '../../components/TankerTimeline';
import { useAuth } from '../../context/AuthContext';
import { TankerDetailDrawer } from '../../components/TankerDetailDrawer';
import { TankerFlowAnimation } from '../../components/TankerFlowAnimation';
import { Page, PageHeader } from '../../components/PageLayout';
import CcToCcRecords from '../../components/CcToCcRecords';

interface Unit {
  id: string;
  name: string;
  bmc_code: string;
}

interface StatsResponse {
  team_user_counts?: Record<string, number>;
  chips: Record<string, { count: number; delayedCount: number; label: string; color: string }>;
  tabs: { waiting: number; processed: number; rejected: number; all: number };
  kpis: {
    total_dispatched_count: number;
    total_dispatched_litres: number;
    received_at_dairy_count: number;
    received_at_dairy_label: string;
    in_plant_count: number;
    waiting_too_long_count: number;
    qc_rejected_count: number;
    qc_rejected_litres: number;
    transit_loss_litres: number;
    transit_loss_pct: number;
    transit_loss_tone: 'green' | 'amber' | 'red';
    avg_turnaround_min: number | null;
  };
  time_limits?: Record<string, number>;
}

const LOCAL_STORAGE_KEY_FILTERS = 'aavin_admin_tanker_filters_v2';
type DatePreset = 'all' | 'today' | 'yesterday' | 'this_week' | 'last_week' | 'last_month' | 'custom';
const ymd = (d: Date) => d.toLocaleDateString('en-CA'); // local yyyy-mm-dd

// Date ranges for the quick report filters (local time). This week = Monday to today; last week = previous Mon–Sun; last month = previous calendar month.
function ackRange(preset: Exclude<DatePreset, 'custom'>): { from: string; to: string } {
  if (preset === 'all') return { from: '', to: '' };
  const now = new Date();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const shift = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  if (preset === 'today') return { from: ymd(day), to: ymd(day) };
  if (preset === 'yesterday') return { from: ymd(shift(day, -1)), to: ymd(shift(day, -1)) };
  if (preset === 'this_week') {
    const sinceMonday = (day.getDay() + 6) % 7;
    return { from: ymd(shift(day, -sinceMonday)), to: ymd(day) };
  }
  if (preset === 'last_week') {
    const sinceMonday = (day.getDay() + 6) % 7;
    const thisMonday = shift(day, -sinceMonday);
    return { from: ymd(shift(thisMonday, -7)), to: ymd(shift(thisMonday, -1)) };
  }
  return {
    from: ymd(new Date(day.getFullYear(), day.getMonth() - 1, 1)),
    to: ymd(new Date(day.getFullYear(), day.getMonth(), 0)),
  };
}

export default function AdminTankerRecords() {
  const [detailTripId, setDetailTripId] = useState<string | null>(null);
  // Records and stats data
  const [records, setRecords] = useState<any[]>([]);
  // CC to CC dispatches (dairy transfers) shown among the tanker rows on the All tab
  const [ccRows, setCcRows] = useState<any[]>([]);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [teamUserCounts, setTeamUserCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [autoRefreshIntervalSec] = useState<number>(30);

  // Filters (initialized from localStorage if available - default to 'all')
  const [activeTab, setActiveTab] = useState<'all' | 'waiting' | 'processed' | 'rejected' | 'cc'>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY_FILTERS);
      return saved ? JSON.parse(saved).tab || 'all' : 'all';
    } catch {
      return 'all';
    }
  });

  const [selectedStageChip, setSelectedStageChip] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY_FILTERS);
      return saved ? JSON.parse(saved).stage || '' : '';
    } catch {
      return '';
    }
  });

  const [selectedUnitId, setSelectedUnitId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY_FILTERS);
      return saved ? JSON.parse(saved).unitId || '' : '';
    } catch {
      return '';
    }
  });

  const [waitingTeamFilter, setWaitingTeamFilter] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY_FILTERS);
      return saved ? JSON.parse(saved).waitingTeam || '' : '';
    } catch {
      return '';
    }
  });

  // One date filter drives both the table and the Milk ACK report. Default is today; only a custom range is remembered.
  const [datePreset, setDatePreset] = useState<DatePreset>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY_FILTERS) || '{}');
      if (saved.preset === 'custom' && saved.from && saved.to) return 'custom';
      if (['all', 'yesterday', 'this_week', 'last_week', 'last_month'].includes(saved.preset)) return saved.preset;
    } catch {}
    return 'today';
  });
  const [customFrom, setCustomFrom] = useState<string>(() => {
    try { return JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY_FILTERS) || '{}').from || ymd(new Date()); } catch { return ymd(new Date()); }
  });
  const [customTo, setCustomTo] = useState<string>(() => {
    try { return JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY_FILTERS) || '{}').to || ymd(new Date()); } catch { return ymd(new Date()); }
  });
  const { from: fromDate, to: toDate } = datePreset === 'custom' ? { from: customFrom, to: customTo } : ackRange(datePreset);

  const [searchQuery, setSearchQuery] = useState('');

  // Drawer state
  const [selectedTrip, setSelectedTrip] = useState<any | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Persist filters to localStorage
  useEffect(() => {
    const filters = {
      tab: activeTab,
      stage: selectedStageChip,
      unitId: selectedUnitId,
      waitingTeam: waitingTeamFilter,
      preset: datePreset,
      from: customFrom,
      to: customTo,
    };
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY_FILTERS, JSON.stringify(filters));
    } catch {}
  }, [activeTab, selectedStageChip, selectedUnitId, waitingTeamFilter, fromDate, toDate]);

  const unitsLoadedRef = useRef(false);

  // BMC list is only needed by the BMC filter: fetch it when the filter is first used
  // (or at start if a saved BMC filter has to show its name).
  const loadUnits = useCallback(async () => {
    if (unitsLoadedRef.current) return;
    unitsLoadedRef.current = true;
    try {
      const res = await cachedGet<Unit[]>('/bmcs', undefined, STALE.reference);
      setUnits(res.data || []);
    } catch {
      unitsLoadedRef.current = false;
    }
  }, []);

  useEffect(() => {
    void loadUnits();
  }, [loadUnits]);

  // Fetch Tanker Records and Stats
  const fetchData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError('');
      try {
        const params: Record<string, any> = {
          status: activeTab === 'cc' ? 'all' : activeTab,
        };
        if (selectedStageChip) params.stage = selectedStageChip;
        if (selectedUnitId) params.bmc_id = selectedUnitId;
        if (waitingTeamFilter) params.waiting_team = waitingTeamFilter;
        if (fromDate) params.from = fromDate;
        if (toDate) params.to = toDate;
        if (searchQuery.trim()) params.search = searchQuery.trim();

        // CC to CC dispatches for the same period; they have no gate/QC journey, so only the All tab and no filters that need one
        const wantCc = activeTab === 'all' && !selectedStageChip && !selectedUnitId && !waitingTeamFilter;
        const ccPromise = wantCc
          ? api.get<any[]>('/transfers', { params: { from: fromDate || undefined, to: toDate || undefined } }).then((r) => r.data).catch(() => [] as any[])
          : Promise.resolve([] as any[]);
        const [tResSettled, sResSettled] = await Promise.allSettled([
          api.get<any[]>('/tanker', { params }),
          api.get<StatsResponse>('/tanker/stats', {
            params: {
              from: fromDate || undefined,
              to: toDate || undefined,
              bmc_id: selectedUnitId || undefined,
            },
          }),
        ]);

        const q = searchQuery.trim().toLowerCase();
        const cc = (await ccPromise)
          .map((t: any) => ({ ...t, id: `cc-${t.id}`, is_transfer: true, date: t.transfer_date }))
          .filter((t: any) => !q || [t.vehicle_number, t.dc_number, t.driver_name, t.destination_name].some((v) => String(v ?? '').toLowerCase().includes(q)));
        setCcRows(cc);

        if (tResSettled.status === 'fulfilled') {
          const data = tResSettled.value.data || [];
          setRecords(data);
          if (selectedTrip) {
            const fresh = data.find((r: any) => r.id === selectedTrip.id);
            if (fresh) setSelectedTrip(fresh);
          }
        } else {
          const reason =
            (tResSettled.reason as any)?.response?.data?.error ||
            (tResSettled.reason as any)?.message ||
            'Failed to fetch tanker records';
          setError(reason);
        }

        if (sResSettled.status === 'fulfilled') {
          setStats(sResSettled.value.data);
          const counts: Record<string, number> = {};
          for (const [code, n] of Object.entries(sResSettled.value.data?.team_user_counts || {})) {
            counts[code.toUpperCase()] = Number(n) || 0;
            counts[code.toLowerCase()] = Number(n) || 0;
          }
          setTeamUserCounts(counts);
        } else if (tResSettled.status === 'fulfilled') {
          // Derive fallback stats locally from records if stats endpoint fails
          const list = tResSettled.value.data || [];
          const waitingCount = list.filter(
            (r: any) => r.journey?.tripStatus !== 'exited' && r.journey?.tripStatus !== 'qc_rejected',
          ).length;
          const processedCount = list.filter((r: any) => r.journey?.tripStatus === 'exited').length;
          const rejectedCount = list.filter((r: any) => r.journey?.tripStatus === 'qc_rejected').length;
          setStats({
            chips: {},
            tabs: { waiting: waitingCount, processed: processedCount, rejected: rejectedCount, all: list.length },
            kpis: {
              total_dispatched_count: list.length,
              total_dispatched_litres: list.reduce(
                (sum: number, r: any) => sum + (Number(r.quantity_dispatched) || 0),
                0,
              ),
              received_at_dairy_count: processedCount,
              received_at_dairy_label: `${processedCount} of ${list.length} tankers`,
              in_plant_count: list.filter(
                (r: any) =>
                  r.journey?.tripStatus !== 'on_the_way' &&
                  r.journey?.tripStatus !== 'exited' &&
                  r.journey?.tripStatus !== 'qc_rejected',
              ).length,
              waiting_too_long_count: list.filter((r: any) => r.journey?.isOverLimit).length,
              qc_rejected_count: rejectedCount,
              qc_rejected_litres: list
                .filter((r: any) => r.journey?.tripStatus === 'qc_rejected')
                .reduce((sum: number, r: any) => sum + (Number(r.quantity_dispatched) || 0), 0),
              transit_loss_litres: 0,
              transit_loss_pct: 0,
              transit_loss_tone: 'green',
              avg_turnaround_min: null,
            },
          });
        }

        setLastUpdated(new Date());
      } catch (err: any) {
        setError(err.response?.data?.error || err.message || 'Failed to fetch tanker data');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [activeTab, selectedStageChip, selectedUnitId, waitingTeamFilter, fromDate, toDate, searchQuery, selectedTrip],
  );

  // Initial fetch
  useEffect(() => {
    void fetchData();
  }, [activeTab, selectedStageChip, selectedUnitId, waitingTeamFilter, fromDate, toDate]);

  // Configurable Auto-Refresh (30-60s)
  useEffect(() => {
    const interval = setInterval(() => {
      if (!document.hidden) void fetchData(true);
    }, Math.max(10, autoRefreshIntervalSec) * 1000);
    return () => clearInterval(interval);
  }, [fetchData, autoRefreshIntervalSec]);

  // Handle stage chip click (clicking again toggles it off)
  const handleChipClick = (stageKey: string) => {
    if (selectedStageChip === stageKey) {
      setSelectedStageChip('');
    } else {
      setSelectedStageChip(stageKey);
    }
  };

  const handleOpenDrawer = (trip: any) => {
    if (trip.is_transfer) return; // CC to CC entries are edited on the Transfers page
    setDetailTripId(String(trip.id));
  };

  const handleCloseDrawer = () => {
    setDrawerOpen(false);
    setSelectedTrip(null);
  };

  // Export handlers respecting active filters

  // Milk ACK report for the chosen date range only
  const handleExportMilkAck = () => {
    if (!fromDate || !toDate || fromDate > toDate) return;
    void triggerBlobDownload('/receipts/ack/xlsx', { from: fromDate, to: toDate }, `Milk_ACK_${fromDate}_to_${toDate}.xlsx`);
  };

  // Tanker rows and CC to CC rows together, newest date first
  const tableRows = useMemo(
    () => (ccRows.length ? [...ccRows, ...records].sort((a, b) => String(b.date).localeCompare(String(a.date))) : records),
    [ccRows, records],
  );
  const { profile } = useAuth();
  const unionName = profile?.dairy_units?.name || 'Namakkal';
  const serialById = useMemo(() => new Map(tableRows.map((r, i) => [r.id, i + 1])), [tableRows]);

  // Table columns: S.No, Tanker, Entry Time, Product, From, To, Purpose, Status, 7-Dot Progress, Last Modified. Everything else is in the row's detail drawer.
  const columns: DataColumn<any>[] = useMemo(() => {
    const STATUS_TEXT: Record<string, string> = { in_transit: 'In transit', received: 'Received', rejected: 'Rejected' };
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
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
      const g = (t: string) => parts.find((x) => x.type === t)?.value ?? '';
      return `${g('day')}/${g('month')}/${g('year')} ${g('hour')}:${g('minute')}`;
    };
    // From: every BMC that loaded the tanker (the union itself for a transfer sent out). To: the union, or the other dairy for a transfer.
    const fromText = (r: any): string => {
      if (r.is_transfer) return unionName;
      const comps = (r.compartments || r.journey?.compartments || r.stage_data?.compartments || []) as Array<{ bmc_name?: string }>;
      const names = [...new Set(comps.map((c) => c.bmc_name).filter((n): n is string => !!n))];
      if (names.length) return names.join(', ');
      return r.bmcs?.name ? `${r.bmcs.name}[${r.bmcs.bmc_code ?? ''}]` : 'BMC';
    };
    const toText = (r: any): string => (r.is_transfer ? r.destination_name || '—' : unionName);
    // The team that did the latest step (Gate, QC, Unloading ...), not the person
    const lastModified = (r: any): string => {
      if (r.is_transfer) return '—';
      const steps = (r.journey?.timelineSteps ?? []) as Array<{ done_at?: string | null; teamLabel?: string }>;
      const done = steps.filter((st) => st.done_at && st.teamLabel).sort((x, y) => String(y.done_at).localeCompare(String(x.done_at)));
      return done[0]?.teamLabel || '—';
    };
    const statusText = (r: any) => (r.is_transfer ? `Dairy to Dairy · ${STATUS_TEXT[r.status] ?? r.status}` : r.journey?.tripStatusLabel || 'On the way');

    return [
      { key: 'sno', header: 'S.No', sortValue: (r) => serialById.get(r.id) ?? 0, render: (r) => serialById.get(r.id) ?? '' },
      {
        key: 'tanker', header: 'Tanker',
        sortValue: (r) => r.tanker_number || r.vehicle_number || '',
        searchValue: (r) => `${r.tanker_number || r.vehicle_number || ''} ${r.driver_name || ''} ${r.seal_number || ''} ${r.dc_number || r.stage_data?.dc_number || ''}`,
        render: (r) => <span className="tk-chip">{r.tanker_number || r.vehicle_number}</span>,
      },
      { key: 'entry', header: 'Entry Time', sortValue: (r) => entryAt(r) || String(r.date), render: entryText },
      { key: 'product', header: 'Product', sortValue: (r) => (r.is_transfer ? r.product_name || '' : 'Milk'), render: (r) => (r.is_transfer ? r.product_name || '—' : 'Milk') },
      { key: 'from', header: 'From', sortValue: fromText, searchValue: fromText, render: (r) => <span className="tk-wrap">{fromText(r)}</span> },
      { key: 'to', header: 'To', sortValue: toText, searchValue: toText, render: toText },
      { key: 'purpose', header: 'Purpose', sortValue: (r) => (r.is_transfer ? 'Transfer' : 'Purchase'), render: (r) => (r.is_transfer ? 'Transfer' : 'Purchase') },
      { key: 'status', header: 'Status', sortValue: statusText, render: statusText },
      { key: 'progress', header: '7-Dot Progress', render: (r) => (r.is_transfer ? '—' : <TankerTimeline journey={r.journey} variant="mini" onStepClick={() => handleOpenDrawer(r)} />) },
      { key: 'modified', header: 'Last Modified', sortValue: lastModified, render: lastModified },
    ];
  }, [serialById, unionName]);

  // Row colour by status: green once the tanker has exited, red when QC rejected, amber while it is in the plant
  const rowTone = (r: any): string => {
    if (r.is_transfer) return r.status === 'received' ? 'tk-row-green' : r.status === 'rejected' ? 'tk-row-red' : 'tk-row-amber';
    const st = r.journey?.tripStatus;
    if (st === 'exited') return 'tk-row-green';
    if (st === 'qc_rejected') return 'tk-row-red';
    if (!st || st === 'on_the_way') return 'tk-row-grey';
    return 'tk-row-amber';
  };

  return (
    <Page>
      {/* Page Title & Auto-refresh header */}
      <PageHeader title={<>Tanker Journey &amp; Plant Operations</>}>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '12px', color: '#64748b' }}>
            Last updated: <strong>{lastUpdated.toLocaleTimeString()}</strong>
          </span>
        </div></PageHeader>

      {error && <ErrorBanner message={error} onRetry={() => void fetchData()} />}

      {/* Interactive 7-stage plant sequence & live stage filter */}
      <TankerFlowAnimation
        chips={stats?.chips || {}}
        selectedStage={selectedStageChip}
        onSelectStage={(key) => handleChipClick(key)}
        records={records}
        inPlantCount={stats?.kpis?.in_plant_count ?? 0}
        waitingTooLongCount={stats?.kpis?.waiting_too_long_count ?? 0}
        qcRejectedCount={stats?.kpis?.qc_rejected_count ?? 0}
        totalTankersCount={stats?.kpis?.total_dispatched_count ?? records.length}
        teamUserCounts={teamUserCounts}
      />

      {/* 3. TABS WITH COUNTS */}
      <div
        className="tabs-header"
        style={{
          display: 'flex',
          borderBottom: '2px solid #e2e8f0',
          marginBottom: '16px',
          gap: '8px',
        }}
      >
        <button
          onClick={() => setActiveTab('all')}
          style={{
            padding: '10px 18px',
            border: 'none',
            background: 'none',
            fontSize: '14px',
            fontWeight: 700,
            cursor: 'pointer',
            color: activeTab === 'all' ? 'var(--primary)' : '#64748b',
            borderBottom: activeTab === 'all' ? '3px solid var(--primary)' : '3px solid transparent',
          }}
        >
          All ({stats?.tabs.all ?? 0})
        </button>

        <button
          onClick={() => setActiveTab('waiting')}
          style={{
            padding: '10px 18px',
            border: 'none',
            background: 'none',
            fontSize: '14px',
            fontWeight: 700,
            cursor: 'pointer',
            color: activeTab === 'waiting' ? 'var(--primary)' : '#64748b',
            borderBottom: activeTab === 'waiting' ? '3px solid var(--primary)' : '3px solid transparent',
          }}
        >
          Waiting ({stats?.tabs.waiting ?? 0})
        </button>

        <button
          onClick={() => setActiveTab('processed')}
          style={{
            padding: '10px 18px',
            border: 'none',
            background: 'none',
            fontSize: '14px',
            fontWeight: 700,
            cursor: 'pointer',
            color: activeTab === 'processed' ? 'var(--primary)' : '#64748b',
            borderBottom: activeTab === 'processed' ? '3px solid var(--primary)' : '3px solid transparent',
          }}
        >
          Processed ({stats?.tabs.processed ?? 0})
        </button>

        <button
          onClick={() => setActiveTab('rejected')}
          style={{
            padding: '10px 18px',
            border: 'none',
            background: 'none',
            fontSize: '14px',
            fontWeight: 700,
            cursor: 'pointer',
            color: activeTab === 'rejected' ? 'var(--primary)' : '#64748b',
            borderBottom: activeTab === 'rejected' ? '3px solid var(--primary)' : '3px solid transparent',
          }}
        >
          QC Rejected ({stats?.tabs.rejected ?? 0})
        </button>

        <button
          onClick={() => setActiveTab('cc')}
          style={{
            padding: '10px 18px',
            border: 'none',
            background: 'none',
            fontSize: '14px',
            fontWeight: 700,
            cursor: 'pointer',
            color: activeTab === 'cc' ? 'var(--primary)' : '#64748b',
            borderBottom: activeTab === 'cc' ? '3px solid var(--primary)' : '3px solid transparent',
          }}
        >
          Dairy to Dairy
        </button>
      </div>

      {activeTab === 'cc' ? <CcToCcRecords /> : (
      <DataTable
        singleLine
        filters={[
          { key: 'search', label: 'Search', type: 'text', value: searchQuery, onChange: setSearchQuery, placeholder: 'Tanker, seal, driver, gate pass…' },
          { key: 'bmc', label: 'BMC', type: 'select', value: selectedUnitId, onChange: setSelectedUnitId,
            options: [{ value: '', label: 'All BMCs' }, ...units.map((u) => ({ value: u.id, label: `${u.name} (${u.bmc_code})` }))] },
          { key: 'team', label: 'Team', type: 'select', value: waitingTeamFilter, onChange: setWaitingTeamFilter, options: [
            { value: '', label: 'All Teams' }, { value: 'gate', label: 'Gate' }, { value: 'qc', label: 'QC' },
            { value: 'unloading', label: 'Unloading' }, { value: 'transit', label: 'Transit' } ] },
          { key: 'period', label: 'Period', type: 'select', value: datePreset, onChange: (v) => setDatePreset(v as DatePreset), options: [
            { value: 'today', label: 'Today' }, { value: 'yesterday', label: 'Yesterday' }, { value: 'this_week', label: 'This Week' },
            { value: 'last_week', label: 'Last Week' }, { value: 'last_month', label: 'Last Month' }, { value: 'all', label: 'All Dates' },
            { value: 'custom', label: 'Custom…' } ] },
          { key: 'from', label: 'From', type: 'date', value: customFrom, onChange: setCustomFrom, max: customTo || undefined, hidden: datePreset !== 'custom' },
          { key: 'to', label: 'To', type: 'date', value: customTo, onChange: setCustomTo, min: customFrom || undefined, hidden: datePreset !== 'custom' },
        ]}
        filterActions={(
          <button
            type="button"
            onClick={handleExportMilkAck}
            disabled={!fromDate || !toDate || fromDate > toDate}
            className="btn btn-primary btn-sm"
            style={{ width: 'auto' }}
            title="Download the Milk ACK report for the selected dates"
          >
            Milk ACK Report (.xlsx)
          </button>
        )}
        loading={loading}
        rows={loading ? [] : tableRows}
        columns={columns}
        getRowKey={(r) => r.id}
        getRowClassName={rowTone}
        searchable={false}
        pageSize={20}
        pageSizeOptions={[20, 50, 100]}
        onRowClick={handleOpenDrawer}
        emptyMessage={
          loading
            ? 'Loading…'
            : activeTab === 'waiting'
            ? 'No tankers waiting. All caught up!'
            : activeTab === 'processed'
            ? 'No processed tankers found for the selected period.'
            : activeTab === 'rejected'
            ? 'No rejected tankers. Quality checks clean!'
            : 'No tanker records found.'
        }
      />
      )}

      {/* PART B: ROW DETAIL DRAWER */}
      <TankerDetailDrawer
        isOpen={drawerOpen}
        onClose={handleCloseDrawer}
        trip={selectedTrip}
        onTripUpdated={() => void fetchData()}
        isAdmin={true}
      />
      <TankerDetailsModal tripId={detailTripId} onClose={() => setDetailTripId(null)} />
    </Page>
  );
}
