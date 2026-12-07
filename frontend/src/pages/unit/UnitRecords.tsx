import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import TankerDetailsModal from '../../components/TankerDetailsModal';
import ReceiptEntryModal from '../../components/ReceiptEntryModal';
import api from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useTranslation } from '../../context/LanguageContext';
import { formatLitres } from '../../lib/format';
import { buildTankerColumns, tankerRowTone } from '../../lib/tankerTable';
import { DataTable } from '../../components/DataTable';
import { ErrorBanner } from '../../components/UiPrimitives';
import { Page, PageHeader } from '../../components/PageLayout';

type Tab = 'all' | 'transit' | 'inside_plant' | 'completed' | 'rejected';
const TABS: Array<[Tab, string]> = [['all', 'All'], ['transit', 'On the Way'], ['inside_plant', 'Inside Plant'], ['completed', 'Completed'], ['rejected', 'QC Rejected']];

const kindOf = (r: any): Exclude<Tab, 'all'> => {
  const st = r.journey?.tripStatus || r.trip_status;
  if (r.journey?.isQcRejected || r.qc_status === 'rejected') return 'rejected';
  if (st === 'exited') return 'completed';
  if (st === 'on_the_way') return 'transit';
  return 'inside_plant';
};

/** BMC login: dispatch a tanker, and below it the tankers this BMC has sent. Click a row for the full details. */
export default function UnitRecords() {
  const { profile } = useAuth();
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const tabs: Array<[Tab, string]> = ta
    ? [['all', 'அனைத்தும்'], ['transit', 'வழியில்'], ['inside_plant', 'ஆலைக்குள்'], ['completed', 'முடிந்தது'], ['rejected', 'QC நிராகரிப்பு']]
    : TABS;
  const [searchParams] = useSearchParams();
  const [detailTripId, setDetailTripId] = useState<string | null>(null);
  const [showDispatch, setShowDispatch] = useState(false);
  const [notice, setNotice] = useState('');
  const [records, setRecords] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [from, setFrom] = useState(() => searchParams.get('from') || '');
  const [to, setTo] = useState(() => searchParams.get('to') || '');
  const [tab, setTab] = useState<Tab>(() => (searchParams.get('status') as Tab) || 'all');

  const fetchRecords = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const params: Record<string, string> = { status: 'all' };
      if (from) params.from = from;
      if (to) params.to = to;
      const res = await api.get<any[]>('/tanker', { params });
      setRecords(res.data || []);
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Failed to load tanker records');
    } finally { setLoading(false); }
  }, [from, to]);
  useEffect(() => { void fetchRecords(); }, [fetchRecords]);

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: records.length, transit: 0, inside_plant: 0, completed: 0, rejected: 0 };
    for (const r of records) c[kindOf(r)]++;
    return c;
  }, [records]);

  const rows = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return records.filter((r) => {
      if (tab !== 'all' && kindOf(r) !== tab) return false;
      if (!q) return true;
      return [r.tanker_number, r.dc_number || r.stage_data?.dc_number, r.driver_name, r.destination, r.seal_number].some((v) => String(v ?? '').toLowerCase().includes(q));
    });
  }, [records, tab, searchQuery]);

  const dispatched = rows.reduce((s, r) => s + (Number(r.quantity_dispatched) || 0), 0);
  const unionName = profile?.dairy_units?.name || 'Namakkal';
  const serialById = useMemo(() => new Map<string, number>(rows.map((r, i) => [r.id, i + 1])), [rows]);
  const columns = useMemo(
    () => buildTankerColumns({ unionName, serialById, onOpen: (r) => setDetailTripId(String(r.id)), lang }),
    [unionName, serialById, lang],
  );

  return (
    <Page>
      <PageHeader title={<>{profile?.bmcs ? `${profile.bmcs.name} · ${profile.bmcs.bmc_code} — ` : ''}{ta ? 'டேங்கர் அனுப்புதல்' : 'Tanker Dispatch'}</>}>
        <div className="header-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowDispatch(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '34px', padding: '0 14px' }}>
            <span>+</span> {ta ? 'பி.எம்.சி-கள் முதல் பால் பண்ணை டேங்கர் அனுப்புதல் படிவம்' : 'BMCs to Dairy Tanker Dispatch Form'}
          </button>
        </div>
      </PageHeader>

      {notice && <div style={{ background: '#dcfce7', color: '#166534', padding: '8px 12px', borderRadius: 6, margin: '0 0 0.75rem', fontSize: '0.88rem' }}>{notice}</div>}
      {error && <ErrorBanner message={error} onRetry={fetchRecords} />}

      <div style={{ display: 'flex', borderBottom: '2px solid #e2e8f0', marginBottom: '1rem', gap: 8, overflowX: 'auto' }}>
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            style={{
              padding: '8px 14px', border: 'none', background: 'none', fontSize: '0.88rem', fontWeight: 700, cursor: 'pointer',
              color: tab === key ? (key === 'rejected' ? '#dc2626' : 'var(--primary)') : '#64748b',
              borderBottom: `3px solid ${tab === key ? (key === 'rejected' ? '#dc2626' : 'var(--primary)') : 'transparent'}`,
            }}
          >
            {label} ({counts[key]})
          </button>
        ))}
      </div>

      <DataTable
        singleLine
        filters={[
          { key: 'search', label: ta ? 'தேடு' : 'Search', type: 'text', value: searchQuery, onChange: setSearchQuery, placeholder: ta ? 'டேங்கர், DC, ஓட்டுநர், சீல்…' : 'Tanker, DC, driver, seal…' },
          { key: 'from', label: ta ? 'தொடக்கம்' : 'From', type: 'date', value: from, onChange: setFrom },
          { key: 'to', label: ta ? 'முடிவு' : 'To', type: 'date', value: to, onChange: setTo },
        ]}
        filterActions={(
          <>
            <span style={{ fontSize: '0.82rem', color: '#475569', marginRight: 8 }}>{ta ? 'அனுப்பப்பட்டது:' : 'Dispatched:'} <strong>{formatLitres(dispatched, 1)}</strong></span>
          </>
        )}
        loading={loading}
        rows={loading ? [] : rows}
        columns={columns}
        getRowKey={(r) => r.id}
        getRowClassName={tankerRowTone}
        onRowClick={(r) => setDetailTripId(String(r.id))}
        searchable={false}
        pageSize={20}
        pageSizeOptions={[20, 50, 100]}
        emptyMessage={loading ? (ta ? 'ஏற்றுகிறது…' : 'Loading…') : (ta ? 'தேர்ந்தெடுக்கப்பட்ட வடிகட்டலுக்கு அனுப்பப்பட்ட டேங்கர்கள் இல்லை.' : 'No tankers dispatched for the selected filter.')}
      />

      <TankerDetailsModal tripId={detailTripId} onClose={() => setDetailTripId(null)} />
      {showDispatch && (
        <ReceiptEntryModal mode="bmc" onClose={() => setShowDispatch(false)} onSuccess={(m) => { setNotice(m); void fetchRecords(); }} />
      )}
    </Page>
  );
}
