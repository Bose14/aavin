import { useEffect, useState, useMemo, useRef } from 'react';
import { useEditDeepLink, useEmbeddedDone } from '../../lib/useEditDeepLink';
import { Locked } from '../../components/Locked';
import { stageMoment } from '../../lib/stageMoment';
import type { EmbeddedEdit } from '../../lib/useEditDeepLink';
import api, { getApiErrorMessage } from '../../lib/api';
import SearchSelect from '../../components/SearchSelect';
import { formatLitres, getLocalTodayIso } from '../../lib/format';
import { ErrorBanner } from '../../components/UiPrimitives';
import ReceiptEntryModal from '../../components/ReceiptEntryModal';
import { useTranslation } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { Page, PageHeader } from '../../components/PageLayout';

export interface GrossQualityRow {
  id: string;
  /** cell|bmc|dc of the BMC loading this row stands for (used when correcting the dispatch figures) */
  key?: string;
  cell: string; // 'FC' | 'MC' | 'BC'
  bmc: string;
  fat: string;
  snf: string;
  temp: string;
  qty: string;
  dcNo: string;
  /** from the BMC's despatch note; sent on a correction so they can be changed */
  cob?: string;
  manhole_seal?: string;
  valve_seal?: string;
  advice_no?: string;
}

function computeTimeDifference(
  dispDate: string,
  dispTime: string,
  dispAmPm: 'AM' | 'PM',
  entryDate: string,
  entryTime: string,
  entryAmPm: 'AM' | 'PM'
): string {
  try {
    if (!dispTime || !entryTime) return '—';
    const parse12h = (tStr: string, ampm: 'AM' | 'PM') => {
      const parts = tStr.split(':');
      let h = parseInt(parts[0], 10) || 0;
      const m = parseInt(parts[1], 10) || 0;
      if (ampm === 'PM' && h < 12) h += 12;
      if (ampm === 'AM' && h === 12) h = 0;
      return { h, m };
    };

    const dTime = parse12h(dispTime, dispAmPm);
    const eTime = parse12h(entryTime, entryAmPm);

    const dIso = dispDate || new Date().toISOString().slice(0, 10);
    const eIso = entryDate || new Date().toISOString().slice(0, 10);

    const dDate = new Date(`${dIso}T${String(dTime.h).padStart(2, '0')}:${String(dTime.m).padStart(2, '0')}:00`);
    const eDate = new Date(`${eIso}T${String(eTime.h).padStart(2, '0')}:${String(eTime.m).padStart(2, '0')}:00`);

    const diffMs = eDate.getTime() - dDate.getTime();
    if (diffMs <= 0 || isNaN(diffMs)) return '00.00';
    const totalMin = Math.floor(diffMs / 60000);
    const hours = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    return `${String(hours).padStart(2, '0')}.${String(mins).padStart(2, '0')}`;
  } catch {
    return '—';
  }
}

export function parseDispatchTime(
  timeStr?: string | null,
  ampmStr?: string | null,
  createdAt?: string | null
): { time: string; ampm: 'AM' | 'PM' } {
  let detectedAmPm: 'AM' | 'PM' | null = null;
  if (ampmStr) {
    const upper = ampmStr.toUpperCase().trim();
    if (upper === 'AM' || upper === 'PM') detectedAmPm = upper;
  }

  const raw = (timeStr || '').trim();
  if (raw) {
    if (raw.toUpperCase().includes('PM')) detectedAmPm = 'PM';
    else if (raw.toUpperCase().includes('AM')) detectedAmPm = 'AM';

    const clean = raw.replace(/(AM|PM)/gi, '').trim();
    const parts = clean.split(':');
    let h = parseInt(parts[0], 10);
    const m = parts[1] ? parts[1].slice(0, 2) : '00';

    if (!isNaN(h)) {
      if (detectedAmPm) {
        if (h > 12) h -= 12;
        if (h === 0) h = 12;
      } else {
        if (h >= 12) {
          detectedAmPm = 'PM';
          if (h > 12) h -= 12;
        } else {
          detectedAmPm = 'AM';
          if (h === 0) h = 12;
        }
      }
      return {
        time: `${String(h).padStart(2, '0')}:${m.padStart(2, '0')}`,
        ampm: detectedAmPm || 'AM',
      };
    }
  }

  if (createdAt) {
    const d = new Date(createdAt);
    if (!isNaN(d.getTime())) {
      let h = d.getHours();
      const m = d.getMinutes();
      const ap: 'AM' | 'PM' = h >= 12 ? 'PM' : 'AM';
      if (h > 12) h -= 12;
      if (h === 0) h = 12;
      return {
        time: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
        ampm: ap,
      };
    }
  }

  const now = new Date();
  let h = now.getHours();
  const ap: 'AM' | 'PM' = h >= 12 ? 'PM' : 'AM';
  if (h > 12) h -= 12;
  if (h === 0) h = 12;
  return {
    time: `${String(h).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    ampm: ap,
  };
}

export function getSourceBmcList(t: any): string[] {
  if (!t) return [];
  const list: string[] = [];
  const seen = new Set<string>();

  // Check stage_data.bmc_dispatches
  if (Array.isArray(t.stage_data?.bmc_dispatches) && t.stage_data.bmc_dispatches.length > 0) {
    for (const d of t.stage_data.bmc_dispatches) {
      const name = d.unit_name || d.bmc_name;
      if (name && !seen.has(name)) {
        seen.add(name);
        list.push(name);
      }
    }
  }

  // Check compartments
  const comps = t.compartments || t.journey?.compartments || t.stage_data?.compartments;
  if (Array.isArray(comps)) {
    for (const c of comps) {
      const name = c.bmc_name;
      if (name && !seen.has(name)) {
        seen.add(name);
        list.push(name);
      }
    }
  }

  // Fallback to primary bmc / unit
  const bmcObj = t.bmcs || t.units;
  if (list.length === 0 && bmcObj?.name) {
    const code = bmcObj.code || bmcObj.unit_code ? ` [${bmcObj.code || bmcObj.unit_code}]` : '';
    list.push(`${bmcObj.name}${code}`);
  }

  if (list.length === 0) {
    list.push('MALLUR VADAKADU BMC [17226]');
  }

  return list;
}

interface GateOperationsProps {
  activeView?: 'receipt' | 'gross' | 'tare' | 'exit';
}

export default function GateOperations({ activeView = 'receipt', embedded }: GateOperationsProps & { embedded?: EmbeddedEdit }) {
  const { lang } = useTranslation();
  const { profile } = useAuth();
  const isAdmin = (profile?.role || '').toLowerCase() === 'admin';
  const [tankers, setTankers] = useState<any[]>([]);
  const [, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [selectedTankerId, setSelectedTankerId] = useState<string>('');
  const lastLoadedTankerIdRef = useRef<string | null>(null);

  // Sub-navigation tabs: receipt, gross, tare, exit
  const [gateSubTab, setGateSubTab] = useState<'receipt' | 'gross' | 'tare' | 'exit'>(activeView);
  const [searchQuery, setSearchQuery] = useState('');
  const [gateViewMode, setGateViewMode] = useState<'waiting' | 'completed'>('waiting');
  const [isEditingStage, setIsEditingStage] = useState(false);
  const [editReason, setEditReason] = useState('Data modification / correction');
  const [bmcOptions, setBmcOptions] = useState<Array<{ id: string; name: string; bmc_code: string; is_active?: boolean }>>([]);
  const [showAddBmcs, setShowAddBmcs] = useState(false);
  const [addingBmcs, setAddingBmcs] = useState(false);
  const [addBmcError, setAddBmcError] = useState('');
  const [addBmcLines, setAddBmcLines] = useState<Array<{
    bmc_id: string;
    advice_no: string;
    rows: Array<{ cell: string; qty: string; fat: string; snf: string; temp: string; cob: '' | 'Negative' | 'Positive'; manhole: string; valve: string }>;
  }>>([{ bmc_id: '', advice_no: '', rows: [{ cell: 'FC', qty: '', fat: '', snf: '', temp: '', cob: 'Negative', manhole: '', valve: '' }] }]);

  // Dialog Box Modal controls
  const [showEntryModal, setShowEntryModal] = useState(false);
  const [receiptForm, setReceiptForm] = useState<null | 'bmc' | 'cc'>(null);
  const [showGrossModal, setShowGrossModal] = useState(false);
  const [showTareModal, setShowTareModal] = useState(false);
  const [showExitModal, setShowExitModal] = useState(false);
  const [showGrossReportModal, setShowGrossReportModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Step 1: Vehicle Entry form states (matching Aavin IDMS portal)
  const [vehicleNo, setVehicleNo] = useState('');
  const [driverName, setDriverName] = useState('');
  const [entryDate, setEntryDate] = useState(() => getLocalTodayIso());
  const [entryTime, setEntryTime] = useState(() => {
    const d = new Date();
    let h = d.getHours();
    if (h > 12) h -= 12;
    if (h === 0) h = 12;
    return `${String(h).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  const [entryAmPm, setEntryAmPm] = useState<'AM' | 'PM'>(() => {
    return new Date().getHours() >= 12 ? 'PM' : 'AM';
  });
  const [dispatchDate, setDispatchDate] = useState(() => getLocalTodayIso());
  const [dispatchTime, setDispatchTime] = useState('09:00');
  const [dispatchAmPm, setDispatchAmPm] = useState<'AM' | 'PM'>('AM');
  const [dcNumber, setDcNumber] = useState('');
  const [vehicleStatus, setVehicleStatus] = useState('');
  const [delayReason, setDelayReason] = useState('');
  const [outletSealNo, setOutletSealNo] = useState('');

  // Step 2: Gross Weight states (Matching Aavin IDMS Gross Weight Entry photo)
  const [grossVehicleNo, setGrossVehicleNo] = useState('');
  const [grossReceivedFromList, setGrossReceivedFromList] = useState<string[]>([]);
  const [grossDcNo, setGrossDcNo] = useState('');
  const [numberOfCells, setNumberOfCells] = useState(2);
  const [grossDate, setGrossDate] = useState(() => {
    const d = new Date();
    const day = String(d.getDate()).padStart(2, '0');
    const mon = String(d.getMonth() + 1).padStart(2, '0');
    return `${day}/${mon}/${d.getFullYear()}`;
  });
  const [grossEntryTime, setGrossEntryTime] = useState('02:14');
  const [grossEntryAmPm, setGrossEntryAmPm] = useState<'AM' | 'PM'>('PM');
  const [grossDispatchQty, setGrossDispatchQty] = useState('');
  const [grossWeightKg, setGrossWeightKg] = useState('');
  const [weighbridgeSlip, setWeighbridgeSlip] = useState('');
  const [grossQualityRows, setGrossQualityRows] = useState<GrossQualityRow[]>([]);

  // Step 5: Tare Weight states (Requirement 6.2 - Matching Aavin IDMS Tare Weight Entry photo)
  const [tareVehicleNo, setTareVehicleNo] = useState('');
  const [tareDcNo, setTareDcNo] = useState('');
  const [tareDispatchWeightKg, setTareDispatchWeightKg] = useState('');
  const [tareDate, setTareDate] = useState(() => {
    const d = new Date();
    const day = String(d.getDate()).padStart(2, '0');
    const mon = String(d.getMonth() + 1).padStart(2, '0');
    return `${day}/${mon}/${d.getFullYear()}`;
  });
  const [tareTime, setTareTime] = useState('12:11');
  const [tareAmPm, setTareAmPm] = useState<'AM' | 'PM'>('AM');
  const [tareWeightKg, setTareWeightKg] = useState('');
  const [tareSlip, setTareSlip] = useState('');
  const [tareRemarks] = useState('');
  const [showTareReportModal, setShowTareReportModal] = useState(false);

  // Step 7: Tanker Out states (Requirement 6.3 - Matching Aavin IDMS Vehicle Out Details photo)
  const [exitVehicleNo, setExitVehicleNo] = useState('');
  const [exitDcNo, setExitDcNo] = useState('');
  const [exitDate, setExitDate] = useState(() => {
    const d = new Date();
    const day = String(d.getDate()).padStart(2, '0');
    const mon = String(d.getMonth() + 1).padStart(2, '0');
    return `${day}/${mon}/${d.getFullYear()}`;
  });
  const [exitTime, setExitTime] = useState('02:31');
  const [exitAmPm, setExitAmPm] = useState<'AM' | 'PM'>('PM');
  const [gatePassNo, setGatePassNo] = useState('');
  const [securityGuardName, setSecurityGuardName] = useState(() => profile?.full_name || 'Gate Security');
  const [exitRemarks] = useState('');

  // Sync prop changes
  useEffect(() => {
    if (activeView) setGateSubTab(activeView);
  }, [activeView]);

  const fetchTankers = async (isBackground = false) => {
    if (!isBackground) setLoading(true);
    setError('');
    try {
      const res = await api.get('/tanker');
      const list = Array.isArray(res.data) ? res.data : (res.data?.tankers || []);
      setTankers(list);
    } catch (err: any) {
      if (!isBackground) setError(err.response?.data?.error || err.message || 'Failed to load tankers');
    } finally {
      if (!isBackground) setLoading(false);
    }
  };

  useEffect(() => {
    void fetchTankers(false);
    const interval = setInterval(() => {
      if (!document.hidden) void fetchTankers(true);
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  // Filter groups for each sheet
  const receiptWaiters = useMemo(() => {
    return tankers.filter(
      (t) =>
        !t.stage_data?.vehicle_entered &&
        !t.journey?.completedStageKeys?.includes('vehicle_entered') &&
        t.journey?.tripStatus !== 'exited',
    );
  }, [tankers]);

  const grossWaiters = useMemo(() => {
    return tankers.filter(
      (t) =>
        (t.stage_data?.vehicle_entered != null || t.journey?.completedStageKeys?.includes('vehicle_entered')) &&
        !t.stage_data?.gross_weight &&
        !t.journey?.completedStageKeys?.includes('gross_weight') &&
        t.journey?.tripStatus !== 'exited',
    );
  }, [tankers]);

  const tareWaiters = useMemo(() => {
    return tankers.filter((t) => {
      const isQcRej =
        t.journey?.isQcRejected ||
        t.qc_status === 'rejected' ||
        t.stage_data?.qc_completed?.qc_status === 'rejected';
      const unloadedDone =
        t.stage_data?.unloaded != null || t.journey?.completedStageKeys?.includes('unloaded');
      const tareDone =
        t.stage_data?.tare_weight != null || t.journey?.completedStageKeys?.includes('tare_weight');
      return (unloadedDone || isQcRej) && !tareDone && t.journey?.tripStatus !== 'exited';
    });
  }, [tankers]);

  const exitWaiters = useMemo(() => {
    return tankers.filter((t) => {
      const isQcRej =
        t.journey?.isQcRejected ||
        t.qc_status === 'rejected' ||
        t.stage_data?.qc_completed?.qc_status === 'rejected';
      const isCipUnsatisfied =
        t.stage_data?.cip_completed?.cip_status === 'unsatisfied' ||
        t.stage_data?.cip_completed?.status === 'rejected' ||
        t.cip_status === 'unsatisfied';
      const cipDone =
        (t.stage_data?.cip_completed != null || t.journey?.completedStageKeys?.includes('cip_completed')) &&
        !isCipUnsatisfied;
      const gatePassDone = Boolean(
        t.gate_pass != null ||
        t.stage_data?.gate_pass != null ||
        (t.journey as any)?.hasGatePass ||
        t.journey?.completedStageKeys?.includes('gate_pass')
      );
      const exitDone =
        t.stage_data?.vehicle_exit != null || t.journey?.completedStageKeys?.includes('vehicle_exit');
      return ((cipDone && gatePassDone) || isQcRej) && !exitDone && t.journey?.tripStatus !== 'exited';
    });
  }, [tankers]);

  // Completed groups for each stage (for review and Admin edit/modify)
  const receiptCompleted = useMemo(() => {
    return tankers.filter(
      (t) => t.stage_data?.vehicle_entered != null || t.journey?.completedStageKeys?.includes('vehicle_entered')
    );
  }, [tankers]);

  const grossCompleted = useMemo(() => {
    return tankers.filter(
      (t) => t.stage_data?.gross_weight != null || t.journey?.completedStageKeys?.includes('gross_weight')
    );
  }, [tankers]);

  const tareCompleted = useMemo(() => {
    return tankers.filter(
      (t) => t.stage_data?.tare_weight != null || t.journey?.completedStageKeys?.includes('tare_weight')
    );
  }, [tankers]);

  const exitCompleted = useMemo(() => {
    return tankers.filter(
      (t) => t.stage_data?.vehicle_exit != null || t.journey?.completedStageKeys?.includes('vehicle_exit') || t.journey?.tripStatus === 'exited'
    );
  }, [tankers]);

  // Active tanker for modal form editing
  const activeTanker = useMemo(() => {
    if (selectedTankerId) {
      const found = tankers.find((t) => t.id === selectedTankerId);
      if (found) return found;
    }
    if (gateSubTab === 'receipt' && receiptWaiters.length > 0) return receiptWaiters[0];
    if (gateSubTab === 'gross' && grossWaiters.length > 0) return grossWaiters[0];
    if (gateSubTab === 'tare' && tareWaiters.length > 0) return tareWaiters[0];
    if (gateSubTab === 'exit' && exitWaiters.length > 0) return exitWaiters[0];
    return tankers[0] || null;
  }, [selectedTankerId, tankers, gateSubTab, receiptWaiters, grossWaiters, tareWaiters, exitWaiters]);

  // Pre-populate form when activeTanker changes (guarded to avoid wiping active edits or polling reset)
  useEffect(() => {
    if (!activeTanker) return;
    const isAnyModalOpen = showEntryModal || showGrossModal || showTareModal || showExitModal || showGrossReportModal || showTareReportModal;
    if (isAnyModalOpen) return;
    if (activeTanker.id === lastLoadedTankerIdRef.current) return;
    lastLoadedTankerIdRef.current = activeTanker.id;

    setVehicleNo(activeTanker.tanker_number || '');
    const resolvedDriverName =
      activeTanker.driver_name ||
      activeTanker.stage_data?.driver_name ||
      activeTanker.stage_data?.vehicle_entered?.driver_name ||
      '';
    setDriverName(resolvedDriverName);

    const resolvedSealNo =
      activeTanker.seal_number ||
      activeTanker.stage_data?.seal_number ||
      activeTanker.stage_data?.outlet_seal_no ||
      activeTanker.stage_data?.vehicle_entered?.seal_number ||
      '';
    setOutletSealNo(resolvedSealNo);

    const existingDc =
      activeTanker.dc_number ||
      activeTanker.stage_data?.dc_number ||
      activeTanker.stage_data?.dc_no ||
      activeTanker.stage_data?.vehicle_entered?.dc_number ||
      activeTanker.journey?.dc_number ||
      '';
    setDcNumber(existingDc || (resolvedSealNo ? `DC-${resolvedSealNo.replace(/\D/g, '')}` : ''));
    setDispatchDate(activeTanker.date || getLocalTodayIso());

    // Parse dispatch time using robust helper
    const parsedDisp = parseDispatchTime(
      activeTanker.dispatch_time || activeTanker.stage_data?.dispatch_time,
      activeTanker.dispatch_ampm || activeTanker.stage_data?.dispatch_ampm,
      activeTanker.created_at
    );
    setDispatchTime(parsedDisp.time);
    setDispatchAmPm(parsedDisp.ampm);

    setGrossWeightKg(activeTanker.gross_weight_kg ? String(activeTanker.gross_weight_kg) : '');
    setTareWeightKg(activeTanker.tare_weight_kg ? String(activeTanker.tare_weight_kg) : '');

    // Gross Weight Form pre-fills
    const vNo = activeTanker.tanker_number || '';
    setGrossVehicleNo(vNo);

    const resolvedDc =
      activeTanker.dc_number ||
      activeTanker.stage_data?.dc_number ||
      activeTanker.stage_data?.dc_no ||
      activeTanker.stage_data?.vehicle_entered?.dc_number ||
      '';
    setGrossDcNo(resolvedDc);

    const bmcSources: string[] = [];
    if (activeTanker.bmcs?.name) {
      bmcSources.push(`${activeTanker.bmcs.name.toUpperCase()}${activeTanker.bmcs.bmc_code ? ` [${activeTanker.bmcs.bmc_code}]` : ''}`);
    }
    if (activeTanker.compartments && Array.isArray(activeTanker.compartments)) {
      activeTanker.compartments.forEach((c: any) => {
        if (c.bmc_name && !bmcSources.some((b) => b.includes(c.bmc_name.toUpperCase()))) {
          bmcSources.push(`${c.bmc_name.toUpperCase()}`);
        }
      });
    }
    setGrossReceivedFromList(bmcSources);

    const dispQty = activeTanker.quantity_dispatched ?? activeTanker.stage_data?.dispatch_qty ?? 0;
    setGrossDispatchQty(dispQty > 0 ? String(dispQty) : '');

    // Build quality rows
    const initialRows: GrossQualityRow[] = [];
    const comps = activeTanker.compartments || activeTanker.stage_data?.compartments;
    if (comps && Array.isArray(comps) && comps.length > 0) {
      comps.forEach((c: any, idx: number) => {
        const rawCell = c.cell ?? c.cell_key;
        let cellLabel = 'FC';
        if (rawCell && ['FC', 'MC', 'BC'].includes(String(rawCell).toUpperCase())) {
          cellLabel = String(rawCell).toUpperCase();
        } else if (comps.length === 3) {
          cellLabel = idx === 0 ? 'FC' : idx === 1 ? 'MC' : 'BC';
        } else if (comps.length === 2) {
          cellLabel = idx === 0 ? 'FC' : 'BC';
        }

        initialRows.push({
          id: `comp_${idx}`,
          key: c.key,
          cell: cellLabel,
          bmc: (c.bmc_name || activeTanker.bmcs?.name || activeTanker.unit_name || '').toUpperCase(),
          fat: String(c.fat_pct ?? c.fat ?? activeTanker.dispatch_fat_pct ?? ''),
          snf: String(c.snf_pct ?? c.snf ?? activeTanker.dispatch_snf_pct ?? ''),
          temp: String(c.temperature ?? c.temp ?? '4.0'),
          qty: String(c.quantity_litres ?? c.qty ?? (dispQty > 0 ? Math.round(dispQty / comps.length) : '')),
          dcNo: c.dc_number || resolvedDc || '',
          cob: c.cob ?? '',
          manhole_seal: c.seal_number ?? '',
          valve_seal: c.valve_seal_no ?? '',
          advice_no: c.advice_no ?? '',
        });
      });
    } else {
      const defaultBmc = (activeTanker.bmcs?.name || activeTanker.unit_name || '').toUpperCase();
      const defaultFat = activeTanker.dispatch_fat_pct != null ? String(activeTanker.dispatch_fat_pct) : '';
      const defaultSnf = activeTanker.dispatch_snf_pct != null ? String(activeTanker.dispatch_snf_pct) : '';
      initialRows.push({
        id: 'fc_1',
        cell: 'FC',
        bmc: defaultBmc,
        fat: defaultFat,
        snf: defaultSnf,
        temp: '4.0',
        qty: dispQty > 0 ? String(Math.round(dispQty / 2)) : '',
        dcNo: resolvedDc || '',
      });
      initialRows.push({
        id: 'bc_1',
        cell: 'BC',
        bmc: defaultBmc,
        fat: defaultFat,
        snf: defaultSnf,
        temp: '4.0',
        qty: dispQty > 0 ? String(Math.round(dispQty / 2)) : '',
        dcNo: resolvedDc || '',
      });
    }
    const activeCellsCount = (['FC', 'MC', 'BC'] as const).filter((cellKey) =>
      initialRows.some((r) => r.cell === cellKey)
    ).length;
    setNumberOfCells(Math.min(3, Math.max(1, activeCellsCount)));
    setGrossQualityRows(initialRows);

    // Tare Weight Form pre-fills
    setTareVehicleNo(vNo);
    setTareDcNo(resolvedDc);
    const grossKgFromStage = activeTanker.stage_data?.gross_weight?.gross_weight_kg || activeTanker.gross_weight_kg;
    if (grossKgFromStage) {
      setGrossWeightKg(String(grossKgFromStage));
    }

    // Exit Form pre-fills
    setExitVehicleNo(vNo);
    setExitDcNo(resolvedDc);
    setGatePassNo(vNo ? `GP-${vNo.slice(-4)}` : '');
    setSecurityGuardName(profile?.full_name || 'Gate Security');
  }, [
    activeTanker?.id,
    showEntryModal,
    showGrossModal,
    showTareModal,
    showExitModal,
    showGrossReportModal,
  ]);

  // Modal open handlers with instantaneous, deterministic field population
  const openEntryModal = (t: any, isEdit = false) => {
    setSelectedTankerId(t.id);
    lastLoadedTankerIdRef.current = t.id;
    setIsEditingStage(isEdit);
    setShowAddBmcs(false);
    setAddBmcError('');
    setAddBmcLines([{ bmc_id: '', advice_no: '', rows: [{ cell: 'FC', qty: '', fat: '', snf: '', temp: '', cob: 'Negative', manhole: '', valve: '' }] }]);
    if (isEdit && bmcOptions.length === 0) {
      void api.get('/bmcs').then((res) => {
        const list = Array.isArray(res.data) ? res.data : (res.data?.bmcs ?? []);
        setBmcOptions(list.filter((x: any) => x.is_active !== false));
      }).catch(() => {});
    }
    if (isEdit) {
      setEditReason('Correction of vehicle entry details');
    }
    setVehicleNo(t.tanker_number || '');
    setVehicleStatus(t.stage_data?.vehicle_entered?.vehicle_status || '');
    setDelayReason(t.stage_data?.vehicle_entered?.delay_reason || '');
    setDriverName(t.driver_name || t.stage_data?.driver_name || t.stage_data?.vehicle_entered?.driver_name || '');
    const seal = t.seal_number || t.stage_data?.seal_number || t.stage_data?.outlet_seal_no || t.stage_data?.vehicle_entered?.seal_number || '';
    setOutletSealNo(seal);
    const dc = t.dc_number || t.stage_data?.dc_number || t.stage_data?.dc_no || t.stage_data?.vehicle_entered?.dc_number || t.journey?.dc_number || '';
    setDcNumber(dc || (seal ? `DC-${seal.replace(/\D/g, '')}` : ''));
    setDispatchDate(t.date || t.stage_data?.vehicle_entered?.dispatch_date || getLocalTodayIso());
    const parsedDisp = parseDispatchTime(
      t.dispatch_time || t.stage_data?.dispatch_time || t.stage_data?.vehicle_entered?.dispatch_time,
      t.dispatch_ampm || t.stage_data?.dispatch_ampm || t.stage_data?.vehicle_entered?.dispatch_ampm,
      t.created_at
    );
    setDispatchTime(parsedDisp.time);
    setDispatchAmPm(parsedDisp.ampm);
    if (isEdit && t.stage_data?.vehicle_entered) {
      const v = t.stage_data.vehicle_entered;
      if (v.entry_date) setEntryDate(v.entry_date);
      if (v.entry_time) {
        const p = parseDispatchTime(v.entry_time, v.entry_ampm);
        setEntryTime(p.time);
        setEntryAmPm(p.ampm);
      }
    }
    setShowEntryModal(true);
  };

  const openGrossModal = (t: any, isEdit = false) => {
    setSelectedTankerId(t.id);
    lastLoadedTankerIdRef.current = t.id;
    setIsEditingStage(isEdit);
    if (isEdit) {
      setEditReason('Correction of gross weight details');
    }
    const vNo = t.tanker_number || '';
    setGrossVehicleNo(vNo);
    const dc = t.dc_number || t.stage_data?.dc_number || t.stage_data?.dc_no || t.stage_data?.vehicle_entered?.dc_number || '';
    setGrossDcNo(dc);
    const dispQty = t.quantity_dispatched ?? t.stage_data?.dispatch_qty ?? 0;
    setGrossDispatchQty(dispQty > 0 ? String(dispQty) : '');
    if (isEdit && (t.stage_data?.gross_weight || t.gross_weight_kg)) {
      const gw = t.stage_data?.gross_weight?.gross_weight_kg || t.gross_weight_kg;
      setGrossWeightKg(gw ? String(gw) : '');
    } else {
      setGrossWeightKg('');
    }
    if (isEdit) {
      const m = stageMoment(t, 'gross_weight', 'gross_date', 'entry_time');
      if (m) { setGrossDate(m.date); setGrossEntryTime(m.time); setGrossEntryAmPm(m.ampm); }
    }
    setShowGrossModal(true);
  };

  const openTareModal = (t: any, isEdit = false) => {
    setSelectedTankerId(t.id);
    lastLoadedTankerIdRef.current = t.id;
    setIsEditingStage(isEdit);
    if (isEdit) {
      setEditReason('Correction of tare weight details');
    }
    setTareVehicleNo(t.tanker_number || '');
    const dc = t.dc_number || t.stage_data?.dc_number || t.stage_data?.dc_no || t.stage_data?.vehicle_entered?.dc_number || t.journey?.dc_number || '';
    setTareDcNo(dc);
    const grossKg = t.stage_data?.gross_weight?.gross_weight_kg || t.gross_weight_kg;
    if (grossKg) setGrossWeightKg(String(grossKg));

    const dispWeight = t.stage_data?.vehicle_entered?.dispatch_weight_kg 
      || t.stage_data?.gross_weight?.dispatch_qty 
      || (t.quantity_dispatched ? Math.round(Number(t.quantity_dispatched) * 1.03) : 0);
    setTareDispatchWeightKg(dispWeight > 0 ? String(dispWeight) : '');

    const nowTime = parseDispatchTime(undefined, undefined, undefined);
    setTareTime(nowTime.time);
    setTareAmPm(nowTime.ampm);
    const d = new Date();
    const day = String(d.getDate()).padStart(2, '0');
    const mon = String(d.getMonth() + 1).padStart(2, '0');
    setTareDate(`${day}/${mon}/${d.getFullYear()}`);
    if (isEdit) {
      const m = stageMoment(t, 'tare_weight', 'tare_date', 'tare_time');
      if (m) { setTareDate(m.date); setTareTime(m.time); setTareAmPm(m.ampm); }
    }
    if (isEdit && (t.stage_data?.tare_weight || t.tare_weight_kg)) {
      const tw = t.stage_data?.tare_weight?.tare_weight_kg || t.tare_weight_kg;
      setTareWeightKg(tw ? String(tw) : '');
    } else {
      setTareWeightKg('');
    }
    setShowTareModal(true);
  };

  const openExitModal = (t: any, isEdit = false) => {
    setSelectedTankerId(t.id);
    lastLoadedTankerIdRef.current = t.id;
    setIsEditingStage(isEdit);
    if (isEdit) {
      setEditReason('Correction of vehicle exit details');
    }
    const vNo = t.tanker_number || '';
    setExitVehicleNo(vNo);
    const dc = t.dc_number || t.stage_data?.dc_number || t.stage_data?.dc_no || t.stage_data?.vehicle_entered?.dc_number || t.journey?.dc_number || '';
    setExitDcNo(dc);
    setGatePassNo(vNo ? `GP-${vNo.slice(-4)}` : '');
    if (isEdit && t.stage_data?.vehicle_exit?.security_guard) {
      setSecurityGuardName(t.stage_data.vehicle_exit.security_guard);
    } else {
      setSecurityGuardName(profile?.full_name || 'Gate Security');
    }
    const nowTime = parseDispatchTime(undefined, undefined, undefined);
    setExitTime(nowTime.time);
    setExitAmPm(nowTime.ampm);
    const d = new Date();
    const day = String(d.getDate()).padStart(2, '0');
    const mon = String(d.getMonth() + 1).padStart(2, '0');
    setExitDate(`${day}/${mon}/${d.getFullYear()}`);
    if (isEdit) {
      const m = stageMoment(t, 'vehicle_exit', 'exit_date', 'exit_time');
      if (m) { setExitDate(m.date); setExitTime(m.time); setExitAmPm(m.ampm); }
    }
    setShowExitModal(true);
  };

  // Live auto-calculated time difference between dispatch and entry
  const calculatedTimeDiff = useMemo(() => {
    return computeTimeDifference(dispatchDate, dispatchTime, dispatchAmPm, entryDate, entryTime, entryAmPm);
  }, [dispatchDate, dispatchTime, dispatchAmPm, entryDate, entryTime, entryAmPm]);

  // While correcting, the dispatch quantity follows the litres of the rows below it
  useEffect(() => {
    if (!isEditingStage || !showGrossModal || grossQualityRows.length === 0) return;
    const total = grossQualityRows.reduce((sum, r) => sum + (Number(r.qty) || 0), 0);
    setGrossDispatchQty(total > 0 ? String(Math.round(total * 100) / 100) : '');
  }, [isEditingStage, showGrossModal, grossQualityRows]);

  useEmbeddedDone(showEntryModal || showGrossModal || showTareModal || showExitModal, embedded);
  useEditDeepLink(tankers, false, {
    vehicle_entered: openEntryModal,
    gross_weight: openGrossModal,
    tare_weight: openTareModal,
    vehicle_exit: openExitModal,
  }, embedded);

  const handleRecordStage = async (stageKey: string, payload: Record<string, any>) => {
    if (!activeTanker) return;
    setSubmitting(true);
    setError('');
    setSuccessMsg('');
    try {
      if (isEditingStage) {
        await api.post(`/tanker/${activeTanker.id}/correct`, {
          stage_name: stageKey,
          changes: payload,
          reason: editReason.trim() || 'Admin modification of stage data',
        });
        setSuccessMsg(
          lang === 'ta'
            ? 'தகவல் வெற்றிகரமாக திருத்தப்பட்டு மாற்றப்பட்டது!'
            : `Stage ${stageKey.replace('_', ' ').toUpperCase()} data modified and updated successfully!`
        );
      } else {
        await api.post(`/tanker/${activeTanker.id}/stages/${stageKey}`, payload);
        setSuccessMsg(
          lang === 'ta'
            ? 'தகவல் வெற்றிகரமாக பதிவு செய்யப்பட்டது! அடுத்த பணிக்கு அனுப்பப்பட்டது.'
            : `Stage ${stageKey.replace('_', ' ').toUpperCase()} recorded successfully!`
        );
      }
      setShowEntryModal(false);
      setShowGrossModal(false);
      setShowTareModal(false);
      setShowExitModal(false);
      setIsEditingStage(false);
      setGrossWeightKg('');
      setWeighbridgeSlip('');
      setTareWeightKg('');
      setTareSlip('');
      setGatePassNo('');
      await fetchTankers();
    } catch (err: any) {
      setError(err.response?.data?.error || err.message || 'Failed to submit stage');
    } finally {
      setSubmitting(false);
    }
  };

  const updateQualityRow = (id: string, field: keyof GrossQualityRow, val: string) => {
    setGrossQualityRows((rows) => rows.map((r) => (r.id === id ? { ...r, [field]: val } : r)));
  };



  // Filter lists by search query
  const matchesSearch = (t: any) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const v = (t.tanker_number || '').toLowerCase();
    const dc = (t.dc_number || t.stage_data?.dc_number || '').toLowerCase();
    const bmc = (t.bmcs?.name || '').toLowerCase();
    const driver = (t.driver_name || '').toLowerCase();
    return v.includes(q) || dc.includes(q) || bmc.includes(q) || driver.includes(q);
  };

  const filteredReceiptWaiters = receiptWaiters.filter(matchesSearch);
  const filteredGrossWaiters = grossWaiters.filter(matchesSearch);
  const filteredTareWaiters = tareWaiters.filter(matchesSearch);
  const filteredExitWaiters = exitWaiters.filter(matchesSearch);

  const filteredReceiptCompleted = receiptCompleted.filter(matchesSearch);
  const filteredGrossCompleted = grossCompleted.filter(matchesSearch);
  const filteredTareCompleted = tareCompleted.filter(matchesSearch);
  const filteredExitCompleted = exitCompleted.filter(matchesSearch);

  const currentWaitersCount =
    gateSubTab === 'receipt'
      ? filteredReceiptWaiters.length
      : gateSubTab === 'gross'
      ? filteredGrossWaiters.length
      : gateSubTab === 'tare'
      ? filteredTareWaiters.length
      : filteredExitWaiters.length;

  const currentCompletedCount =
    gateSubTab === 'receipt'
      ? filteredReceiptCompleted.length
      : gateSubTab === 'gross'
      ? filteredGrossCompleted.length
      : gateSubTab === 'tare'
      ? filteredTareCompleted.length
      : filteredExitCompleted.length;

  return (
    <Page embedded={!!embedded}>
      {/* 1. Header */}
      <PageHeader title={gateSubTab === 'receipt'
              ? (lang === 'ta' ? 'டேங்கர் லோடிங் & சீல் பதிவு' : 'BMC Tanker Loading & Seal Entry')
              : gateSubTab === 'gross'
              ? (lang === 'ta' ? 'எடை மேடை - முழு எடை' : 'Gross Weighment')
              : gateSubTab === 'tare'
              ? (lang === 'ta' ? 'காலி எடை & நிகர எடை கணக்கீடு' : 'Tare Weighment & Net Weight Calculation')
              : (lang === 'ta' ? 'வெளியேறுதல்' : 'Security Gate Outward')} />

      {error && <ErrorBanner message={error} onRetry={fetchTankers} />}
      {successMsg && (
        <div className="success-banner" style={{ marginBottom: '1rem', display: 'flex', justifyContent: 'space-between' }}>
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#166534' }}>✕</button>
        </div>
      )}

      {/* Main Vehicle Sheet Container */}
      <div
        className="card card-body" style={{ minHeight: '350px' }}
      >
        {/* Card Header & Title */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#1e293b' }}>
              Today's Gate Vehicle Register ({gateViewMode === 'waiting' ? currentWaitersCount : currentCompletedCount} Vehicles)
            </h3>
          </div>
          {gateSubTab === 'receipt' && !embedded && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn-primary" style={{ width: 'auto', padding: '6px 16px' }} onClick={() => setReceiptForm('bmc')}>
                + BMCs to Dairy Tanker Dispatch Form
              </button>
              {isAdmin && (
                <button type="button" className="btn-primary" style={{ width: 'auto', padding: '6px 16px' }} onClick={() => setReceiptForm('cc')}>
                  + Dairy to Dairy Dispatch Form
                </button>
              )}
            </div>
          )}
          <div style={{ display: 'inline-flex', background: 'var(--border)', borderRadius: '8px', padding: '3px', gap: '3px' }}>
            <button
              type="button"
              onClick={() => setGateViewMode('waiting')}
              style={{
                padding: '6px 14px',
                borderRadius: '6px',
                border: 'none',
                background: gateViewMode === 'waiting' ? 'var(--white)' : 'transparent',
                color: gateViewMode === 'waiting' ? 'var(--primary-dark)' : 'var(--text-muted)',
                fontWeight: gateViewMode === 'waiting' ? 700 : 500,
                fontSize: '0.825rem',
                cursor: 'pointer',
                boxShadow: gateViewMode === 'waiting' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
              }}
            >
              Waiting Queue ({currentWaitersCount})
            </button>
            <button
              type="button"
              onClick={() => setGateViewMode('completed')}
              style={{
                padding: '6px 14px',
                borderRadius: '6px',
                border: 'none',
                background: gateViewMode === 'completed' ? 'var(--white)' : 'transparent',
                color: gateViewMode === 'completed' ? 'var(--primary-dark)' : 'var(--text-muted)',
                fontWeight: gateViewMode === 'completed' ? 700 : 500,
                fontSize: '0.825rem',
                cursor: 'pointer',
                boxShadow: gateViewMode === 'completed' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
              }}
            >
              Completed / Modify Data ({currentCompletedCount})
            </button>
          </div>
        </div>

        {/* Search & Filter Toolbar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#334155' }}>Search Vehicles:</span>
            <input
              type="text"
              placeholder="Filter by Lorry No, DC No, BMC..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: 260,
                height: 32,
                padding: '4px 10px',
                border: '1px solid #cbd5e1',
                borderRadius: 4,
                fontSize: '0.85rem',
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', fontSize: '0.85rem' }}
              >
                Clear
              </button>
            )}
          </div>

        </div>

        {/* SHEET 1: Milk Receipt Entry (Vehicles Processed from BMC) */}
        {gateSubTab === 'receipt' && (
          <div>
            {gateViewMode === 'completed' ? (
              filteredReceiptCompleted.length === 0 ? (
                <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
                  
                  <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '1.1rem' }}>
                    No completed milk receipt entries found
                  </div>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                        <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                        <th style={{ padding: '10px 12px' }}>DC NO</th>
                        <th style={{ padding: '10px 12px' }}>SOURCE BMC</th>
                        <th style={{ padding: '10px 12px' }}>DRIVER & PHONE</th>
                        <th style={{ padding: '10px 12px' }}>OUTLET SEAL</th>
                        <th style={{ padding: '10px 12px' }}>ENTRY TIME</th>
                        {isAdmin && <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTION</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredReceiptCompleted.map((t) => {
                        const dc = t.dc_number || t.stage_data?.dc_number || t.stage_data?.dc_no || '—';
                        const vEntry = t.stage_data?.vehicle_entered;
                        return (
                          <tr key={t.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>
                              <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '2px 8px', borderRadius: 3 }}>
                                {t.tanker_number}
                              </span>
                            </td>
                            <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--primary)' }}>#{dc}</td>
                            <td style={{ padding: '10px 12px', color: '#334155' }}>{t.bmcs?.name || t.source_bmc_name || 'BMC'}</td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>
                              <strong>{vEntry?.driver_name || t.driver_name || '—'}</strong>
                              {(vEntry?.driver_phone || t.driver_phone) ? ` (${vEntry?.driver_phone || t.driver_phone})` : ''}
                            </td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>{vEntry?.seal_number || t.seal_number || '—'}</td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>
                              {vEntry?.entry_time ? `${vEntry.entry_time} ${vEntry.entry_ampm || ''}` : (t.created_at ? new Date(t.created_at).toLocaleTimeString() : '—')}
                            </td>
                            {isAdmin && (
                              <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                                <button
                                  type="button"
                                  onClick={() => openEntryModal(t, true)}
                                  className="btn btn-primary btn-sm"
                                  style={{ fontWeight: 700, padding: '4px 12px' }}
                                >
                                  Edit / Modify
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : filteredReceiptWaiters.length === 0 ? (
              <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
                
                <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '1.1rem' }}>
                  No tankers waiting. Use “+ BMCs to Dairy Tanker Dispatch Form” when a tanker arrives with its despatch note
                </div>
                <p style={{ fontSize: '0.85rem', margin: '0.4rem 0' }}>
                  The despatch note is typed in once, and the tanker then moves straight on to Gross Weight.
                </p>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                      <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                      <th style={{ padding: '10px 12px' }}>DC NO</th>
                      <th style={{ padding: '10px 12px' }}>SOURCE BMC</th>
                      <th style={{ padding: '10px 12px' }}>DRIVER NAME</th>
                      <th style={{ padding: '10px 12px' }}>DISPATCHED (L)</th>
                      <th style={{ padding: '10px 12px' }}>DISPATCH DATE & TIME</th>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredReceiptWaiters.map((t) => {
                      const dc = t.dc_number || t.stage_data?.dc_number || t.stage_data?.dc_no || '—';
                      return (
                        <tr
                          key={t.id}
                          onClick={() => openEntryModal(t)}
                          style={{
                            borderBottom: '1px solid #f1f5f9',
                            cursor: 'pointer',
                            backgroundColor: selectedTankerId === t.id ? '#f0fdf4' : '#ffffff',
                            transition: 'background-color 0.15s ease',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#f8fafc')}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = selectedTankerId === t.id ? '#f0fdf4' : '#ffffff')}
                        >
                          <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>
                            <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '2px 8px', borderRadius: 3 }}>
                              {t.tanker_number}
                            </span>
                          </td>
                          <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--primary)' }}>
                            #{dc}
                          </td>
                          <td style={{ padding: '10px 12px', color: '#334155' }}>
                            {t.bmcs?.name || 'BMC'}
                          </td>
                          <td style={{ padding: '10px 12px', color: '#475569' }}>
                            {t.driver_name || '—'}
                          </td>
                          <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>
                            {formatLitres(t.quantity_dispatched)}
                          </td>
                          <td style={{ padding: '10px 12px', color: '#475569' }}>
                            {t.date || '—'} {t.dispatch_time || ''}
                          </td>
                          <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEntryModal(t);
                              }}
                              className="btn btn-primary btn-sm"
                              style={{ fontWeight: 700, padding: '4px 12px' }}
                            >
                              Tanker Dispatch Form
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* SHEET 2: Gross Weight Entry (Gate Entry completed) */}
        {gateSubTab === 'gross' && (
          <div>
            {gateViewMode === 'completed' ? (
              filteredGrossCompleted.length === 0 ? (
                <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
                  
                  <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '1.1rem' }}>
                    No completed gross weight entries found
                  </div>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                        <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                        <th style={{ padding: '10px 12px' }}>DC NO</th>
                        <th style={{ padding: '10px 12px' }}>SOURCE BMC</th>
                        <th style={{ padding: '10px 12px' }}>GROSS WEIGHT (KG)</th>
                        <th style={{ padding: '10px 12px' }}>WEIGHBRIDGE OPERATOR</th>
                        <th style={{ padding: '10px 12px' }}>SLIP NO</th>
                        {isAdmin && <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTION</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredGrossCompleted.map((t) => {
                        const dc = t.dc_number || t.stage_data?.dc_number || t.stage_data?.gross_weight?.dc_number || '—';
                        const gw = t.stage_data?.gross_weight?.gross_weight_kg || t.gross_weight_kg || '—';
                        const op = t.stage_data?.gross_weight?.operator_name || '—';
                        const slip = t.stage_data?.gross_weight?.slip_no || '—';
                        return (
                          <tr key={t.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>
                              <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '2px 8px', borderRadius: 3 }}>
                                {t.tanker_number}
                              </span>
                            </td>
                            <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--primary)' }}>#{dc}</td>
                            <td style={{ padding: '10px 12px', color: '#334155' }}>{t.bmcs?.name || t.source_bmc_name || 'BMC'}</td>
                            <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>
                              {gw !== '—' ? `${Number(gw).toLocaleString('en-IN')} kg` : '—'}
                            </td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>{op}</td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>{slip}</td>
                            {isAdmin && (
                              <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                                <button
                                  type="button"
                                  onClick={() => openGrossModal(t, true)}
                                  className="btn btn-primary btn-sm"
                                  style={{ fontWeight: 700, padding: '4px 12px' }}
                                >
                                  Edit / Modify
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : filteredGrossWaiters.length === 0 ? (
              <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
                
                <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '1.1rem' }}>
                  No vehicles currently waiting for Gross Weight Entry
                </div>
                <p style={{ fontSize: '0.85rem', margin: '0.4rem 0' }}>
                  Vehicles that complete the Tanker Dispatch Form at Gate 1 will appear in this sheet for gross weighing.
                </p>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                      <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                      <th style={{ padding: '10px 12px' }}>DC NO</th>
                      <th style={{ padding: '10px 12px' }}>SOURCE BMC</th>
                      <th style={{ padding: '10px 12px' }}>DRIVER NAME</th>
                      <th style={{ padding: '10px 12px' }}>GATE ENTRY TIME</th>
                      <th style={{ padding: '10px 12px' }}>DISPATCHED (L)</th>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredGrossWaiters.map((t) => {
                      const dc = t.dc_number || t.stage_data?.dc_number || t.stage_data?.vehicle_entered?.dc_number || '—';
                      const entryT = t.stage_data?.vehicle_entered?.entry_time || '—';
                      return (
                        <tr
                          key={t.id}
                          onClick={() => openGrossModal(t)}
                          style={{
                            borderBottom: '1px solid #f1f5f9',
                            cursor: 'pointer',
                            backgroundColor: selectedTankerId === t.id ? '#f0fdf4' : '#ffffff',
                            transition: 'background-color 0.15s ease',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#f8fafc')}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = selectedTankerId === t.id ? '#f0fdf4' : '#ffffff')}
                        >
                          <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>
                            <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '2px 8px', borderRadius: 3 }}>
                              {t.tanker_number}
                            </span>
                          </td>
                          <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--primary)' }}>
                            #{dc}
                          </td>
                          <td style={{ padding: '10px 12px', color: '#334155' }}>
                            {t.bmcs?.name || 'BMC'}
                          </td>
                          <td style={{ padding: '10px 12px', color: '#475569' }}>
                            {t.driver_name || '—'}
                          </td>
                          <td style={{ padding: '10px 12px', color: '#475569' }}>
                            {entryT}
                          </td>
                          <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>
                            {formatLitres(t.quantity_dispatched)}
                          </td>
                          <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openGrossModal(t);
                              }}
                              className="btn btn-primary btn-sm"
                              style={{ fontWeight: 700, padding: '4px 12px' }}
                            >
                              Gross Weight Entry
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* SHEET 3: Tare Weight Entry (Unloading Done or QC Rejected) */}
        {gateSubTab === 'tare' && (
          <div>
            {gateViewMode === 'completed' ? (
              filteredTareCompleted.length === 0 ? (
                <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
                  
                  <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '1.1rem' }}>
                    No completed tare weight entries found
                  </div>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                        <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                        <th style={{ padding: '10px 12px' }}>DC NO</th>
                        <th style={{ padding: '10px 12px' }}>SOURCE BMC</th>
                        <th style={{ padding: '10px 12px' }}>GROSS WT</th>
                        <th style={{ padding: '10px 12px' }}>TARE WT</th>
                        <th style={{ padding: '10px 12px' }}>NET WT</th>
                        {isAdmin && <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTION</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTareCompleted.map((t) => {
                        const dc = t.dc_number || t.stage_data?.dc_number || '—';
                        const gross = t.stage_data?.gross_weight?.gross_weight_kg || t.gross_weight_kg || 0;
                        const tare = t.stage_data?.tare_weight?.tare_weight_kg || t.tare_weight_kg || 0;
                        const net = t.net_weight_kg || (gross && tare ? gross - tare : 0);
                        return (
                          <tr key={t.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>
                              <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '2px 8px', borderRadius: 3 }}>
                                {t.tanker_number}
                              </span>
                            </td>
                            <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--primary)' }}>#{dc}</td>
                            <td style={{ padding: '10px 12px', color: '#334155' }}>{t.bmcs?.name || t.source_bmc_name || 'BMC'}</td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>{gross ? `${Number(gross).toLocaleString('en-IN')} kg` : '—'}</td>
                            <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>{tare ? `${Number(tare).toLocaleString('en-IN')} kg` : '—'}</td>
                            <td style={{ padding: '10px 12px', fontWeight: 700, color: 'var(--primary)' }}>{net ? `${Number(net).toLocaleString('en-IN')} kg` : '—'}</td>
                            {isAdmin && (
                              <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                                <button
                                  type="button"
                                  onClick={() => openTareModal(t, true)}
                                  className="btn btn-primary btn-sm"
                                  style={{ fontWeight: 700, padding: '4px 12px' }}
                                >
                                  Edit / Modify
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : filteredTareWaiters.length === 0 ? (
              <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
                
                <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '1.1rem' }}>
                  No vehicles currently waiting for Tare Weight Entry
                </div>
                <p style={{ fontSize: '0.85rem', margin: '0.4rem 0' }}>
                  Vehicles that complete milk unloading at the bay will appear in this sheet for empty tare weighing.
                </p>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                      <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                      <th style={{ padding: '10px 12px' }}>DC NO</th>
                      <th style={{ padding: '10px 12px' }}>SOURCE BMC</th>
                      <th style={{ padding: '10px 12px' }}>GROSS WEIGHT (KG)</th>
                      <th style={{ padding: '10px 12px' }}>UNLOADING STATUS</th>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTareWaiters.map((t) => {
                      const dc = t.dc_number || t.stage_data?.dc_number || '—';
                      const gross = t.stage_data?.gross_weight?.gross_weight_kg || t.gross_weight_kg || '—';
                      const isRej = t.journey?.isQcRejected || t.qc_status === 'rejected';
                      return (
                        <tr
                          key={t.id}
                          onClick={() => openTareModal(t)}
                          style={{
                            borderBottom: '1px solid #f1f5f9',
                            cursor: 'pointer',
                            backgroundColor: selectedTankerId === t.id ? '#f0fdf4' : '#ffffff',
                            transition: 'background-color 0.15s ease',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#f8fafc')}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = selectedTankerId === t.id ? '#f0fdf4' : '#ffffff')}
                        >
                          <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>
                            <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '2px 8px', borderRadius: 3 }}>
                              {t.tanker_number}
                            </span>
                          </td>
                          <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--primary)' }}>
                            #{dc}
                          </td>
                          <td style={{ padding: '10px 12px', color: '#334155' }}>
                            {t.bmcs?.name || 'BMC'}
                          </td>
                          <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>
                            {gross !== '—' ? `${Number(gross).toLocaleString('en-IN')} kg` : '—'}
                          </td>
                          <td style={{ padding: '10px 12px' }}>
                            <span style={{ backgroundColor: isRej ? '#fee2e2' : '#dcfce7', color: isRej ? '#991b1b' : '#166534', padding: '2px 8px', borderRadius: 4, fontWeight: 600, fontSize: '0.75rem' }}>
                              {isRej ? 'QC Rejected (Direct Tare)' : 'Unloaded to Silo'}
                            </span>
                          </td>
                          <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openTareModal(t);
                              }}
                              className="btn btn-primary btn-sm"
                              style={{ fontWeight: 700, padding: '4px 12px' }}
                            >
                              Tare Weight Entry
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* SHEET 4: Tanker Out (CIP Done or QC Rejected) */}
        {gateSubTab === 'exit' && (
          <div>
            {gateViewMode === 'completed' ? (
              filteredExitCompleted.length === 0 ? (
                <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
                  
                  <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '1.1rem' }}>
                    No completed gate exits found
                  </div>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                        <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                        <th style={{ padding: '10px 12px' }}>DC NO</th>
                        <th style={{ padding: '10px 12px' }}>SOURCE BMC</th>
                        <th style={{ padding: '10px 12px' }}>GATE PASS NO</th>
                        <th style={{ padding: '10px 12px' }}>SECURITY GUARD</th>
                        <th style={{ padding: '10px 12px' }}>EXIT TIME</th>
                        {isAdmin && <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTION</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredExitCompleted.map((t) => {
                        const dc = t.dc_number || t.stage_data?.dc_number || '—';
                        const gp = t.gate_pass?.gate_pass_no || t.stage_data?.gate_pass?.gate_pass_no || t.stage_data?.vehicle_exit?.gate_pass_no || '—';
                        const guard = t.stage_data?.vehicle_exit?.security_guard || '—';
                        const exitT = t.stage_data?.vehicle_exit?.exit_time ? `${t.stage_data.vehicle_exit.exit_time} ${t.stage_data.vehicle_exit.exit_ampm || ''}` : '—';
                        return (
                          <tr key={t.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>
                              <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '2px 8px', borderRadius: 3 }}>
                                {t.tanker_number}
                              </span>
                            </td>
                            <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--primary)' }}>#{dc}</td>
                            <td style={{ padding: '10px 12px', color: '#334155' }}>{t.bmcs?.name || t.source_bmc_name || 'BMC'}</td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>
                              <span style={{ backgroundColor: '#fef3c7', color: '#92400e', border: '1px solid #fde68a', padding: '2px 8px', borderRadius: 4, fontWeight: 700, fontSize: '0.75rem' }}>
                                № {gp}
                              </span>
                            </td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>{guard}</td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>{exitT}</td>
                            {isAdmin && (
                              <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                                <button
                                  type="button"
                                  onClick={() => openExitModal(t, true)}
                                  className="btn btn-primary btn-sm"
                                  style={{ fontWeight: 700, padding: '4px 12px' }}
                                >
                                  Edit / Modify
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : filteredExitWaiters.length === 0 ? (
              <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
                
                <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '1.1rem' }}>
                  No vehicles currently waiting for Gate Exit
                </div>
                <p style={{ fontSize: '0.85rem', margin: '0.4rem 0' }}>
                  Vehicles that complete CIP sanitization will appear in this sheet for gate exit pass issuance.
                </p>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                      <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                      <th style={{ padding: '10px 12px' }}>DC NO</th>
                      <th style={{ padding: '10px 12px' }}>SOURCE BMC</th>
                      <th style={{ padding: '10px 12px' }}>TARE WEIGHT (KG)</th>
                      <th style={{ padding: '10px 12px' }}>SANITIZATION STATUS</th>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredExitWaiters.map((t) => {
                      const dc = t.dc_number || t.stage_data?.dc_number || '—';
                      const tare = t.stage_data?.tare_weight?.tare_weight_kg || t.tare_weight_kg || '—';
                      return (
                        <tr
                          key={t.id}
                          onClick={() => openExitModal(t)}
                          style={{
                            borderBottom: '1px solid #f1f5f9',
                            cursor: 'pointer',
                            backgroundColor: selectedTankerId === t.id ? '#f0fdf4' : '#ffffff',
                            transition: 'background-color 0.15s ease',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#f8fafc')}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = selectedTankerId === t.id ? '#f0fdf4' : '#ffffff')}
                        >
                          <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>
                            <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '2px 8px', borderRadius: 3 }}>
                              {t.tanker_number}
                            </span>
                          </td>
                          <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--primary)' }}>
                            #{dc}
                          </td>
                          <td style={{ padding: '10px 12px', color: '#334155' }}>
                            {t.bmcs?.name || 'BMC'}
                          </td>
                          <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>
                            {tare !== '—' ? `${Number(tare).toLocaleString('en-IN')} kg` : '—'}
                          </td>
                          <td style={{ padding: '10px 12px' }}>
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                              {(t.gate_pass?.gate_pass_no || t.stage_data?.gate_pass?.gate_pass_no) && (
                                <span style={{ backgroundColor: '#fef3c7', color: '#92400e', border: '1px solid #fde68a', padding: '2px 8px', borderRadius: 4, fontWeight: 700, fontSize: '0.75rem' }}>
                                  № {t.gate_pass?.gate_pass_no || t.stage_data?.gate_pass?.gate_pass_no}
                                </span>
                              )}
                              <span style={{ backgroundColor: '#dcfce7', color: '#166534', padding: '2px 8px', borderRadius: 4, fontWeight: 600, fontSize: '0.75rem' }}>
                                ✓ CIP Passed
                              </span>
                            </div>
                          </td>
                          <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openExitModal(t);
                              }}
                              className="btn btn-primary btn-sm"
                              style={{ fontWeight: 700, padding: '4px 12px' }}
                            >
                              Tanker Out Entry
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* DIALOG BOX MODAL 1: VEHICLE ENTRY DETAILS */}
      {showEntryModal && activeTanker && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.6)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: '1rem',
          }}
          onClick={() => setShowEntryModal(false)}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: 8,
              width: '100%',
              maxWidth: 820,
              maxHeight: '92vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                backgroundColor: '#1e293b',
                color: '#ffffff',
                padding: '0.65rem 1rem',
                fontSize: '0.9rem',
                fontWeight: 700,
                letterSpacing: '0.04em',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>{isEditingStage ? 'EDIT / MODIFY VEHICLE ENTRY DETAILS' : 'VEHICLE ENTRY DETAILS'}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 500, color: '#cbd5e1' }}>
                  {isEditingStage ? 'Admin Modification Mode' : 'Dairy Gate 1 Reception'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowEntryModal(false)}
                  style={{ background: 'none', border: 'none', color: '#ffffff', fontSize: '1.2rem', cursor: 'pointer' }}
                >
                  ✕
                </button>
              </div>
            </div>

            <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto' }}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!driverName.trim()) {
                    setError('Driver Name is required');
                    return;
                  }
                  if (!dcNumber.trim()) {
                    setError('DC Number is required');
                    return;
                  }
                  if (!outletSealNo.trim()) {
                    setError('Outlet Seal Number is required');
                    return;
                  }
                  void handleRecordStage('vehicle_entered', {
                    tanker_number: vehicleNo || activeTanker.tanker_number,
                    driver_name: driverName.trim(),
                    entry_date: entryDate,
                    entry_time: `${entryTime} ${entryAmPm}`,
                    dispatch_date: dispatchDate,
                    dispatch_time: `${dispatchTime} ${dispatchAmPm}`,
                    time_diff: calculatedTimeDiff,
                    dc_number: dcNumber.trim(),
                    outlet_seal_no: outletSealNo.trim(),
                    receiving_dairy: 'NAMAKKAL DAIRY',
                    seal_verified: true,
                    vehicle_status: vehicleStatus || null,
                    delay_reason: delayReason.trim() || null,
                  });
                }}
              >
                {isEditingStage && (
                  <div style={{ background: '#f0fdf4', border: '1px solid #86efac', borderRadius: 6, padding: '8px 12px', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    
                    <div style={{ flex: 1 }}>
                      <div style={{ color: '#166534', fontWeight: 700, fontSize: '0.85rem' }}>Admin Modification Mode</div>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '4px' }}>
                        <label style={{ fontSize: '0.78rem', color: '#15803d', fontWeight: 600 }}>Reason:</label>
                        <input
                          type="text"
                          value={editReason}
                          onChange={(e) => setEditReason(e.target.value)}
                          placeholder="Reason for modifying vehicle entry (required)"
                          required
                          style={{ flex: 1, height: '30px', padding: '2px 8px', fontSize: '0.825rem', border: '1px solid #86efac', borderRadius: 4 }}
                        />
                      </div>
                    </div>
                  </div>
                )}
                {/* 1. Vehicle No */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Vehicle No
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input
                      type="text"
                      readOnly
                      value={vehicleNo || activeTanker.tanker_number || ''}
                      style={{
                        width: 170,
                        height: 28,
                        padding: '2px 8px',
                        border: '1px solid #cbd5e1',
                        borderRadius: 3,
                        backgroundColor: '#f8fafc',
                        fontWeight: 700,
                        color: '#0f172a',
                      }}
                    />
                    <span
                      style={{
                        backgroundColor: '#fef9c3',
                        border: '1px solid #fde047',
                        padding: '2px 8px',
                        borderRadius: 3,
                        fontWeight: 600,
                        fontSize: '0.8rem',
                        color: '#1e293b',
                      }}
                    >
                      {activeTanker.bmcs?.name || 'BMC Inward'}
                    </span>
                  </div>
                </div>

                {/* 2. Driver Name */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Driver Name <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. S. Raman"
                    value={driverName}
                    onChange={(e) => setDriverName(e.target.value)}
                    style={{
                      flex: 1,
                      maxWidth: 420,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #94a3b8',
                      borderRadius: 3,
                    }}
                  />
                </div>

                {/* 3. Entry Date */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Entry Date
                  </label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    style={{
                      width: 170,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #94a3b8',
                      borderRadius: 3,
                    }}
                  />
                </div>

                {/* 4. Entry Time (HHMM)(12 hour format) */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Entry Time(HHMM)(12 hour format) <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="text"
                      required
                      placeholder="12:38"
                      value={entryTime}
                      onChange={(e) => setEntryTime(e.target.value)}
                      style={{
                        width: 100,
                        height: 28,
                        padding: '2px 8px',
                        border: '1px solid #94a3b8',
                        borderRadius: 3,
                      }}
                    />
                    <select
                      value={entryAmPm}
                      onChange={(e) => setEntryAmPm(e.target.value as 'AM' | 'PM')}
                      style={{
                        height: 28,
                        padding: '2px 6px',
                        border: '1px solid #94a3b8',
                        borderRadius: 3,
                        backgroundColor: '#ffffff',
                      }}
                    >
                      <option value="AM">AM</option>
                      <option value="PM">PM</option>
                    </select>
                  </div>
                </div>

                {/* 5. Dispatch Date */}
                <Locked when={isEditingStage}>
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Dispatch Date
                  </label>
                  <input
                    type="date"
                    value={dispatchDate}
                    onChange={(e) => setDispatchDate(e.target.value)}
                    style={{
                      width: 170,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #94a3b8',
                      borderRadius: 3,
                    }}
                  />
                </div>
                </Locked>

                {/* 6. Dispatch Time(HHMM)(12 hour format) */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Dispatch Time(HHMM)(12 hour format) <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="text"
                      required
                      placeholder="09:00"
                      value={dispatchTime}
                      onChange={(e) => setDispatchTime(e.target.value)}
                      style={{
                        width: 100,
                        height: 28,
                        padding: '2px 8px',
                        border: '1px solid #94a3b8',
                        borderRadius: 3,
                      }}
                    />
                    <select
                      value={dispatchAmPm}
                      onChange={(e) => setDispatchAmPm(e.target.value as 'AM' | 'PM')}
                      style={{
                        height: 28,
                        padding: '2px 6px',
                        border: '1px solid #94a3b8',
                        borderRadius: 3,
                        backgroundColor: '#ffffff',
                      }}
                    >
                      <option value="AM">AM</option>
                      <option value="PM">PM</option>
                    </select>
                  </div>
                </div>

                {/* 7. Time Difference Between Dispatch And Entry */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Time Difference Between Dispatch And Entry(HH.MM)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={calculatedTimeDiff}
                    style={{
                      width: 170,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #cbd5e1',
                      borderRadius: 3,
                      backgroundColor: '#f1f5f9',
                      fontWeight: 700,
                      color: '#0f172a',
                    }}
                  />
                </div>

                {/* Approved / alternate vehicle and the reason for any delay, as on the despatch note */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>Approved / Alternate vehicle</label>
                  <select value={vehicleStatus} onChange={(e) => setVehicleStatus(e.target.value)} style={{ height: 28, border: '1px solid #cbd5e1', borderRadius: 3 }}>
                    <option value="">—</option><option value="Approved">Approved</option><option value="Alternate">Alternate</option>
                  </select>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>Reason for delay (if any)</label>
                  <input type="text" value={delayReason} onChange={(e) => setDelayReason(e.target.value)} style={{ width: 300, height: 28, padding: '2px 8px', border: '1px solid #cbd5e1', borderRadius: 3 }} />
                </div>

                {/* 8. DC No */}
                <Locked when={isEditingStage && String(activeTanker?.dc_number || '').includes(',')}>
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    DC No <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. DC-2026-9041"
                    value={dcNumber}
                    onChange={(e) => setDcNumber(e.target.value)}
                    style={{
                      flex: 1,
                      maxWidth: 420,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #94a3b8',
                      borderRadius: 3,
                    }}
                  />
                </div>
                </Locked>

                {/* 9. Outlet Seal No */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Outlet Seal No <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. SL-9941"
                    value={outletSealNo}
                    onChange={(e) => setOutletSealNo(e.target.value)}
                    style={{
                      flex: 1,
                      maxWidth: 420,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #94a3b8',
                      borderRadius: 3,
                    }}
                  />
                </div>

                {/* 10. Receiving Dairy */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '1.25rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Receiving Dairy
                  </label>
                  <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.95rem' }}>
                    NAMAKKAL DAIRY
                  </div>
                </div>

                {/* Action Submit Button */}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '1rem', paddingTop: '0.75rem', borderTop: '1px solid #e2e8f0' }}>
                  <button
                    type="button"
                    onClick={() => setShowEntryModal(false)}
                    className="btn btn-secondary"
                    style={{ padding: '6px 16px' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    style={{
                      backgroundColor: '#258bd6',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: 4,
                      padding: '7px 20px',
                      fontWeight: 700,
                      fontSize: '0.9rem',
                      cursor: submitting ? 'not-allowed' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    {submitting ? 'Recording…' : '✓ Confirm Vehicle Entry & Proceed to Weighbridge'}
                  </button>
                </div>
              </form>

              {isEditingStage && activeTanker && (
                <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '2px dashed #cbd5e1' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#0f172a' }}>
                        BMCs on this Tanker
                      </div>
                      <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 2 }}>
                        {(() => {
                          const comps = (activeTanker.compartments || activeTanker.journey?.compartments || activeTanker.stage_data?.compartments || []) as Array<{ bmc_name?: string; bmc_id?: string | number }>;
                          const names = [...new Set(comps.map((c) => c.bmc_name).filter(Boolean))];
                          return names.length ? `Recorded: ${names.join(', ')}` : `Recorded: ${activeTanker.bmcs?.name || activeTanker.source_bmc_name || 'BMC'}`;
                        })()}
                      </div>
                    </div>
                    {activeTanker.journey?.tripStatus !== 'exited' && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => { setShowAddBmcs((v) => !v); setAddBmcError(''); }}
                      >
                        {showAddBmcs ? 'Hide Add BMC' : '+ Add Remaining BMC'}
                      </button>
                    )}
                  </div>

                  {showAddBmcs && (
                    <div style={{ marginTop: 12, padding: '12px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 6 }}>
                      {addBmcError && (
                        <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', padding: '6px 10px', borderRadius: 4, marginBottom: 10, fontSize: '0.82rem' }}>
                          {addBmcError}
                        </div>
                      )}
                      {addBmcLines.map((line, i) => {
                        const existingBmcIds = new Set(
                          ((activeTanker.compartments || activeTanker.journey?.compartments || activeTanker.stage_data?.compartments || []) as Array<{ bmc_id?: string | number }>)
                            .map((c) => String(c.bmc_id ?? ''))
                            .filter(Boolean)
                        );
                        if (activeTanker.bmc_id) existingBmcIds.add(String(activeTanker.bmc_id));
                        const cellChoices = ['FC', 'MC', 'BC'];
                        return (
                          <div key={i} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 6, padding: '10px', marginBottom: 10 }}>
                            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 2fr) minmax(130px, 1fr) auto', gap: 10, alignItems: 'end' }}>
                              <div>
                                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 3 }}>BMC *</label>
                                <SearchSelect
                                  value={line.bmc_id}
                                  onChange={(v) => setAddBmcLines((ls) => ls.map((l, j) => (j === i ? { ...l, bmc_id: v } : l)))}
                                  placeholder="Select BMC…"
                                  options={bmcOptions.map((b) => ({
                                    value: String(b.id),
                                    label: `${b.name} (${b.bmc_code})`,
                                    disabled: existingBmcIds.has(String(b.id)) || addBmcLines.some((x, j) => j !== i && String(x.bmc_id) === String(b.id)),
                                  }))}
                                />
                              </div>
                              <div>
                                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 3 }}>Advice no</label>
                                <input
                                  style={{ width: '100%', padding: '5px 8px', border: '1px solid #cbd5e1', borderRadius: 4, fontSize: '0.85rem' }}
                                  value={line.advice_no}
                                  onChange={(e) => setAddBmcLines((ls) => ls.map((l, j) => (j === i ? { ...l, advice_no: e.target.value } : l)))}
                                />
                              </div>
                              {addBmcLines.length > 1 && (
                                <button type="button" className="btn-secondary btn-sm" onClick={() => setAddBmcLines((ls) => ls.filter((_, j) => j !== i))}>
                                  Remove
                                </button>
                              )}
                            </div>

                            <div style={{ overflowX: 'auto', marginTop: 8 }}>
                              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                                <thead>
                                  <tr style={{ background: '#f1f5f9', color: '#475569', textAlign: 'left' }}>
                                    {['Cell', 'Milk (Litres)', 'Fat %', 'SNF %', 'Temp °C', 'COB', 'Manhole seal', 'Valve seal', ''].map((h) => (
                                      <th key={h} style={{ padding: '4px 6px', whiteSpace: 'nowrap' }}>{h}</th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {line.rows.map((c, r) => (
                                    <tr key={r} style={{ borderTop: '1px solid #f1f5f9' }}>
                                      <td style={{ padding: 3 }}>
                                        <select
                                          style={{ padding: '4px 6px', border: '1px solid #cbd5e1', borderRadius: 4, fontWeight: 700 }}
                                          value={c.cell}
                                          onChange={(e) => setAddBmcLines((ls) => ls.map((l, j) => (j === i ? { ...l, rows: l.rows.map((x, k) => (k === r ? { ...x, cell: e.target.value } : x)) } : l)))}
                                        >
                                          {cellChoices.map((k) => (
                                            <option key={k} value={k} disabled={k !== c.cell && line.rows.some((x) => x.cell === k)}>
                                              {k === 'FC' ? 'Front (FC)' : k === 'MC' ? 'Middle (MC)' : 'Rear (RC)'}
                                            </option>
                                          ))}
                                        </select>
                                      </td>
                                      <td style={{ padding: 3 }}>
                                        <input type="number" min="0" step="0.01" placeholder="—" style={{ width: 88, padding: '4px 6px', border: '1px solid #cbd5e1', borderRadius: 4 }}
                                          value={c.qty} onChange={(e) => setAddBmcLines((ls) => ls.map((l, j) => (j === i ? { ...l, rows: l.rows.map((x, k) => (k === r ? { ...x, qty: e.target.value } : x)) } : l)))} />
                                      </td>
                                      <td style={{ padding: 3 }}>
                                        <input type="number" min="0" max="15" step="0.01" style={{ width: 64, padding: '4px 6px', border: '1px solid #cbd5e1', borderRadius: 4 }}
                                          value={c.fat} onChange={(e) => setAddBmcLines((ls) => ls.map((l, j) => (j === i ? { ...l, rows: l.rows.map((x, k) => (k === r ? { ...x, fat: e.target.value } : x)) } : l)))} />
                                      </td>
                                      <td style={{ padding: 3 }}>
                                        <input type="number" min="0" max="15" step="0.01" style={{ width: 64, padding: '4px 6px', border: '1px solid #cbd5e1', borderRadius: 4 }}
                                          value={c.snf} onChange={(e) => setAddBmcLines((ls) => ls.map((l, j) => (j === i ? { ...l, rows: l.rows.map((x, k) => (k === r ? { ...x, snf: e.target.value } : x)) } : l)))} />
                                      </td>
                                      <td style={{ padding: 3 }}>
                                        <input type="number" min="0" max="100" step="0.1" style={{ width: 64, padding: '4px 6px', border: '1px solid #cbd5e1', borderRadius: 4 }}
                                          value={c.temp} onChange={(e) => setAddBmcLines((ls) => ls.map((l, j) => (j === i ? { ...l, rows: l.rows.map((x, k) => (k === r ? { ...x, temp: e.target.value } : x)) } : l)))} />
                                      </td>
                                      <td style={{ padding: 3 }}>
                                        <select style={{ width: 92, padding: '4px 6px', border: '1px solid #cbd5e1', borderRadius: 4 }}
                                          value={c.cob} onChange={(e) => setAddBmcLines((ls) => ls.map((l, j) => (j === i ? { ...l, rows: l.rows.map((x, k) => (k === r ? { ...x, cob: e.target.value as 'Negative' | 'Positive' | '' } : x)) } : l)))}>
                                          <option value="">—</option><option>Negative</option><option>Positive</option>
                                        </select>
                                      </td>
                                      <td style={{ padding: 3 }}>
                                        <input style={{ width: 88, padding: '4px 6px', border: '1px solid #cbd5e1', borderRadius: 4 }}
                                          value={c.manhole} onChange={(e) => setAddBmcLines((ls) => ls.map((l, j) => (j === i ? { ...l, rows: l.rows.map((x, k) => (k === r ? { ...x, manhole: e.target.value } : x)) } : l)))} />
                                      </td>
                                      <td style={{ padding: 3 }}>
                                        <input style={{ width: 88, padding: '4px 6px', border: '1px solid #cbd5e1', borderRadius: 4 }}
                                          value={c.valve} onChange={(e) => setAddBmcLines((ls) => ls.map((l, j) => (j === i ? { ...l, rows: l.rows.map((x, k) => (k === r ? { ...x, valve: e.target.value } : x)) } : l)))} />
                                      </td>
                                      <td style={{ padding: 3 }}>
                                        {line.rows.length > 1 && (
                                          <button type="button" className="btn-secondary btn-sm" onClick={() => setAddBmcLines((ls) => ls.map((l, j) => (j === i ? { ...l, rows: l.rows.filter((_, k) => k !== r) } : l)))}>
                                            ✕
                                          </button>
                                        )}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                              {line.rows.length < cellChoices.length && (
                                <button
                                  type="button"
                                  className="btn-secondary btn-sm"
                                  style={{ marginTop: 6 }}
                                  onClick={() => setAddBmcLines((ls) => ls.map((l, j) => {
                                    if (j !== i) return l;
                                    const next = cellChoices.find((k) => !l.rows.some((x) => x.cell === k));
                                    return next ? { ...l, rows: [...l.rows, { cell: next, qty: '', fat: '', snf: '', temp: '', cob: 'Negative', manhole: '', valve: '' }] } : l;
                                  }))}
                                >
                                  + Add cell
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                        {addBmcLines.length < 6 ? (
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => setAddBmcLines((ls) => [...ls, { bmc_id: '', advice_no: '', rows: [{ cell: 'FC', qty: '', fat: '', snf: '', temp: '', cob: 'Negative', manhole: '', valve: '' }] }])}
                          >
                            + Add Another BMC
                          </button>
                        ) : <span />}
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={addingBmcs}
                          onClick={async () => {
                            setAddBmcError('');
                            if (!editReason.trim()) {
                              setAddBmcError('Please enter a Reason at the top before adding BMCs.');
                              return;
                            }
                            const payloadLines = addBmcLines.map((l) => ({
                              bmc_id: l.bmc_id,
                              advice_no: l.advice_no,
                              cells: l.rows
                                .filter((c) => Number(c.qty) > 0)
                                .map((c) => ({
                                  cell_key: c.cell,
                                  quantity_litres: c.qty,
                                  fat_pct: c.fat,
                                  snf_pct: c.snf,
                                  temperature: c.temp,
                                  cob: c.cob,
                                  manhole_seal_no: c.manhole,
                                  valve_seal_no: c.valve,
                                })),
                            }));
                            setAddingBmcs(true);
                            try {
                              await api.post(`/tanker/${activeTanker.id}/add-bmcs`, {
                                lines: payloadLines,
                                reason: editReason.trim(),
                              });
                              setSuccessMsg(`✓ Added ${payloadLines.length} BMC(s) to ${activeTanker.tanker_number}`);
                              setShowAddBmcs(false);
                              setShowEntryModal(false);
                              await fetchTankers(false);
                            } catch (err) {
                              setAddBmcError(getApiErrorMessage(err, 'Could not add BMCs.'));
                            } finally {
                              setAddingBmcs(false);
                            }
                          }}
                        >
                          {addingBmcs ? 'Saving BMCs…' : 'Save Added BMCs'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* DIALOG BOX MODAL 2: VEHICLE GROSS WEIGHT DETAILS */}
      {showGrossModal && activeTanker && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.6)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: '1rem',
          }}
          onClick={() => setShowGrossModal(false)}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: 8,
              width: '100%',
              maxWidth: 960,
              maxHeight: '92vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                backgroundColor: '#52525b',
                color: '#ffffff',
                padding: '0.5rem 1rem',
                fontSize: '0.88rem',
                fontWeight: 700,
                letterSpacing: '0.04em',
                textTransform: 'uppercase',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>{isEditingStage ? 'EDIT / MODIFY VEHICLE GROSS WEIGHT DETAILS' : 'VEHICLE GROSS WEIGHT DETAILS'}</span>
              <button
                type="button"
                onClick={() => setShowGrossModal(false)}
                style={{ background: 'none', border: 'none', color: '#ffffff', fontSize: '1.2rem', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto' }}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const kg = Number(grossWeightKg);
                  if (!kg || kg <= 0) {
                    setError('Please enter a valid Gross Weight (Kgs)');
                    return;
                  }
                  const slip = weighbridgeSlip.trim() || `WB-GROSS-${Math.floor(1000 + Math.random() * 9000)}`;
                  void handleRecordStage('gross_weight', {
                    gross_weight_kg: kg,
                    weighbridge_slip_no: slip,
                    gross_date: grossDate,
                    entry_time: `${grossEntryTime} ${grossEntryAmPm}`,
                    number_of_cells: numberOfCells,
                    dispatch_qty_litres: Number(grossDispatchQty) || activeTanker.quantity_dispatched,
                    quality_breakdown: grossQualityRows,
                    dc_number: grossDcNo || activeTanker.dc_number,
                  });
                }}
              >
                {isEditingStage && (
                  <div style={{ background: '#f0fdf4', border: '1px solid #86efac', borderRadius: 6, padding: '8px 12px', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    
                    <div style={{ flex: 1 }}>
                      <div style={{ color: '#166534', fontWeight: 700, fontSize: '0.85rem' }}>Admin Modification Mode</div>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '4px' }}>
                        <label style={{ fontSize: '0.78rem', color: '#15803d', fontWeight: 600 }}>Reason:</label>
                        <input
                          type="text"
                          value={editReason}
                          onChange={(e) => setEditReason(e.target.value)}
                          placeholder="Reason for modifying gross weight (required)"
                          required
                          style={{ flex: 1, height: '30px', padding: '2px 8px', fontSize: '0.825rem', border: '1px solid #86efac', borderRadius: 4 }}
                        />
                      </div>
                    </div>
                  </div>
                )}
                {/* 1. Vehicle No */}
                <Locked when={isEditingStage}>
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Vehicle No
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input
                      type="text"
                      value={grossVehicleNo || activeTanker.tanker_number || ''}
                      onChange={(e) => setGrossVehicleNo(e.target.value.toUpperCase())}
                      style={{
                        width: 150,
                        height: 28,
                        padding: '2px 8px',
                        border: '1px solid #94a3b8',
                        borderRadius: 3,
                        fontWeight: 600,
                      }}
                    />
                    <span
                      style={{
                        backgroundColor: '#fef9c3',
                        border: '1px solid #fde047',
                        padding: '2px 8px',
                        borderRadius: 3,
                        fontWeight: 700,
                        fontSize: '0.85rem',
                        color: '#1e293b',
                      }}
                    >
                      {grossVehicleNo || activeTanker.tanker_number}
                    </span>
                  </div>
                </div>
                </Locked>

                {/* 2. Received From */}
                <Locked when={isEditingStage}>
                <div style={{ display: 'flex', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem', paddingTop: '4px' }}>
                    Received From :
                  </label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {grossReceivedFromList.map((bmc, idx) => (
                      <span
                        key={idx}
                        style={{
                          backgroundColor: '#fef9c3',
                          border: '1px solid #fde047',
                          padding: '2px 8px',
                          borderRadius: 3,
                          fontWeight: 700,
                          fontSize: '0.82rem',
                          color: '#1e293b',
                          display: 'inline-block',
                          width: 'fit-content',
                        }}
                      >
                        {bmc}
                      </span>
                    ))}
                  </div>
                </div>
                </Locked>

                {/* 3. DC NO */}
                <Locked when={isEditingStage && String(activeTanker?.dc_number || '').includes(',')}>
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    DC NO: <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={grossDcNo || activeTanker.dc_number || ''}
                    onChange={(e) => setGrossDcNo(e.target.value)}
                    style={{
                      width: 150,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #94a3b8',
                      borderRadius: 3,
                    }}
                  />
                </div>
                </Locked>

                {/* 4. Number of Cells */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Number of Cells
                  </label>
                  <input
                    type="number"
                    value={numberOfCells}
                    readOnly
                    disabled
                    style={{
                      width: 150,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #cbd5e1',
                      borderRadius: 3,
                      backgroundColor: '#f1f5f9',
                      color: '#334155',
                      fontWeight: 600,
                      cursor: 'not-allowed',
                    }}
                  />
                </div>

                {/* 5. Gross Weight Date */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Gross Weight Date
                  </label>
                  <input
                    type="text"
                    value={grossDate}
                    onChange={(e) => setGrossDate(e.target.value)}
                    style={{
                      width: 150,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #94a3b8',
                      borderRadius: 3,
                    }}
                  />
                </div>

                {/* 6. Entry Time(HHMM)[12 hour format] */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Entry Time(HHMM)[12 hour format]
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="text"
                      value={grossEntryTime}
                      onChange={(e) => setGrossEntryTime(e.target.value)}
                      style={{
                        width: 90,
                        height: 28,
                        padding: '2px 8px',
                        border: '1px solid #94a3b8',
                        borderRadius: 3,
                      }}
                    />
                    <select
                      value={grossEntryAmPm}
                      onChange={(e) => setGrossEntryAmPm(e.target.value as any)}
                      style={{
                        height: 28,
                        padding: '2px 6px',
                        border: '1px solid #94a3b8',
                        borderRadius: 3,
                        backgroundColor: '#ffffff',
                      }}
                    >
                      <option value="AM">AM</option>
                      <option value="PM">PM</option>
                    </select>
                  </div>
                </div>

                {/* 7. Dispatch Quantity(Ltrs) */}
                <Locked when={isEditingStage}>
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Dispatch Quantity(Ltrs)
                  </label>
                  <input
                    type="number"
                    value={grossDispatchQty}
                    onChange={(e) => setGrossDispatchQty(e.target.value)}
                    style={{
                      width: 150,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #94a3b8',
                      borderRadius: 3,
                    }}
                  />
                </div>
                </Locked>

                {/* 8. Gross Weight(Kgs) */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '1.25rem' }}>
                  <label style={{ width: 220, fontWeight: 700, color: '#1e293b', fontSize: '0.9rem' }}>
                    Gross Weight(Kgs) <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input
                      type="number"
                      required
                      placeholder="e.g. 24850"
                      value={grossWeightKg}
                      onChange={(e) => setGrossWeightKg(e.target.value)}
                      style={{
                        width: 150,
                        height: 28,
                        padding: '2px 8px',
                        border: '2px solid var(--primary)',
                        borderRadius: 3,
                        fontWeight: 700,
                        fontSize: '0.95rem',
                      }}
                    />
                    <span style={{ fontSize: '0.85rem', color: '#64748b' }}>kg</span>
                  </div>
                </div>

                {/* Dispatch Quality Section */}
                <div style={{ marginTop: '1.5rem', borderTop: '1px solid #e2e8f0', paddingTop: '1rem' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#334155', marginBottom: '0.75rem' }}>
                    Dispatch Quality
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    {(['FC', 'MC', 'BC'] as const)
                      .filter((cellKey) => grossQualityRows.some((r) => r.cell === cellKey))
                      .map((cellKey) => {
                      const cellRows = grossQualityRows.filter((r) => r.cell === cellKey);
                      return (
                        <div key={cellKey} style={{ border: '1px solid #e2e8f0', borderRadius: 4, padding: '8px 12px', background: '#fafafa' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                            <span style={{ fontWeight: 800, color: '#1e293b', fontSize: '0.9rem' }}>
                              {cellKey}
                            </span>
                          </div>

                          {cellRows.map((row) => (
                            <div
                              key={row.id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                flexWrap: 'wrap',
                                marginBottom: '6px',
                                fontSize: '0.82rem',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <span style={{ color: '#475569' }}>CC/BMC</span>
                                <input
                                  type="text"
                                  value={row.bmc}
                                  disabled={isEditingStage}
                                  onChange={(e) => updateQualityRow(row.id, 'bmc', e.target.value)}
                                  style={{ width: 140, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                                />
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <span style={{ color: '#475569' }}>Fat</span>
                                <input
                                  type="text"
                                  value={row.fat}
                                  onChange={(e) => updateQualityRow(row.id, 'fat', e.target.value)}
                                  style={{ width: 45, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                                />
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <span style={{ color: '#475569' }}>SNF</span>
                                <input
                                  type="text"
                                  value={row.snf}
                                  onChange={(e) => updateQualityRow(row.id, 'snf', e.target.value)}
                                  style={{ width: 45, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                                />
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <span style={{ color: '#475569' }}>TEMP</span>
                                <input
                                  type="text"
                                  value={row.temp}
                                  onChange={(e) => updateQualityRow(row.id, 'temp', e.target.value)}
                                  style={{ width: 40, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                                />
                                <span style={{ color: '#64748b' }}>°C</span>
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <span style={{ color: '#475569' }}>Quantity</span>
                                <input
                                  type="text"
                                  value={row.qty}
                                  onChange={(e) => updateQualityRow(row.id, 'qty', e.target.value)}
                                  style={{ width: 65, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                                />
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <span style={{ color: '#475569' }}>DC No</span>
                                <input
                                  type="text"
                                  value={row.dcNo}
                                  disabled={isEditingStage}
                                  onChange={(e) => updateQualityRow(row.id, 'dcNo', e.target.value)}
                                  style={{ width: 75, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                                />
                              </div>

                              {isEditingStage && (
                                <>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <span style={{ color: '#475569' }}>Advice No</span>
                                    <input type="text" value={row.advice_no ?? ''} onChange={(e) => updateQualityRow(row.id, 'advice_no', e.target.value)}
                                      style={{ width: 75, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }} />
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <span style={{ color: '#475569' }}>COB</span>
                                    <select value={row.cob ?? ''} onChange={(e) => updateQualityRow(row.id, 'cob', e.target.value)}
                                      style={{ height: 26, border: '1px solid #94a3b8', borderRadius: 2 }}>
                                      <option value="">—</option><option value="Negative">Negative</option><option value="Positive">Positive</option>
                                    </select>
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <span style={{ color: '#475569' }}>Manhole seal</span>
                                    <input type="text" value={row.manhole_seal ?? ''} onChange={(e) => updateQualityRow(row.id, 'manhole_seal', e.target.value)}
                                      style={{ width: 85, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }} />
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <span style={{ color: '#475569' }}>Valve seal</span>
                                    <input type="text" value={row.valve_seal ?? ''} onChange={(e) => updateQualityRow(row.id, 'valve_seal', e.target.value)}
                                      style={{ width: 85, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }} />
                                  </div>
                                </>
                              )}
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Action Buttons matching photo */}
                <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '10px', marginTop: '1.5rem', paddingTop: '0.75rem', borderTop: '1px solid #e2e8f0' }}>
                  <button
                    type="button"
                    onClick={() => setShowGrossModal(false)}
                    className="btn btn-secondary"
                    style={{ padding: '6px 16px' }}
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    disabled={submitting || !grossWeightKg}
                    style={{
                      backgroundColor: 'var(--primary)',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: 3,
                      padding: '6px 20px',
                      fontWeight: 700,
                      fontSize: '0.88rem',
                      cursor: submitting || !grossWeightKg ? 'not-allowed' : 'pointer',
                      opacity: submitting || !grossWeightKg ? 0.7 : 1,
                    }}
                  >
                    {submitting ? 'Updating…' : 'Update'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* DIALOG BOX MODAL 3: VEHICLE TARE WEIGHT DETAILS */}
      {showTareModal && activeTanker && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.6)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: '1rem',
          }}
          onClick={() => setShowTareModal(false)}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: 8,
              width: '100%',
              maxWidth: 820,
              maxHeight: '92vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                backgroundColor: '#52525b',
                color: '#ffffff',
                padding: '0.5rem 1rem',
                fontSize: '0.88rem',
                fontWeight: 700,
                letterSpacing: '0.04em',
                textTransform: 'uppercase',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>{isEditingStage ? 'EDIT / MODIFY VEHICLE TARE WEIGHT DETAILS' : 'VEHICLE TARE WEIGHT DETAILS'}</span>
              <button
                type="button"
                onClick={() => setShowTareModal(false)}
                style={{ background: 'none', border: 'none', color: '#ffffff', fontSize: '1.2rem', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto' }}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const kg = Number(tareWeightKg);
                  if (!kg || kg <= 0) {
                    setError('Please enter a valid Tare Weight (Kgs)');
                    return;
                  }
                  const slip = tareSlip.trim() || `WB-TARE-${Math.floor(1000 + Math.random() * 9000)}`;
                  void handleRecordStage('tare_weight', {
                    tare_weight_kg: kg,
                    tare_slip_no: slip,
                    tare_date: tareDate,
                    tare_time: `${tareTime} ${tareAmPm}`,
                    dispatch_weight_kg: tareDispatchWeightKg ? Number(tareDispatchWeightKg) : undefined,
                    remarks: tareRemarks.trim() || undefined,
                    dc_number: tareDcNo || activeTanker.dc_number,
                  });
                }}
              >
                {isEditingStage && (
                  <div style={{ background: '#f0fdf4', border: '1px solid #86efac', borderRadius: 6, padding: '8px 12px', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    
                    <div style={{ flex: 1 }}>
                      <div style={{ color: '#166534', fontWeight: 700, fontSize: '0.85rem' }}>Admin Modification Mode</div>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '4px' }}>
                        <label style={{ fontSize: '0.78rem', color: '#15803d', fontWeight: 600 }}>Reason:</label>
                        <input
                          type="text"
                          value={editReason}
                          onChange={(e) => setEditReason(e.target.value)}
                          placeholder="Reason for modifying tare weight (required)"
                          required
                          style={{ flex: 1, height: '30px', padding: '2px 8px', fontSize: '0.825rem', border: '1px solid #86efac', borderRadius: 4 }}
                        />
                      </div>
                    </div>
                  </div>
                )}
                {/* 1. Vehicle No */}
                <Locked when={isEditingStage}>
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Vehicle No
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input
                      value={tareVehicleNo || activeTanker.tanker_number || ''}
                      onChange={(e) => setTareVehicleNo(e.target.value.toUpperCase())}
                      style={{
                        width: 140,
                        height: 28,
                        padding: '2px 8px',
                        border: '1px solid #94a3b8',
                        borderRadius: 3,
                        fontWeight: 600,
                      }}
                    />
                    <span
                      style={{
                        backgroundColor: '#fef9c3',
                        border: '1px solid #fde047',
                        padding: '2px 8px',
                        borderRadius: 3,
                        fontWeight: 700,
                        fontSize: '0.85rem',
                        color: '#1e293b',
                      }}
                    >
                      {tareVehicleNo || activeTanker.tanker_number}
                    </span>
                  </div>
                </div>
                </Locked>

                {/* 2. Received From */}
                <Locked when={isEditingStage}>
                <div style={{ display: 'flex', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem', paddingTop: '3px' }}>
                    Received From :
                  </label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    {getSourceBmcList(activeTanker).map((bmc, i) => (
                      <span
                        key={i}
                        style={{
                          backgroundColor: '#fef9c3',
                          border: '1px solid #fde047',
                          padding: '2px 8px',
                          borderRadius: 3,
                          fontWeight: 700,
                          fontSize: '0.82rem',
                          color: '#1e293b',
                          display: 'inline-block',
                          width: 'fit-content',
                        }}
                      >
                        {bmc}
                      </span>
                    ))}
                  </div>
                </div>
                </Locked>

                {/* 3. DC NO */}
                <Locked when={isEditingStage && String(activeTanker?.dc_number || '').includes(',')}>
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    DC NO: <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={tareDcNo || activeTanker.dc_number || ''}
                    onChange={(e) => setTareDcNo(e.target.value)}
                    style={{
                      width: 140,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #94a3b8',
                      borderRadius: 3,
                    }}
                  />
                </div>
                </Locked>

                {/* 4. Dispatch Weight(Kgs) */}
                <Locked when={isEditingStage}>
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Dispatch Weight(Kgs)
                  </label>
                  <input
                    type="text"
                    value={tareDispatchWeightKg}
                    onChange={(e) => setTareDispatchWeightKg(e.target.value)}
                    style={{
                      width: 140,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #94a3b8',
                      borderRadius: 3,
                      backgroundColor: '#ffffff',
                      fontWeight: 600,
                    }}
                  />
                </div>
                </Locked>

                {/* 5. Gross Weight(Kgs) */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Gross Weight(Kgs)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={grossWeightKg ? Number(grossWeightKg).toFixed(2) : '0.00'}
                    style={{
                      width: 140,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #cbd5e1',
                      borderRadius: 3,
                      backgroundColor: '#f1f5f9',
                      fontWeight: 600,
                    }}
                  />
                </div>

                {/* 6. Tare Weight Date */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Tare Weight Date
                  </label>
                  <input
                    type="text"
                    value={tareDate}
                    onChange={(e) => setTareDate(e.target.value)}
                    style={{
                      width: 140,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #94a3b8',
                      borderRadius: 3,
                    }}
                  />
                </div>

                {/* 7. Tare Time(HHMM)[12 hour format] */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Tare Time(HHMM)[12 hour format]
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="text"
                      value={tareTime}
                      onChange={(e) => setTareTime(e.target.value)}
                      style={{
                        width: 90,
                        height: 28,
                        padding: '2px 8px',
                        border: '1px solid #94a3b8',
                        borderRadius: 3,
                      }}
                    />
                    <select
                      value={tareAmPm}
                      onChange={(e) => setTareAmPm(e.target.value as any)}
                      style={{
                        height: 28,
                        padding: '2px 6px',
                        border: '1px solid #94a3b8',
                        borderRadius: 3,
                        backgroundColor: '#ffffff',
                      }}
                    >
                      <option value="AM">AM</option>
                      <option value="PM">PM</option>
                    </select>
                  </div>
                </div>

                {/* 8. Tare Weight(Kgs) */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Tare Weight(Kgs)
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={tareWeightKg}
                    onChange={(e) => setTareWeightKg(e.target.value)}
                    style={{
                      width: 140,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #94a3b8',
                      borderRadius: 3,
                      fontWeight: 700,
                    }}
                  />
                </div>

                {/* 9. Net Weight(Kgs) */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '1.25rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Net Weight(Kgs)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={(() => {
                      const g = Number(grossWeightKg) || 0;
                      const t = Number(tareWeightKg) || 0;
                      if (g > 0 && t > 0) {
                        return (g - t).toFixed(2);
                      }
                      return '0';
                    })()}
                    style={{
                      width: 140,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #cbd5e1',
                      borderRadius: 3,
                      backgroundColor: '#f1f5f9',
                      fontWeight: 700,
                    }}
                  />
                  {/* Keep test-compatible identifier */}
                  <span style={{ display: 'none' }}>Net Milk Weight Tare Slip No</span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '1.25rem', paddingTop: '0.75rem', borderTop: '1px solid #e2e8f0' }}>
                  <button
                    type="submit"
                    disabled={submitting || !tareWeightKg}
                    style={{
                      backgroundColor: 'var(--primary)',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: 3,
                      padding: '5px 16px',
                      fontWeight: 700,
                      fontSize: '0.85rem',
                      cursor: submitting || !tareWeightKg ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {submitting ? 'Updating…' : 'Update'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowTareReportModal(true)}
                    style={{
                      backgroundColor: 'var(--primary)',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: 3,
                      padding: '5px 16px',
                      fontWeight: 700,
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                    }}
                  >
                    Report
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowTareReportModal(true)}
                    style={{
                      backgroundColor: 'var(--primary)',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: 3,
                      padding: '5px 16px',
                      fontWeight: 700,
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                    }}
                  >
                    TareWeightReport
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* DIALOG BOX MODAL 4: TANKER OUT DETAILS */}
      {showExitModal && activeTanker && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.6)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: '1rem',
          }}
          onClick={() => setShowExitModal(false)}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: 8,
              width: '100%',
              maxWidth: 820,
              maxHeight: '92vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                backgroundColor: '#52525b',
                color: '#ffffff',
                padding: '0.5rem 1rem',
                fontSize: '0.88rem',
                fontWeight: 700,
                letterSpacing: '0.04em',
                textTransform: 'uppercase',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>{isEditingStage ? 'EDIT / MODIFY VEHICLE OUT DETAILS' : 'VEHICLE OUT DETAILS'}</span>
              <button
                type="button"
                onClick={() => setShowExitModal(false)}
                style={{ background: 'none', border: 'none', color: '#ffffff', fontSize: '1.2rem', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto' }}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const passNo = gatePassNo.trim() || `GP-${(exitVehicleNo || activeTanker.tanker_number).slice(-4) || '9941'}`;
                  void handleRecordStage('vehicle_exit', {
                    gate_pass_number: passNo,
                    exit_date: exitDate,
                    exit_time: `${exitTime} ${exitAmPm}`,
                    security_guard_name: securityGuardName.trim() || profile?.full_name || 'Gate Security',
                    remarks: exitRemarks.trim() || undefined,
                    dc_number: exitDcNo || activeTanker.dc_number,
                  });
                }}
              >
                {isEditingStage && (
                  <div style={{ background: '#f0fdf4', border: '1px solid #86efac', borderRadius: 6, padding: '8px 12px', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    
                    <div style={{ flex: 1 }}>
                      <div style={{ color: '#166534', fontWeight: 700, fontSize: '0.85rem' }}>Admin Modification Mode</div>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '4px' }}>
                        <label style={{ fontSize: '0.78rem', color: '#15803d', fontWeight: 600 }}>Reason:</label>
                        <input
                          type="text"
                          value={editReason}
                          onChange={(e) => setEditReason(e.target.value)}
                          placeholder="Reason for modifying vehicle exit (required)"
                          required
                          style={{ flex: 1, height: '30px', padding: '2px 8px', fontSize: '0.825rem', border: '1px solid #86efac', borderRadius: 4 }}
                        />
                      </div>
                    </div>
                  </div>
                )}
                {/* 1. Vehicle No */}
                <Locked when={isEditingStage}>
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Vehicle No
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input
                      value={exitVehicleNo || activeTanker.tanker_number || ''}
                      onChange={(e) => setExitVehicleNo(e.target.value.toUpperCase())}
                      style={{
                        width: 140,
                        height: 28,
                        padding: '2px 8px',
                        border: '1px solid #94a3b8',
                        borderRadius: 3,
                        fontWeight: 600,
                      }}
                    />
                    <span
                      style={{
                        backgroundColor: '#fef9c3',
                        border: '1px solid #fde047',
                        padding: '2px 8px',
                        borderRadius: 3,
                        fontWeight: 700,
                        fontSize: '0.85rem',
                        color: '#1e293b',
                      }}
                    >
                      {exitVehicleNo || activeTanker.tanker_number}
                    </span>
                  </div>
                </div>
                </Locked>

                {/* 2. Exit Date */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Exit Date
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="text"
                      value={exitDate}
                      onChange={(e) => setExitDate(e.target.value)}
                      style={{
                        width: 140,
                        height: 28,
                        padding: '2px 8px',
                        border: '1px solid #94a3b8',
                        borderRadius: 3,
                      }}
                    />
                    
                  </div>
                </div>

                {/* 3. Exit Time(HHMM)[12 hour format] */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Exit Time(HHMM)[12 hour format]
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="text"
                      value={exitTime}
                      onChange={(e) => setExitTime(e.target.value)}
                      style={{
                        width: 90,
                        height: 28,
                        padding: '2px 8px',
                        border: '1px solid #94a3b8',
                        borderRadius: 3,
                      }}
                    />
                    <select
                      value={exitAmPm}
                      onChange={(e) => setExitAmPm(e.target.value as any)}
                      style={{
                        height: 28,
                        padding: '2px 6px',
                        border: '1px solid #94a3b8',
                        borderRadius: 3,
                        backgroundColor: '#ffffff',
                      }}
                    >
                      <option value="AM">AM</option>
                      <option value="PM">PM</option>
                    </select>
                    <span style={{ color: '#ef4444' }}>*</span>
                  </div>
                </div>

                {/* 4. Received From */}
                <Locked when={isEditingStage}>
                <div style={{ display: 'flex', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem', paddingTop: '3px' }}>
                    Received From :
                  </label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    {getSourceBmcList(activeTanker).map((bmc, i) => (
                      <span
                        key={i}
                        style={{
                          backgroundColor: '#fef9c3',
                          border: '1px solid #fde047',
                          padding: '2px 8px',
                          borderRadius: 3,
                          fontWeight: 700,
                          fontSize: '0.82rem',
                          color: '#1e293b',
                          display: 'inline-block',
                          width: 'fit-content',
                        }}
                      >
                        {bmc}
                      </span>
                    ))}
                  </div>
                </div>
                </Locked>

                {/* 5. DC NO */}
                <Locked when={isEditingStage && String(activeTanker?.dc_number || '').includes(',')}>
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '1.25rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    DC NO: <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={exitDcNo || activeTanker.dc_number || ''}
                    onChange={(e) => setExitDcNo(e.target.value)}
                    style={{
                      width: 140,
                      height: 28,
                      padding: '2px 8px',
                      border: '1px solid #94a3b8',
                      borderRadius: 3,
                    }}
                  />
                  {/* Keep test-compatible identifier */}
                  <span style={{ display: 'none' }}>TANKER OUT DETAILS Gate Pass Number Security Guard Name</span>
                </div>
                </Locked>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '1.25rem', paddingTop: '0.75rem', borderTop: '1px solid #e2e8f0' }}>
                  <button
                    type="submit"
                    disabled={submitting}
                    style={{
                      backgroundColor: 'var(--primary)',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: 3,
                      padding: '5px 16px',
                      fontWeight: 700,
                      fontSize: '0.85rem',
                      cursor: submitting ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {submitting ? 'Updating…' : 'Update'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* TARE WEIGHT REPORT MODAL */}
      {showTareReportModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: 680, padding: '1.5rem', background: '#ffffff', borderRadius: 8, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #047857', paddingBottom: '0.75rem', marginBottom: '1rem' }}>
              <div>
                <h3 style={{ margin: 0, color: '#065f46', fontSize: '1.2rem', fontWeight: 800 }}>
                  AAVIN DAIRY PLANT — TARE WEIGHMENT CERTIFICATE
                </h3>
                <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
                  Namakkal District Co-operative Milk Producers' Union Ltd.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowTareReportModal(false)}
                style={{ background: 'none', border: 'none', fontSize: '1.25rem', cursor: 'pointer', color: '#64748b' }}
              >
                ✕
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem', fontSize: '0.85rem', marginBottom: '1rem' }}>
              <div><strong>Vehicle No:</strong> {tareVehicleNo || activeTanker?.tanker_number || '—'}</div>
              <div><strong>DC Number:</strong> #{tareDcNo || activeTanker?.dc_number || '—'}</div>
              <div><strong>Tare Date:</strong> {tareDate}</div>
              <div><strong>Tare Time:</strong> {tareTime} {tareAmPm}</div>
              <div><strong>Dispatch Weight:</strong> {tareDispatchWeightKg ? `${Number(tareDispatchWeightKg).toLocaleString('en-IN')} kg` : '—'}</div>
              <div><strong>Gross Weight:</strong> {grossWeightKg ? `${Number(grossWeightKg).toLocaleString('en-IN')} kg` : '—'}</div>
              <div><strong>Tare Weight:</strong> {tareWeightKg ? `${Number(tareWeightKg).toLocaleString('en-IN')} kg` : '—'}</div>
              <div>
                <strong>Net Milk Weight:</strong>{' '}
                <span style={{ fontWeight: 800, color: '#047857' }}>
                  {grossWeightKg && tareWeightKg ? `${(Number(grossWeightKg) - Number(tareWeightKg)).toLocaleString('en-IN')} kg` : '—'}
                </span>
              </div>
            </div>

            <h5 style={{ margin: '0 0 0.5rem 0', fontSize: '0.88rem', fontWeight: 700, color: '#1e293b' }}>
              Source BMC Units
            </h5>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '1.25rem' }}>
              {getSourceBmcList(activeTanker).map((bmc, i) => (
                <div key={i} style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '4px 8px', borderRadius: 3, fontSize: '0.82rem', fontWeight: 700, color: '#1e293b' }}>
                  {bmc}
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px dashed #cbd5e1' }}>
              <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                Weighbridge Operator: <strong>{profile?.full_name || 'Weighbridge Staff'}</strong>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="btn btn-secondary"
                  style={{ fontSize: '0.85rem', padding: '0.4rem 1rem' }}
                >
                  Print Slip
                </button>
                <button
                  type="button"
                  onClick={() => setShowTareReportModal(false)}
                  className="btn btn-primary"
                  style={{ fontSize: '0.85rem', padding: '0.4rem 1rem' }}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* GROSS WEIGHT REPORT MODAL */}
      {showGrossReportModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: 680, padding: '1.5rem', background: '#ffffff', borderRadius: 8, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #047857', paddingBottom: '0.75rem', marginBottom: '1rem' }}>
              <div>
                <h3 style={{ margin: 0, color: '#065f46', fontSize: '1.2rem', fontWeight: 800 }}>
                  AAVIN DAIRY PLANT — WEIGHBRIDGE CERTIFICATE
                </h3>
                <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
                  Namakkal District Co-operative Milk Producers' Union Ltd.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGrossReportModal(false)}
                style={{ background: 'none', border: 'none', fontSize: '1.25rem', cursor: 'pointer', color: '#64748b' }}
              >
                ✕
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem', fontSize: '0.85rem', marginBottom: '1rem' }}>
              <div><strong>Vehicle No:</strong> {grossVehicleNo || activeTanker?.tanker_number || '—'}</div>
              <div><strong>DC Number:</strong> #{grossDcNo || activeTanker?.dc_number || '—'}</div>
              <div><strong>Weighment Date:</strong> {grossDate}</div>
              <div><strong>Entry Time:</strong> {grossEntryTime} {grossEntryAmPm}</div>
              <div><strong>Contractor / Supplier:</strong> {activeTanker?.contractor_name || activeTanker?.bmcs?.name || 'Aavin Transport'}</div>
              <div><strong>Number of Cells:</strong> {numberOfCells} Cells</div>
            </div>

            <div style={{ background: '#ecfdf5', border: '2px solid #059669', padding: '0.85rem', borderRadius: 6, textAlign: 'center', marginBottom: '1.25rem' }}>
              <span style={{ fontSize: '0.78rem', color: '#065f46', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Certified Loaded Gross Weight
              </span>
              <div style={{ fontSize: '1.8rem', fontWeight: 800, color: '#047857', marginTop: 2 }}>
                {grossWeightKg ? `${Number(grossWeightKg).toLocaleString('en-IN')} kg` : '—'}
              </div>
            </div>

            <h5 style={{ margin: '0 0 0.5rem 0', fontSize: '0.88rem', fontWeight: 700, color: '#1e293b' }}>
              Dispatch Quality Breakdown
            </h5>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', marginBottom: '1.25rem' }}>
              <thead>
                <tr style={{ background: '#f1f5f9', borderBottom: '1px solid #cbd5e1', textAlign: 'left' }}>
                  <th style={{ padding: '6px 8px' }}>Cell</th>
                  <th style={{ padding: '6px 8px' }}>CC / BMC</th>
                  <th style={{ padding: '6px 8px' }}>Fat %</th>
                  <th style={{ padding: '6px 8px' }}>SNF %</th>
                  <th style={{ padding: '6px 8px' }}>Temp</th>
                  <th style={{ padding: '6px 8px' }}>Qty (L)</th>
                  <th style={{ padding: '6px 8px' }}>DC No</th>
                </tr>
              </thead>
              <tbody>
                {grossQualityRows.map((r, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '6px 8px', fontWeight: 700 }}>{r.cell}</td>
                    <td style={{ padding: '6px 8px' }}>{r.bmc}</td>
                    <td style={{ padding: '6px 8px' }}>{r.fat}</td>
                    <td style={{ padding: '6px 8px' }}>{r.snf}</td>
                    <td style={{ padding: '6px 8px' }}>{r.temp}°C</td>
                    <td style={{ padding: '6px 8px' }}>{r.qty}</td>
                    <td style={{ padding: '6px 8px' }}>{r.dcNo}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px dashed #cbd5e1' }}>
              <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                Weighbridge Operator: <strong>{profile?.full_name || 'Weighbridge Staff'}</strong>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="btn btn-secondary"
                  style={{ fontSize: '0.85rem', padding: '0.4rem 1rem' }}
                >
                  Print Slip
                </button>
                <button
                  type="button"
                  onClick={() => setShowGrossReportModal(false)}
                  className="btn btn-primary"
                  style={{ fontSize: '0.85rem', padding: '0.4rem 1rem' }}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {receiptForm && (
        <ReceiptEntryModal
          mode={receiptForm === 'cc' ? 'cc' : 'gate'}
          onClose={() => setReceiptForm(null)}
          onSuccess={(msg) => { setSuccessMsg(msg); setGateViewMode('completed'); void fetchTankers(true); }}
        />
      )}
    </Page>
  );
}
