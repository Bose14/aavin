import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useTranslation } from '../../context/LanguageContext';
import { chartRange, lookupRate, milkTypeLabel } from '../../lib/rateChart';
import type { RateChartGrid } from '../../lib/rateChart';
import {
  formatDateDDMMYYYY,
  formatFatSnf,
  formatINR,
  formatLitres,
  getLocalTodayIso,
  triggerBlobDownload,
} from '../../lib/format';
import {
  enqueueOfflineMilkEntry,
  listOfflineMilkEntries,
  syncOfflineMilkEntries,
} from '../../lib/offlineQueue';
import { ConfirmDialog, StatusBadge } from '../../components/UiPrimitives';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface ExistingEntry {
  id: string;
  date: string;
  shift: 'AM' | 'PM';
}

interface BmcOption {
  id: string;
  name: string;
  bmc_code: string;
}

interface RecentEntry {
  id: string;
  bmc_id?: string;
  date: string;
  shift: 'AM' | 'PM';
  dispatch_date?: string | null;
  temperature?: number | null;
  quantity_litres: number;
  fat_pct: number;
  snf_pct: number;
  rate_per_litre: number;
  status?: string;
  is_locked?: boolean;
  bmcs?: { name: string; bmc_code: string } | null;
}

interface RowInput {
  litres: string;
  fat: string;
  snf: string;
}

const EMPTY_ROW: RowInput = { litres: '', fat: '', snf: '' };

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

const num = (v: string) => (v.trim() === '' ? NaN : Number(v));
const round2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number, d = 2) => n.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });


/** The rate chart for the BMC's milk on the entry date: undefined while loading, null when none is set. */
type ChartState = RateChartGrid | null | undefined;

/** Validates the shift's litres / fat / SNF and works out LR, rate, amount, Lt Fat and Lt SNF. */
function evaluateRow(r: RowInput, chart: ChartState) {
  const litres = num(r.litres);
  const fat = num(r.fat);
  const snf = num(r.snf);
  const touched = r.litres.trim() !== '' || r.fat.trim() !== '' || r.snf.trim() !== '';
  let problem = '';
  let rate = 0;
  if (!(litres > 0)) problem = 'Enter litres';
  else if (!Number.isFinite(fat)) problem = 'Enter fat %';
  else if (!Number.isFinite(snf)) problem = 'Enter SNF %';
  else if (chart === undefined) problem = 'Loading rate chart…';
  else if (chart === null) problem = 'No rate chart for this date. Ask the admin to add one.';
  else {
    const found = lookupRate(chart, fat, snf);
    if (found == null) {
      const g = chartRange(chart);
      problem = `No rate for this Fat/SNF. Chart covers Fat ${formatFatSnf(g.fatMin)}–${formatFatSnf(g.fatMax)}, SNF ${formatFatSnf(g.snfMin)}–${formatFatSnf(g.snfMax)}`;
    } else rate = found;
  }
  const ok = !problem;
  return {
    touched,
    ok,
    problem,
    litres: ok ? litres : 0,
    fat: ok ? fat : 0,
    snf: ok ? snf : 0,
    ltFat: ok ? Math.round(litres * fat * 10) / 1000 : 0,
    ltSnf: ok ? Math.round(litres * snf * 10) / 1000 : 0,
    // Lactometer reading implied by fat and SNF: SNF = LR/4 + 0.2 x Fat + 0.36
    lr: ok ? Math.round(4 * (snf - 0.2 * fat - 0.36) * 10) / 10 : 0,
    rate: ok ? rate : 0,
    amount: ok ? round2(litres * rate) : 0,
  };
}

export default function MilkEntry() {
  const { profile } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isAdmin = profile?.role === 'admin';
  const bmcId = profile?.bmc_id ?? null;

  // Admin BMC management
  const [bmcs, setBmcs] = useState<BmcOption[]>([]);
  const [selectedBmcFilter, setSelectedBmcFilter] = useState<string>('');
  const [entryBmcId, setEntryBmcId] = useState<string>('');

  const [date, setDate] = useState(() => getLocalTodayIso());
  const [shift, setShift] = useState<'AM' | 'PM'>(() => (new Date().getHours() < 12 ? 'AM' : 'PM'));
  const [dispatchDate, setDispatchDate] = useState('');
  const [dispatchTouched, setDispatchTouched] = useState(false);
  const [temperature, setTemperature] = useState('');

  const [chart, setChart] = useState<ChartState>(undefined);
  const [milkType, setMilkType] = useState<string>('COW');
  const [row, setRow] = useState<RowInput>(EMPTY_ROW);

  const [showModal, setShowModal] = useState(() => Boolean(searchParams.get('editId')));
  const [recent, setRecent] = useState<RecentEntry[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const recentRef = useRef<RecentEntry[]>([]);
  recentRef.current = recent;
  const [search, setSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<RecentEntry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(() => searchParams.get('editId'));
  const [existingForSlot, setExistingForSlot] = useState<ExistingEntry | null>(null);
  const [offlineCount, setOfflineCount] = useState(() => listOfflineMilkEntries().length);

  // Bulk Template Import State for Admin
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    inserted: number;
    overridden?: number;
    skipped: number;
    errors: Array<{ row: number; error: string }>;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [savedBanner, setSavedBanner] = useState<{
    id: string | null;
    offline: boolean;
    message: string;
    canUndo: boolean;
  } | null>(null);

  // Load BMCs if admin
  useEffect(() => {
    if (isAdmin) {
      api.get<BmcOption[]>('/bmcs')
        .then(res => {
          const list = res.data || [];
          setBmcs(list);
          if (list.length > 0 && !entryBmcId) {
            setEntryBmcId(list[0].id);
          }
        })
        .catch(() => {});
    }
  }, [isAdmin]);

  // Dispatch date follows the collection date until the operator changes it:
  // morning milk usually goes the same day, evening milk the next day.
  useEffect(() => {
    if (!dispatchTouched) setDispatchDate(addDays(date, shift === 'PM' ? 1 : 0));
  }, [date, shift, dispatchTouched]);

  useEffect(() => {
    if (!savedBanner?.canUndo) return;
    const timer = window.setTimeout(() => {
      setSavedBanner(prev => (prev ? { ...prev, canUndo: false } : null));
    }, 5 * 60 * 1000);
    return () => window.clearTimeout(timer);
  }, [savedBanner?.id, savedBanner?.canUndo]);

  useEffect(() => {
    const refresh = () => setOfflineCount(listOfflineMilkEntries().length);
    window.addEventListener('aavin-offline-queue-changed', refresh);
    return () => window.removeEventListener('aavin-offline-queue-changed', refresh);
  }, []);

  const activeBmcId = isAdmin ? (entryBmcId || (bmcs[0]?.id ?? undefined)) : (bmcId ?? undefined);

  // The rate chart that prices this BMC's milk on the entry date
  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    let cancelled = false;
    setChart(undefined);
    api.get<{ milk_type: string; chart: (RateChartGrid & { id: string }) | null }>('/rates/chart', { params: { date, bmc_id: activeBmcId } })
      .then(res => { if (!cancelled) { setMilkType(res.data.milk_type); setChart(res.data.chart); } })
      .catch(() => { if (!cancelled) setChart(null); });
    return () => { cancelled = true; };
  }, [date, activeBmcId]);

  const fetchRecent = useCallback(async () => {
    try {
      const from = addDays(getLocalTodayIso(), -60);
      const to = addDays(getLocalTodayIso(), 2);
      const params: Record<string, string> = { from, to };
      if (isAdmin && selectedBmcFilter) {
        params.bmc_id = selectedBmcFilter;
      }
      const res = await api.get<RecentEntry[]>('/milk', { params });
      setRecent(res.data || []);
    } catch {
      // the list is a convenience; the form still works without it
    } finally {
      setListLoading(false);
    }
  }, [isAdmin, selectedBmcFilter]);

  useEffect(() => {
    void fetchRecent();
  }, [fetchRecent]);

  // Open an entry for editing (taken from the register; fetched when it is not in the list yet)
  const loadForEdit = useCallback(async (entryId: string) => {
    setError('');
    try {
      let entry = recentRef.current.find(r => String(r.id) === String(entryId));
      if (!entry) {
        const res = await api.get<RecentEntry[]>('/milk', { params: { from: addDays(getLocalTodayIso(), -400), to: addDays(getLocalTodayIso(), 2) } });
        entry = (res.data || []).find(r => String(r.id) === String(entryId));
      }
      if (!entry) { setError('Could not find this entry.'); return; }
      setEditingId(String(entry.id));
      setDate(entry.date);
      setShift(entry.shift);
      if (entry.bmc_id) setEntryBmcId(entry.bmc_id);
      setDispatchTouched(true);
      setDispatchDate(entry.dispatch_date ?? entry.date);
      setTemperature(entry.temperature != null ? String(entry.temperature) : '');
      setRow({ litres: String(entry.quantity_litres), fat: String(entry.fat_pct), snf: String(entry.snf_pct) });
      setShowModal(true);
    } catch {
      setError('Could not load this entry.');
    }
  }, []);

  useEffect(() => {
    const editIdParam = searchParams.get('editId');
    if (editIdParam) loadForEdit(editIdParam);
  }, [searchParams, loadForEdit]);

  // Duplicate (date, shift) detection
  useEffect(() => {
    if (editingId || !date || !shift) {
      setExistingForSlot(null);
      return;
    }
    let cancelled = false;
    const params: Record<string, string> = { from: date, to: date, shift };
    if (isAdmin && activeBmcId) {
      params.bmc_id = activeBmcId;
    }
    api.get<ExistingEntry[]>('/milk', { params })
      .then(res => {
        if (cancelled) return;
        setExistingForSlot(res.data.find(r => r.date === date && r.shift === shift) ?? null);
      })
      .catch(() => { if (!cancelled) setExistingForSlot(null); });
    return () => { cancelled = true; };
  }, [date, shift, editingId, isAdmin, activeBmcId]);

  // Calculations and checks for this shift's entry
  const calc = useMemo(() => evaluateRow(row, chart), [row, chart]);
  const tempNum = temperature.trim() === '' ? null : Number(temperature);
  const isFormValid =
    Boolean(date) &&
    calc.ok &&
    (tempNum === null || Number.isFinite(tempNum)) &&
    !existingForSlot;

  const resetForNext = (flipShift = false) => {
    setEditingId(null);
    setExistingForSlot(null);
    setRow(EMPTY_ROW);
    setTemperature('');
    setDispatchTouched(false);
    if (flipShift) {
      if (shift === 'AM') setShift('PM');
      else {
        setShift('AM');
        setDate(addDays(date, 1));
      }
    }
  };

  const submitEntry = async (addNext: boolean) => {
    if (!isFormValid) return;
    setError('');
    setLoading(true);

    const payload: any = {
      date,
      shift,
      dispatch_date: dispatchDate || undefined,
      temperature: tempNum ?? undefined,
      quantity_litres: round2(calc.litres),
      fat_pct: round2(calc.fat),
      snf_pct: round2(calc.snf),
    };
    if (isAdmin && activeBmcId) {
      payload.bmc_id = activeBmcId;
    }

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine && !editingId) {
        enqueueOfflineMilkEntry(payload);
        setSavedBanner({ id: null, offline: true, message: t('pendingSync'), canUndo: false });
        resetForNext(addNext);
        if (!addNext) setShowModal(false);
        setLoading(false);
        return;
      }

      if (editingId) {
        await api.patch(`/milk/${editingId}`, payload);
        setSavedBanner({
          id: editingId,
          offline: false,
          message: `Updated ${shift} entry for ${formatDateDDMMYYYY(date)}.`,
          canUndo: true,
        });
        resetForNext(addNext);
        if (!addNext) closeModal();
        void fetchRecent();
      } else {
        const res = await api.post<ExistingEntry>('/milk', payload);
        setSavedBanner({ id: res.data.id, offline: false, message: t('savedUndoBanner'), canUndo: true });
        resetForNext(addNext);
        if (!addNext) setShowModal(false);
        void fetchRecent();
      }
    } catch (err: unknown) {
      const axiosErr = err as {
        response?: { status?: number; data?: { error?: string } };
        message?: string;
      };
      if (!axiosErr.response && !editingId) {
        enqueueOfflineMilkEntry(payload);
        setSavedBanner({ id: null, offline: true, message: t('pendingSync'), canUndo: false });
        resetForNext(addNext);
        if (!addNext) setShowModal(false);
      } else if (axiosErr.response?.status === 409) {
        setError(axiosErr.response.data?.error || `Entry for ${formatDateDDMMYYYY(date)} (${shift}) already exists.`);
      } else {
        setError(axiosErr.response?.data?.error || axiosErr.message || 'Submission failed');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitEntry(false);
  };

  const handleUndo = async () => {
    if (!savedBanner?.id) return;
    try {
      await api.delete(`/milk/${savedBanner.id}`);
      setSavedBanner(null);
      setError('');
      void fetchRecent();
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Could not undo entry');
    }
  };

  const handleSyncOffline = async () => {
    const res = await syncOfflineMilkEntries();
    if (res.failed.length > 0) setError(res.failed.map(f => f.error).join('; '));
  };

  // Download constant template file for Admin bulk processing
  const handleDownloadTemplate = (format: 'xlsx' | 'csv' = 'xlsx') => {
    const filename = format === 'csv' ? 'daily_milk_entry_template.csv' : 'daily_milk_entry_template.xlsx';
    void triggerBlobDownload('/export/milk/template', { format }, filename);
  };

  // Import and process template file for daily milk entry
  const handleImportFile = async (file: File | null) => {
    if (!file) return;
    setImporting(true);
    setError('');
    setImportResult(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });

      const res = await api.post<{
        inserted: number;
        overridden?: number;
        skipped: number;
        errors: Array<{ row: number; error: string }>;
      }>('/milk/bulk', {
        fileBase64: base64,
        bmc_id: selectedBmcFilter || entryBmcId || undefined,
      });

      setImportResult(res.data);
      if (res.data.inserted > 0 || (res.data.overridden ?? 0) > 0) {
        void fetchRecent();
      }
    } catch (err: any) {
      setError(err.response?.data?.error || err.message || 'Failed to process import file');
    } finally {
      setImporting(false);
    }
  };

  const openCreate = () => {
    resetForNext(false);
    setError('');
    setShowModal(true);
  };

  const closeModal = () => {
    resetForNext(false);
    setError('');
    setShowModal(false);
    const basePath = isAdmin ? '/admin/milk-entry' : '/bmc/milk-entry';
    if (searchParams.get('editId')) navigate(basePath, { replace: true });
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/milk/${deleteTarget.id}`);
      setDeleteTarget(null);
      void fetchRecent();
    } catch (err: unknown) {
      const e = err as { response?: { data?: { error?: string } }; message?: string };
      setError(e.response?.data?.error || e.message || 'Failed to delete entry');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const unitLabel = profile?.bmcs ? `${profile.bmcs.name} · ${profile.bmcs.bmc_code}` : null;

  const q = search.trim().toLowerCase();
  const filteredRecent = recent.filter(r => {
    const matchSearch =
      !q ||
      formatDateDDMMYYYY(r.date).includes(q) ||
      r.date.includes(q) ||
      (r.shift === 'AM' ? 'morning' : 'evening').includes(q) ||
      (r.bmcs?.name && r.bmcs.name.toLowerCase().includes(q)) ||
      (r.bmcs?.bmc_code && r.bmcs.bmc_code.toLowerCase().includes(q));
    const matchBmc = !selectedBmcFilter || r.bmc_id === selectedBmcFilter;
    return matchSearch && matchBmc;
  });

  // Gate-screen look: slate sheet table, label-left forms, dark title bar
  const th = { padding: '10px 12px' } as const;
  const td = { padding: '10px 12px' } as const;
  const rowLabel = { width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' } as const;
  const smallInput = {
    height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3,
  } as const;

  return (
    <Page>
      <PageHeader
        title={<>Daily Milk Entry {isAdmin ? '(Admin Portal)' : '(BMC Collection)'}</>}
        subtitle={<>
          {isAdmin ? (
            <div style={{ fontSize: '0.85rem', color: '#64748b', fontWeight: 600, marginTop: '2px' }}>
              Dairy Central Administration · Import &amp; Record Daily Milk Collection for BMCs
            </div>
          ) : unitLabel && (
            <div style={{ fontSize: '0.85rem', color: '#64748b', fontWeight: 600, marginTop: '2px' }}>
              {unitLabel}
            </div>
          )}
        </>}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          {offlineCount > 0 && (
            <>
              <StatusBadge tone="amber">{t('pendingSync')} ({offlineCount})</StatusBadge>
              <button type="button" className="btn-secondary btn-sm" onClick={handleSyncOffline}>{t('syncNow')}</button>
            </>
          )}
          <button
            type="button"
            onClick={openCreate}
            className="btn btn-primary"
            style={{ height: '38px', padding: '0 1rem', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.88rem', fontWeight: 600 }}
          >
            + New Milk Entry
          </button>
        </div></PageHeader>

      {!showModal && error && <p className="auth-error" style={{ marginBottom: '1rem' }}>{error}</p>}
      {savedBanner && (
        <div className={savedBanner.offline ? 'warning-banner' : 'success-banner'} style={{ marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <span><strong>{savedBanner.offline ? t('pendingSync') : savedBanner.message}</strong></span>
          <span style={{ display: 'flex', gap: '0.5rem' }}>
            {isAdmin && savedBanner.id && savedBanner.canUndo && (
              <>
                <button type="button" className="btn-secondary btn-sm" onClick={() => loadForEdit(savedBanner.id!)}>{t('editEntry')}</button>
                <button type="button" className="btn-danger btn-sm" onClick={handleUndo}>{t('undoSave')}</button>
              </>
            )}
            <button type="button" onClick={() => setSavedBanner(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#166534' }}>✕</button>
          </span>
        </div>
      )}

      {/* Admin Constant Template File & Bulk Processing Section */}
      {isAdmin && (
        <div className="card" style={{ marginBottom: '1.25rem', padding: '1.25rem 1.5rem', background: '#f8fafc', border: '1.5px solid #e2e8f0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#0f172a' }}>
                  Constant Template File &amp; Daily Milk Import
                </h3>
              </div>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.84rem', color: '#64748b' }}>
                Download the constant template file, fill in the daily milk collection entries for any BMC, and import to process automatically.
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleDownloadTemplate('xlsx')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                Download Template (.xlsx)
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleDownloadTemplate('csv')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                Download Template (.csv)
              </button>
              <label
                className="btn btn-primary btn-sm"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: importing ? 'not-allowed' : 'pointer',
                  opacity: importing ? 0.7 : 1,
                  margin: 0,
                }}
              >
                {importing ? 'Processing File…' : 'Import & Process File'}
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  style={{ display: 'none' }}
                  disabled={importing}
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    e.target.value = '';
                    void handleImportFile(file);
                  }}
                />
              </label>
            </div>
          </div>

          {importResult && (
            <div
              className={importResult.skipped > 0 ? 'warning-banner' : 'success-banner'}
              style={{ marginTop: '1rem', marginBottom: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
            >
              <div>
                <strong>Daily Milk Import Result:</strong> {importResult.inserted} new {importResult.inserted === 1 ? 'entry' : 'entries'} added{(importResult.overridden ?? 0) > 0 ? `, ${importResult.overridden} existing ${importResult.overridden === 1 ? 'entry' : 'entries'} overridden with the imported values` : ''}.
                {importResult.skipped > 0 && (
                  <>
                    <span style={{ marginLeft: 8 }}>({importResult.skipped} skipped)</span>
                    <ul style={{ marginTop: 6, paddingLeft: 18, fontSize: '0.82rem' }}>
                      {importResult.errors.slice(0, 8).map((er, i) => (
                        <li key={i}>Row {er.row}: {er.error}</li>
                      ))}
                      {importResult.errors.length > 8 && (
                        <li>...and {importResult.errors.length - 8} more errors</li>
                      )}
                    </ul>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setImportResult(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: '1rem' }}
              >
                ✕
              </button>
            </div>
          )}
        </div>
      )}

      <div
        className="card card-body" style={{ minHeight: '350px' }}
      >
        <div style={{ marginBottom: '0.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#1e293b' }}>
            {isAdmin ? 'Daily Milk Collection Register' : 'BMC Milk Collection Register'} ({filteredRecent.length} Entries)
          </h3>

          {/* Admin BMC Selector Filter */}
          {isAdmin && bmcs.length > 0 && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#475569' }}>Filter by BMC:</span>
              <select
                value={selectedBmcFilter}
                onChange={(e) => setSelectedBmcFilter(e.target.value)}
                style={{
                  height: 32,
                  padding: '2px 10px',
                  border: '1.5px solid #cbd5e1',
                  borderRadius: 6,
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  backgroundColor: '#ffffff',
                }}
              >
                <option value="">All BMCs ({recent.length})</option>
                {bmcs.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.bmc_code})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '1rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#334155' }}>Search Entries:</span>
          <input
            type="text"
            placeholder={isAdmin ? "Filter by BMC name, code, date, Shift..." : "Filter by date, Morning / Evening..."}
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: 280, height: 32, padding: '4px 10px', border: '1px solid #cbd5e1', borderRadius: 4, fontSize: '0.85rem' }}
          />
          {search && (
            <button type="button" onClick={() => setSearch('')} style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', fontSize: '0.85rem' }}>
              Clear
            </button>
          )}
        </div>

        {listLoading ? (
          <div style={{ padding: '3rem 1rem', display: 'flex', justifyContent: 'center' }}>
            <LoadingSpinner size="lg" label="Loading entries…" />
          </div>
        ) : filteredRecent.length === 0 ? (
          <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
            
            <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '1.1rem' }}>No milk entries yet</div>
            <p style={{ fontSize: '0.85rem', margin: '0.4rem 0' }}>
              {isAdmin
                ? 'Import entries using the constant template file or click “+ New Milk Entry” to add one manually.'
                : 'Click “+ New Milk Entry” to record a morning or evening collection.'}
            </p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                  {isAdmin && <th style={th}>BMC / UNIT</th>}
                  <th style={th}>COLLECTION DATE</th>
                  <th style={th}>SHIFT</th>
                  <th style={th}>DISPATCH DATE</th>
                  <th style={th}>LITRES</th>
                  <th style={th}>FAT / SNF</th>
                  <th style={th}>RATE</th>
                  <th style={th}>AMOUNT</th>
                  <th style={th}>STATUS</th>
                  {isAdmin && <th style={{ ...th, textAlign: 'right' }}>ACTION</th>}
                </tr>
              </thead>
              <tbody>
                {filteredRecent.map(r => (
                  <tr
                    key={r.id}
                    onClick={() => { if (isAdmin && !r.is_locked) loadForEdit(r.id); }}
                    style={{ borderBottom: '1px solid #f1f5f9', cursor: isAdmin && !r.is_locked ? 'pointer' : 'default', backgroundColor: '#ffffff' }}
                    onMouseEnter={e => (e.currentTarget.style.backgroundColor = '#f8fafc')}
                    onMouseLeave={e => (e.currentTarget.style.backgroundColor = '#ffffff')}
                  >
                    {isAdmin && (
                      <td style={{ ...td, fontWeight: 700, color: 'var(--primary)' }}>
                        {r.bmcs?.name || '—'}
                        {r.bmcs?.bmc_code && (
                          <span style={{ fontSize: '0.75rem', color: '#64748b', display: 'block', fontWeight: 500 }}>
                            {r.bmcs.bmc_code}
                          </span>
                        )}
                      </td>
                    )}
                    <td style={{ ...td, fontWeight: 700, color: '#0f172a' }}>
                      <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '2px 8px', borderRadius: 3 }}>
                        {formatDateDDMMYYYY(r.date)}
                      </span>
                    </td>
                    <td style={{ ...td, color: '#334155' }}>{r.shift === 'AM' ? 'Morning' : 'Evening'}</td>
                    <td style={{ ...td, color: '#475569' }}>{r.dispatch_date ? formatDateDDMMYYYY(r.dispatch_date) : '—'}</td>
                    <td style={{ ...td, fontWeight: 700, color: '#0f172a' }}>{formatLitres(Number(r.quantity_litres), 1)}</td>
                    <td style={{ ...td, color: '#475569' }}>{formatFatSnf(Number(r.fat_pct))}% / {formatFatSnf(Number(r.snf_pct))}%</td>
                    <td style={{ ...td, color: '#475569' }}>₹{Number(r.rate_per_litre).toFixed(2)}</td>
                    <td style={{ ...td, fontWeight: 700, color: '#0f172a' }}>{formatINR(Number(r.quantity_litres) * Number(r.rate_per_litre))}</td>
                    <td style={td}>
                      <StatusBadge tone={r.status === 'verified' ? 'green' : 'amber'}>{r.status === 'verified' ? 'Verified' : 'Submitted'}</StatusBadge>
                    </td>
                    {isAdmin && (
                      <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          disabled={Boolean(r.is_locked)}
                          onClick={e => { e.stopPropagation(); loadForEdit(r.id); }}
                          className="btn btn-primary btn-sm"
                          style={{ fontWeight: 700, padding: '4px 12px', marginRight: 6 }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(r.is_locked)}
                          onClick={e => { e.stopPropagation(); setDeleteTarget(r); }}
                          className="btn-danger btn-sm"
                        >
                          Delete
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showModal && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(2px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '1rem',
          }}
          onClick={closeModal}
        >
          <div
            style={{
              backgroundColor: '#ffffff', borderRadius: 8, width: '100%', maxWidth: 820, maxHeight: '92vh',
              display: 'flex', flexDirection: 'column', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)', overflow: 'hidden',
            }}
            onClick={e => e.stopPropagation()}
          >
            <div
              style={{
                backgroundColor: '#52525b', color: '#ffffff', padding: '0.5rem 1rem', fontSize: '0.88rem', fontWeight: 700,
                letterSpacing: '0.04em', textTransform: 'uppercase', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              }}
            >
              <span>{editingId ? 'EDIT MILK COLLECTION DETAILS' : 'MILK COLLECTION DETAILS'}</span>
              <button type="button" onClick={closeModal} style={{ background: 'none', border: 'none', color: '#ffffff', fontSize: '1.2rem', cursor: 'pointer' }}>
                ✕
              </button>
            </div>

            <div className="sheet-modal-body" style={{ padding: '1.25rem 1.5rem', overflowY: 'auto' }}>
              {existingForSlot && (
                <div className="warning-banner" role="alert" style={{ marginBottom: '1rem' }}>
                  <span>
                    A {shift === 'AM' ? 'Morning (AM)' : 'Evening (PM)'} entry for <strong>{formatDateDDMMYYYY(date)}</strong> already exists.{isAdmin ? ' Edit it?' : ' Only Admin can modify existing entries.'}
                  </span>
                  {isAdmin && (
                    <button type="button" className="btn-primary" style={{ width: 'auto' }} onClick={() => loadForEdit(existingForSlot.id)}>
                      {t('editEntry')}
                    </button>
                  )}
                </div>
              )}

              <form onSubmit={handleSubmit}>
                <div className="fl-row" style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={rowLabel}>Source BMC {isAdmin && <span style={{ color: '#ef4444' }}>*</span>}</label>
                  {isAdmin ? (
                    <select
                      value={entryBmcId}
                      onChange={(e) => setEntryBmcId(e.target.value)}
                      disabled={Boolean(editingId)}
                      style={{ ...smallInput, width: 280, backgroundColor: '#ffffff', fontWeight: 600 }}
                    >
                      {bmcs.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.bmc_code})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '2px 8px', borderRadius: 3, fontWeight: 700, fontSize: '0.85rem', color: '#1e293b' }}>
                      {unitLabel ?? '—'}
                    </span>
                  )}
                </div>

                <div className="fl-row" style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={rowLabel}>Collection Date <span style={{ color: '#ef4444' }}>*</span></label>
                  <input type="date" required value={date} onChange={e => setDate(e.target.value)} disabled={Boolean(editingId)} style={{ ...smallInput, width: 170 }} />
                  <span style={{ marginLeft: 10, fontSize: '0.8rem', color: '#64748b' }}>({formatDateDDMMYYYY(date)})</span>
                </div>

                <div className="fl-row" style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={rowLabel}>Shift <span style={{ color: '#ef4444' }}>*</span></label>
                  <select
                    value={shift}
                    onChange={e => setShift(e.target.value as 'AM' | 'PM')}
                    disabled={Boolean(editingId)}
                    style={{ ...smallInput, width: 170, backgroundColor: '#ffffff' }}
                  >
                    <option value="AM">{t('morningShift')}</option>
                    <option value="PM">{t('eveningShift')}</option>
                  </select>
                </div>

                <div className="fl-row" style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={rowLabel}>Dispatch Date</label>
                  <input
                    type="date"
                    value={dispatchDate}
                    min={date}
                    onChange={e => { setDispatchTouched(true); setDispatchDate(e.target.value); }}
                    style={{ ...smallInput, width: 170 }}
                  />
                </div>

                <div className="fl-row" style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={rowLabel}>Temperature(°C)</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.1"
                    value={temperature}
                    onChange={e => setTemperature(e.target.value)}
                    placeholder="e.g. 4.5"
                    style={{ ...smallInput, width: 150 }}
                  />
                </div>

                <div style={{ marginTop: '1.5rem', borderTop: '1px solid #e2e8f0', paddingTop: '1rem' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#334155', marginBottom: '0.75rem' }}>
                    Milk Collected
                    <span style={{ fontWeight: 400, fontSize: '0.8rem', color: '#64748b', marginLeft: 10 }}>
                      {milkTypeLabel(milkType)} milk
                      {chart ? (() => { const g = chartRange(chart); return ` · Rate chart: Fat ${formatFatSnf(g.fatMin)}–${formatFatSnf(g.fatMax)}, SNF ${formatFatSnf(g.snfMin)}–${formatFatSnf(g.snfMax)}`; })() : chart === null ? ' · no rate chart for this date' : ''}
                    </span>
                  </div>

                  <div className="milk-entry-grid">
                    <label>
                      <span className="milk-entry-label">Litres <span style={{ color: '#ef4444' }}>*</span></span>
                      <input
                        id="entry-litres" type="number" inputMode="decimal" min="0" step="0.1" required
                        value={row.litres} onChange={e => setRow(r => ({ ...r, litres: e.target.value }))}
                        style={{ ...smallInput, width: '100%', height: 34 }}
                      />
                    </label>
                    <label>
                      <span className="milk-entry-label">LR</span>
                      <input readOnly tabIndex={-1} value={calc.ok ? fmt(calc.lr, 1) : ''} style={{ ...smallInput, width: '100%', height: 34, background: '#f1f5f9' }} />
                    </label>
                    <label>
                      <span className="milk-entry-label">Fat % <span style={{ color: '#ef4444' }}>*</span></span>
                      <input
                        type="number" inputMode="decimal" min="0" step="0.1" required
                        value={row.fat} onChange={e => setRow(r => ({ ...r, fat: e.target.value }))}
                        style={{ ...smallInput, width: '100%', height: 34 }}
                      />
                    </label>
                    <label>
                      <span className="milk-entry-label">SNF % <span style={{ color: '#ef4444' }}>*</span></span>
                      <input
                        type="number" inputMode="decimal" min="0" step="0.1" required
                        value={row.snf} onChange={e => setRow(r => ({ ...r, snf: e.target.value }))}
                        style={{ ...smallInput, width: '100%', height: 34 }}
                      />
                    </label>
                    <label>
                      <span className="milk-entry-label">Rate (₹/L)</span>
                      <input readOnly tabIndex={-1} value={calc.ok ? fmt(calc.rate) : ''} style={{ ...smallInput, width: '100%', height: 34, background: '#f1f5f9' }} />
                    </label>
                    <label>
                      <span className="milk-entry-label">Amount (₹)</span>
                      <input readOnly tabIndex={-1} value={calc.ok ? fmt(calc.amount) : ''} style={{ ...smallInput, width: '100%', height: 34, background: '#f1f5f9', fontWeight: 700 }} />
                    </label>
                    <label>
                      <span className="milk-entry-label">Lt. Fat</span>
                      <input readOnly tabIndex={-1} value={calc.ok ? fmt(calc.ltFat, 3) : ''} style={{ ...smallInput, width: '100%', height: 34, background: '#f1f5f9' }} />
                    </label>
                    <label>
                      <span className="milk-entry-label">Lt. SNF</span>
                      <input readOnly tabIndex={-1} value={calc.ok ? fmt(calc.ltSnf, 3) : ''} style={{ ...smallInput, width: '100%', height: 34, background: '#f1f5f9' }} />
                    </label>
                  </div>
                  <div style={{ marginTop: 6, fontSize: '0.8rem', color: calc.touched && calc.problem ? '#b91c1c' : '#64748b', minHeight: 18 }}>
                    {calc.touched && calc.problem ? calc.problem : 'LR, Rate, Amount, Lt. Fat and Lt. SNF are calculated from the litres, fat and SNF.'}
                  </div>
                </div>

                {error && <p className="auth-error" style={{ marginTop: '12px' }}>{error}</p>}

                <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '10px', marginTop: '1.5rem', paddingTop: '0.75rem', borderTop: '1px solid #e2e8f0' }}>
                  <button type="button" onClick={closeModal} className="btn btn-secondary" style={{ padding: '6px 16px' }}>
                    {t('cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={loading || !isFormValid}
                    style={{
                      backgroundColor: 'var(--primary)', color: '#ffffff', border: 'none', borderRadius: 3, padding: '6px 20px',
                      fontWeight: 700, fontSize: '0.88rem', cursor: loading || !isFormValid ? 'not-allowed' : 'pointer',
                      opacity: loading || !isFormValid ? 0.7 : 1,
                    }}
                  >
                    {loading ? 'Saving…' : editingId ? 'Update' : 'Submit'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Milk Entry?"
        message={
          deleteTarget
            ? `Delete the ${deleteTarget.shift === 'AM' ? 'morning' : 'evening'} entry of ${formatDateDDMMYYYY(deleteTarget.date)} (${formatLitres(Number(deleteTarget.quantity_litres), 1)})? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Entry"
        danger
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </Page>
  );
}
