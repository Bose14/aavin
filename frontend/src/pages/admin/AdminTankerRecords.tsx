import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import TankerDetailsModal from '../../components/TankerDetailsModal';
import api from '../../lib/api';
import { cachedGet, STALE } from '../../lib/cachedGet';
import { triggerBlobDownload, formatTime12 } from '../../lib/format';
import { DataTable } from '../../components/DataTable';
import { ErrorBanner } from '../../components/UiPrimitives';
import { useAuth } from '../../context/AuthContext';
import { useTranslation } from '../../context/LanguageContext';
import { buildTankerColumns, tankerRowTone } from '../../lib/tankerTable';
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
  const navigate = useNavigate();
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
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const unionName = profile?.dairy_units?.name || 'Namakkal';
  const serialById = useMemo(() => new Map<string, number>(tableRows.map((r, i) => [r.id, i + 1])), [tableRows]);
  const columns = useMemo(() => buildTankerColumns({ unionName, serialById, onOpen: handleOpenDrawer, lang }), [unionName, serialById, lang]);

  return (
    <Page>
      {/* Page Title & Auto-refresh header */}
      <PageHeader title={ta ? 'டேங்கர் பயணம் & ஆலை செயல்பாடுகள்' : <>Tanker Journey &amp; Plant Operations</>}>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '12px', color: '#64748b' }}>
            {ta ? 'கடைசியாக புதுப்பிக்கப்பட்டது:' : 'Last updated:'} <strong>{formatTime12(lastUpdated)}</strong>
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
          {ta ? 'அனைத்தும்' : 'All'} ({stats?.tabs.all ?? 0})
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
          {ta ? 'காத்திருப்பவை' : 'Waiting'} ({stats?.tabs.waiting ?? 0})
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
          {ta ? 'செயல்படுத்தப்பட்டது' : 'Processed'} ({stats?.tabs.processed ?? 0})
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
          {ta ? 'QC நிராகரிக்கப்பட்டது' : 'QC Rejected'} ({stats?.tabs.rejected ?? 0})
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
          {ta ? 'பண்ணை முதல் மெட்ரோ / யூனியன்' : 'Dairy to Metro / Union'}
        </button>
      </div>

      {activeTab === 'cc' ? <CcToCcRecords /> : (
      <DataTable
        tableOnMobile
        singleLine
        filters={[
          { key: 'search', label: ta ? 'தேடு' : 'Search', type: 'text', value: searchQuery, onChange: setSearchQuery, placeholder: ta ? 'டேங்கர், சீல், ஓட்டுநர், வாயில் சீட்டு…' : 'Tanker, seal, driver, gate pass…' },
          { key: 'bmc', label: ta ? 'பி.எம்.சி' : 'BMC', type: 'select', value: selectedUnitId, onChange: setSelectedUnitId,
            options: [{ value: '', label: ta ? 'அனைத்து பி.எம்.சி' : 'All BMCs' }, ...units.map((u) => ({ value: u.id, label: `${u.name} (${u.bmc_code})` }))] },
          { key: 'team', label: ta ? 'குழு' : 'Team', type: 'select', value: waitingTeamFilter, onChange: setWaitingTeamFilter, options: [
            { value: '', label: ta ? 'அனைத்து குழுக்கள்' : 'All Teams' }, { value: 'gate', label: ta ? 'நுழைவாயில்' : 'Gate' }, { value: 'qc', label: ta ? 'தரக்கட்டுப்பாடு (QC)' : 'QC' },
            { value: 'unloading', label: ta ? 'பால் இறக்குதல்' : 'Unloading' }, { value: 'transit', label: ta ? 'பயணம்' : 'Transit' } ] },
          { key: 'period', label: ta ? 'காலம்' : 'Period', type: 'select', value: datePreset, onChange: (v) => setDatePreset(v as DatePreset), options: [
            { value: 'today', label: ta ? 'இன்று' : 'Today' }, { value: 'yesterday', label: ta ? 'நேற்று' : 'Yesterday' }, { value: 'this_week', label: ta ? 'இந்த வாரம்' : 'This Week' },
            { value: 'last_week', label: ta ? 'கடந்த வாரம்' : 'Last Week' }, { value: 'last_month', label: ta ? 'கடந்த மாதம்' : 'Last Month' }, { value: 'all', label: ta ? 'அனைத்து தேதிகள்' : 'All Dates' },
            { value: 'custom', label: ta ? 'தேதி தேர்வு…' : 'Custom…' } ] },
          { key: 'from', label: ta ? 'தொடக்கம்' : 'From', type: 'date', value: customFrom, onChange: setCustomFrom, max: customTo || undefined, hidden: datePreset !== 'custom' },
          { key: 'to', label: ta ? 'முடிவு' : 'To', type: 'date', value: customTo, onChange: setCustomTo, min: customFrom || undefined, hidden: datePreset !== 'custom' },
        ]}
        filterActions={(<>
          <button
            type="button"
            onClick={() => navigate(`/admin/milk-ack?from=${fromDate}&to=${toDate}`)}
            disabled={!fromDate || !toDate || fromDate > toDate}
            className="btn btn-secondary btn-sm"
            style={{ width: 'auto' }}
          >
            {ta ? 'அறிக்கையைப் பார்' : 'View Milk ACK Report'}
          </button>
          <button
            type="button"
            onClick={handleExportMilkAck}
            disabled={!fromDate || !toDate || fromDate > toDate}
            className="btn btn-primary btn-sm"
            style={{ width: 'auto' }}
            title={ta ? 'தேர்ந்தெடுக்கப்பட்ட தேதிகளுக்கான பால் ஒப்புகை அறிக்கையைப் பதிவிறக்கவும்' : 'Download the Milk ACK report for the selected dates'}
          >
            {ta ? 'பால் ஒப்புகை அறிக்கை (.xlsx)' : 'Milk ACK Report (.xlsx)'}
          </button>
        </>)}
        loading={loading}
        rows={loading ? [] : tableRows}
        columns={columns}
        getRowKey={(r) => r.id}
        getRowClassName={tankerRowTone}
        searchable={false}
        pageSize={20}
        pageSizeOptions={[20, 50, 100]}
        onRowClick={handleOpenDrawer}
        emptyMessage={
          loading
            ? (ta ? 'ஏற்றுகிறது…' : 'Loading…')
            : activeTab === 'waiting'
            ? (ta ? 'காத்திருக்கும் டேங்கர்கள் இல்லை.' : 'No tankers waiting. All caught up!')
            : activeTab === 'processed'
            ? (ta ? 'தேர்ந்தெடுக்கப்பட்ட காலத்தில் செயல்படுத்தப்பட்ட டேங்கர்கள் இல்லை.' : 'No processed tankers found for the selected period.')
            : activeTab === 'rejected'
            ? (ta ? 'நிராகரிக்கப்பட்ட டேங்கர்கள் இல்லை.' : 'No rejected tankers. Quality checks clean!')
            : (ta ? 'டேங்கர் பதிவுகள் இல்லை.' : 'No tanker records found.')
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
