import { useEffect, useState, useMemo, useRef } from 'react';
import { useEditDeepLink, useEmbeddedDone } from '../../../lib/useEditDeepLink';
import { stageMoment } from '../../../lib/stageMoment';
import type { EmbeddedEdit } from '../../../lib/useEditDeepLink';
import api from '../../../lib/api';
import { getLocalTodayIso } from '../../../lib/format';
import { useTranslation } from '../../../context/LanguageContext';
import { useAuth } from '../../../context/AuthContext';

export interface GrossQualityRow {
  id: string;
  /** cell|bmc|dc of the BMC loading this row stands for (used when correcting the dispatch figures) */
  key?: string;
  /** ids of the loading rows this row stands for: the correction addresses them by id */
  loading_ids?: string[];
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

export interface GateOperationsProps {
  activeView?: 'receipt' | 'gross' | 'tare' | 'exit';
}

export function useGateOperations({ activeView = 'receipt', embedded }: GateOperationsProps & { embedded?: EmbeddedEdit }) {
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

  /** The Dispatch Quality rows of the gross-weight form, built from this tanker's own loading rows. */
  const applyGrossRows = (t: any) => {
    const resolvedDc = t.dc_number || t.stage_data?.dc_number || t.stage_data?.dc_no || t.stage_data?.vehicle_entered?.dc_number || '';
    const dispQty = t.quantity_dispatched ?? t.stage_data?.dispatch_qty ?? 0;
    const initialRows: GrossQualityRow[] = [];
    const comps = t.compartments || t.stage_data?.compartments;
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
          loading_ids: Array.isArray(c.loading_ids) ? c.loading_ids.map(String) : undefined,
          cell: cellLabel,
          bmc: (c.bmc_name || t.bmcs?.name || t.unit_name || '').toUpperCase(),
          fat: String(c.fat_pct ?? c.fat ?? t.dispatch_fat_pct ?? ''),
          snf: String(c.snf_pct ?? c.snf ?? t.dispatch_snf_pct ?? ''),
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
      const defaultBmc = (t.bmcs?.name || t.unit_name || '').toUpperCase();
      const defaultFat = t.dispatch_fat_pct != null ? String(t.dispatch_fat_pct) : '';
      const defaultSnf = t.dispatch_snf_pct != null ? String(t.dispatch_snf_pct) : '';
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
  };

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
    applyGrossRows(activeTanker);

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
    // Rows come from this tanker, never from the one the page last pre-filled
    applyGrossRows(t);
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
        // The destination is a trip value, not a stage field: it goes beside the changes
        const { destination_id: destinationId, ...changes } = payload;
        await api.post(`/tanker/${activeTanker.id}/correct`, {
          stage_name: stageKey,
          changes,
          ...(destinationId ? { destination_id: destinationId } : {}),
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
  return { lang, profile, isAdmin, tankers, setTankers, setLoading, error, setError, successMsg, setSuccessMsg, selectedTankerId, setSelectedTankerId, lastLoadedTankerIdRef, gateSubTab, setGateSubTab, searchQuery, setSearchQuery, gateViewMode, setGateViewMode, isEditingStage, setIsEditingStage, editReason, setEditReason, bmcOptions, setBmcOptions, showAddBmcs, setShowAddBmcs, addingBmcs, setAddingBmcs, addBmcError, setAddBmcError, addBmcLines, setAddBmcLines, showEntryModal, setShowEntryModal, receiptForm, setReceiptForm, showGrossModal, setShowGrossModal, showTareModal, setShowTareModal, showExitModal, setShowExitModal, showGrossReportModal, setShowGrossReportModal, submitting, setSubmitting, vehicleNo, setVehicleNo, driverName, setDriverName, entryDate, setEntryDate, entryTime, setEntryTime, entryAmPm, setEntryAmPm, dispatchDate, setDispatchDate, dispatchTime, setDispatchTime, dispatchAmPm, setDispatchAmPm, dcNumber, setDcNumber, vehicleStatus, setVehicleStatus, delayReason, setDelayReason, outletSealNo, setOutletSealNo, grossVehicleNo, setGrossVehicleNo, grossReceivedFromList, setGrossReceivedFromList, grossDcNo, setGrossDcNo, numberOfCells, setNumberOfCells, grossDate, setGrossDate, grossEntryTime, setGrossEntryTime, grossEntryAmPm, setGrossEntryAmPm, grossDispatchQty, setGrossDispatchQty, grossWeightKg, setGrossWeightKg, weighbridgeSlip, setWeighbridgeSlip, grossQualityRows, setGrossQualityRows, tareVehicleNo, setTareVehicleNo, tareDcNo, setTareDcNo, tareDispatchWeightKg, setTareDispatchWeightKg, tareDate, setTareDate, tareTime, setTareTime, tareAmPm, setTareAmPm, tareWeightKg, setTareWeightKg, tareSlip, setTareSlip, tareRemarks, showTareReportModal, setShowTareReportModal, exitVehicleNo, setExitVehicleNo, exitDcNo, setExitDcNo, exitDate, setExitDate, exitTime, setExitTime, exitAmPm, setExitAmPm, gatePassNo, setGatePassNo, securityGuardName, setSecurityGuardName, exitRemarks, fetchTankers, receiptWaiters, grossWaiters, tareWaiters, exitWaiters, receiptCompleted, grossCompleted, tareCompleted, exitCompleted, activeTanker, openEntryModal, openGrossModal, openTareModal, openExitModal, calculatedTimeDiff, handleRecordStage, updateQualityRow, matchesSearch, filteredReceiptWaiters, filteredGrossWaiters, filteredTareWaiters, filteredExitWaiters, filteredReceiptCompleted, filteredGrossCompleted, filteredTareCompleted, filteredExitCompleted, currentWaitersCount, currentCompletedCount, activeView, embedded };
}

export type GateOperationsState = ReturnType<typeof useGateOperations>;
