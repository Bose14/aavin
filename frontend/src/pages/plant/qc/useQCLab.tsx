import { useEffect, useState, useMemo, useRef } from 'react';
import { useEditDeepLink, useEmbeddedDone } from '../../../lib/useEditDeepLink';
import { stageMoment } from '../../../lib/stageMoment';
import type { EmbeddedEdit } from '../../../lib/useEditDeepLink';
import api from '../../../lib/api';
import { escapeHtml, getLocalTodayIso } from '../../../lib/format';
import { useTranslation } from '../../../context/LanguageContext';
import { useAuth } from '../../../context/AuthContext';
import { parseDispatchTime } from '../GateOperations';
import aavinLogo from '../../../assets/aavin-logo.png';
import gatePassWatermark from '../../../assets/gatepass-watermark.jpg';

export const GATE_PASS_DEPTS = ['Stores', 'CC', 'TPT', 'ADM', 'Lab', 'P&I', 'DG', 'QC', 'Engg'] as const;

export interface QcDispatchQuality {
  cell: string; // 'FC' | 'BC' | 'MC'
  fat: string;
  snf: string;
  clr: string;
  acidity: string;
  temp: string;
  milkType: string;
  qty: string;
}

/** Negative / Positive / Not Tested, or the number the analyzer measured (shown as it is in the file) */
export type AdulterationTestResult = 'Positive' | 'Negative' | 'Not Tested' | (string & {});

export interface QcCellTests {
  // A. Freshness Test
  freshnessTemp: string;
  freshnessOrganoleptic: 'Satisfied' | 'Unsatisfied';
  freshnessChemist: string;

  // B. SNF Adulteration Test
  sugarTest: AdulterationTestResult;
  starchTest: AdulterationTestResult;
  maltoseTest: AdulterationTestResult;
  saltTest: AdulterationTestResult;
  ureaTest: AdulterationTestResult;
  neutralizersTest: AdulterationTestResult;
  waterTest: AdulterationTestResult;
  ammoniumSulphateTest: AdulterationTestResult;
  abnormalTest: AdulterationTestResult;
  snfChemist: string;

  // C. Special Test
  antibioticTest: AdulterationTestResult;
  aflatoxinTest: AdulterationTestResult;
  specialChemist: string;

  // D. FAT Adulteration Test
  freeFattyAcid: string;
  brReading: string;
  motTest: AdulterationTestResult;
  rmValue: string;
  fatChemist: string;
}

/** A new cell's test fields start empty (the lab picks or types what it tested); only the chemist is filled in. */
export function getDefaultCellTests(chemist = ''): QcCellTests {
  return {
    freshnessTemp: '',
    freshnessOrganoleptic: '' as QcCellTests['freshnessOrganoleptic'],
    freshnessChemist: chemist,

    sugarTest: '',
    starchTest: '',
    maltoseTest: '',
    saltTest: '',
    ureaTest: '',
    neutralizersTest: '',
    waterTest: '',
    ammoniumSulphateTest: '',
    abnormalTest: '',
    snfChemist: chemist,

    antibioticTest: '',
    aflatoxinTest: '',
    specialChemist: chemist,

    freeFattyAcid: '',
    brReading: '',
    motTest: '',
    rmValue: '',
    fatChemist: chemist,
  };
}

export interface QcReceivedQuality {
  cell: string; // 'FC' | 'BC' | 'MC'
  purpose: string;
  cps: string;
  fat: string;
  snf: string;
  clr: string;
  acidity: string;
  temp: string;
  seal: string;
  mbrt: string;
  sampleDate: string;
  sampleTime: string;
  spGr: string;
  cob: 'Negative' | 'Positive';
  milkType: string;
  cellRejected: boolean;
  qty?: string;
  /** the analyzer sample the fat/SNF/acidity were read from (e.g. "13251-FC") */
  analyzerSample?: string;
}

export interface AnalyzerCellQuality { cell: string; dc_number: string; sample_number: string; fat_pct: number | null; snf_pct: number | null; acidity_pct: number | null; flagged: string[]; rejected: boolean; tests: Record<string, string> }
const show2 = (n: number | null) => (n === null || n === undefined ? '' : String(Math.round(n * 100) / 100));

export interface QCLabProps {
  activeView?: 'qc' | 'cip' | 'gate-pass';
}

export function useQCLab({ activeView = 'qc', embedded }: QCLabProps & { embedded?: EmbeddedEdit }) {
  const { lang } = useTranslation();
  const [tankers, setTankers] = useState<any[]>([]);
  const [, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [selectedTankerId, setSelectedTankerId] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Sub-navigation tab: Quality Control Details vs CIP Sanitization vs Gate Pass
  const [qcSubTab, setQcSubTab] = useState<'qc' | 'cip' | 'gate-pass'>(activeView);
  const [qcViewMode, setQcViewMode] = useState<'waiting' | 'completed'>('waiting');
  const [isEditingStage, setIsEditingStage] = useState(false);
  const [editReason, setEditReason] = useState('Data modification / correction');

  // Sync prop changes
  useEffect(() => {
    if (activeView) setQcSubTab(activeView);
  }, [activeView]);

  // Dialog Modals
  const [showQcModal, setShowQcModal] = useState(false);
  const [showCipModal, setShowCipModal] = useState(false);
  const [showGatePassModal, setShowGatePassModal] = useState(false);
  const [gatePassTanker, setGatePassTanker] = useState<any>(null);

  // Gate Pass Form States (Matching authentic Aavin yellow voucher slip)
  const [gatePassNo, setGatePassNo] = useState('000001');
  const [gatePassDate, setGatePassDate] = useState(() => {
    const d = new Date();
    const day = String(d.getDate()).padStart(2, '0');
    const mon = String(d.getMonth() + 1).padStart(2, '0');
    return `${day}.${mon}.${String(d.getFullYear()).slice(-2)}`;
  });
  const [gatePassTime, setGatePassTime] = useState(() => {
    const d = new Date();
    let hours = d.getHours();
    const mins = String(d.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    return `${hours}.${mins} ${ampm}`;
  });
  const [gatePassSlNo, setGatePassSlNo] = useState('1)');
  const [gatePassItem, setGatePassItem] = useState('EMPTY TANKER');
  const [gatePassQty, setGatePassQty] = useState('');
  const [gatePassPurpose, setGatePassPurpose] = useState('BMC ROUTE');
  const [gatePassReturnable, setGatePassReturnable] = useState('Returnable');
  const [gatePassToWhom, setGatePassToWhom] = useState('');
  const [gatePassIssuedBy, setGatePassIssuedBy] = useState('Lab');
  const [gatePassVehicleNo, setGatePassVehicleNo] = useState('');
  const [gatePassIssuingOfficer, setGatePassIssuingOfficer] = useState('');
  const [gatePassReceivedBy, setGatePassReceivedBy] = useState('');
  const [gatePassSecurity, setGatePassSecurity] = useState('Security Incharge');
  const [printingPass, setPrintingPass] = useState(false);

  // Quality Control Form States (Matching authentic Aavin IDMS QC photo)
  const [qcVehicleNo, setQcVehicleNo] = useState('');
  const [qcReceivedFromList, setQcReceivedFromList] = useState<string[]>([]);
  const [qcDcNo, setQcDcNo] = useState('');
  const [qcDispatchDate, setQcDispatchDate] = useState('');
  const [qcDispatchTime, setQcDispatchTime] = useState('01:00');
  const [qcDispatchAmPm, setQcDispatchAmPm] = useState<'AM' | 'PM'>('PM');
  const [qcDate, setQcDate] = useState(() => {
    const d = new Date();
    const day = String(d.getDate()).padStart(2, '0');
    const mon = String(d.getMonth() + 1).padStart(2, '0');
    return `${day}/${mon}/${d.getFullYear()}`;
  });
  const [qcTime, setQcTime] = useState('02:33');
  const [qcTimeAmPm, setQcTimeAmPm] = useState<'AM' | 'PM'>('PM');

  // Dispatch Quality per cell
  const [dispatchQualityList, setDispatchQualityList] = useState<QcDispatchQuality[]>([]);

  // Received Quality per cell
  const [receivedQualityList, setReceivedQualityList] = useState<QcReceivedQuality[]>([]);
  const [analyzerNote, setAnalyzerNote] = useState('');

  const { profile } = useAuth();
  const isAdmin = (profile?.role || '').toLowerCase() === 'admin';
  const userChemist = profile?.full_name || '';
  const lastLoadedTankerIdRef = useRef<string | null>(null);

  // Meta & Tests
  const [manualEntryReason, setManualEntryReason] = useState('');
  const [testTypes, setTestTypes] = useState<Record<string, string>>({});
  const [qcRemarks, setQcRemarks] = useState('');
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');

  // 3.5 Select Test: 4 test categories separately for FC and BC
  const [cellTests, setCellTests] = useState<Record<string, QcCellTests>>(() => ({
    FC: getDefaultCellTests(profile?.full_name || ''),
    BC: getDefaultCellTests(profile?.full_name || ''),
  }));
  const [selectedTestCellTab, setSelectedTestCellTab] = useState<string>('FC');
  const [savedCellTests, setSavedCellTests] = useState<Record<string, boolean>>({});
  const [testSavedToast, setTestSavedToast] = useState<{ cell: string; test: string } | null>(null);

  const handleSaveTest = (cell: string, testCategory: string) => {
    const key = `${cell}_${testCategory}`;
    setSavedCellTests((prev) => ({
      ...prev,
      [key]: true,
      [cell]: true,
    }));

    try {
      const draftKey = `aavin_qc_draft_${activeTanker?.id || 'active'}`;
      const draft = {
        cellTests,
        testTypes,
        savedCellTests: { ...savedCellTests, [key]: true, [cell]: true },
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(draftKey, JSON.stringify(draft));
    } catch {}

    setTestSavedToast({ cell, test: testCategory });
    setTimeout(() => {
      setTestSavedToast(null);
    }, 3500);
  };

  const handleSaveAllTestsForCell = (cell: string) => {
    const currentType = testTypes[cell] || 'ALL';
    const newSaved = { ...savedCellTests, [cell]: true };
    if (currentType === 'ALL') {
      newSaved[`${cell}_Freshness`] = true;
      newSaved[`${cell}_SNF Adulteration`] = true;
      newSaved[`${cell}_Special`] = true;
      newSaved[`${cell}_FAT Adulteration`] = true;
    } else {
      newSaved[`${cell}_${currentType}`] = true;
    }
    setSavedCellTests(newSaved);

    try {
      const draftKey = `aavin_qc_draft_${activeTanker?.id || 'active'}`;
      const draft = {
        cellTests,
        testTypes,
        savedCellTests: newSaved,
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(draftKey, JSON.stringify(draft));
    } catch {}

    setTestSavedToast({ cell, test: currentType === 'ALL' ? 'All Tests' : currentType });
    setTimeout(() => {
      setTestSavedToast(null);
    }, 3500);
  };

  const updateCellTest = <K extends keyof QcCellTests>(cell: string, field: K, val: QcCellTests[K]) => {
    setCellTests((prev) => ({
      ...prev,
      [cell]: {
        ...(prev[cell] || getDefaultCellTests(userChemist)),
        [field]: val,
      },
    }));
  };

  // CIP Details Form States
  const [cipVehicleNo, setCipVehicleNo] = useState('');
  const [cipReceivedFromList, setCipReceivedFromList] = useState<string[]>([]);
  const [cipDcNo, setCipDcNo] = useState('');
  const [cipDispatchDate, setCipDispatchDate] = useState('');
  const [cipDispatchTime, setCipDispatchTime] = useState('12:05');
  const [cipDispatchAmPm, setCipDispatchAmPm] = useState<'AM' | 'PM'>('AM');
  const [cipDate, setCipDate] = useState(() => {
    const d = new Date();
    const day = String(d.getDate()).padStart(2, '0');
    const mon = String(d.getMonth() + 1).padStart(2, '0');
    return `${day}/${mon}/${d.getFullYear()}`;
  });
  const [cipTime, setCipTime] = useState('02:35');
  const [cipTimeAmPm, setCipTimeAmPm] = useState<'AM' | 'PM'>('PM');
  const [cipOperator, setCipOperator] = useState('');
  const [qcInspection, setQcInspection] = useState<'SATISFIED' | 'UNSATISFIED'>('SATISFIED');
  const [cipAutomaticTest, setCipAutomaticTest] = useState(true);
  const [cipManualTest, setCipManualTest] = useState(false);
  const [isCipChecked, setIsCipChecked] = useState(true);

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

  // Condition 3: QC queue displays only vehicles for which Gross Weight has been completed
  const qcEligibleTankers = useMemo(() => {
    return tankers.filter(
      (t) =>
        (t.stage_data?.gross_weight != null || t.journey?.completedStageKeys?.includes('gross_weight')) &&
        !t.stage_data?.qc_completed &&
        !t.journey?.completedStageKeys?.includes('qc_completed') &&
        t.journey?.tripStatus !== 'qc_rejected' &&
        t.journey?.tripStatus !== 'exited',
    );
  }, [tankers]);

  // Condition 5: CIP queue: unloaded tankers (a QC-rejected one after Tare Weight), keeping unsatisfied ones for re-cleaning
  const cipEligibleTankers = useMemo(() => {
    return tankers.filter(
      (t) =>
        (t.journey?.isQcRejected
          ? t.stage_data?.tare_weight != null || t.journey?.completedStageKeys?.includes('tare_weight')
          : t.stage_data?.unloaded != null || t.journey?.completedStageKeys?.includes('unloaded')) &&
        (!t.stage_data?.cip_completed || t.stage_data?.cip_completed?.cip_status === 'unsatisfied' || t.stage_data?.cip_completed?.status === 'rejected' || t.cip_status === 'unsatisfied') &&
        t.journey?.tripStatus !== 'exited',
    );
  }, [tankers]);

  // Condition 6: Gate Pass queue displays vehicles that completed CIP sanitization with pass/satisfied and need Gate Pass before exit
  const gatePassWaiters = useMemo(() => {
    return tankers.filter((t) => {
      const cipPassed = Boolean(
        t.stage_data?.cip_completed?.cip_status === 'pass' ||
        t.stage_data?.cip_completed?.qc_inspection === 'SATISFIED' ||
        (t.journey?.completedStageKeys?.includes('cip_completed') && t.cip_status !== 'unsatisfied' && t.stage_data?.cip_completed?.cip_status !== 'unsatisfied')
      );
      const hasGatePass = Boolean(
        t.gate_pass != null ||
        t.stage_data?.gate_pass != null ||
        (t.journey as any)?.hasGatePass ||
        t.journey?.completedStageKeys?.includes('gate_pass')
      );
      const exited = t.journey?.tripStatus === 'exited' || t.stage_data?.vehicle_exit != null;
      const tareDone = t.stage_data?.tare_weight != null || t.journey?.completedStageKeys?.includes('tare_weight');
      return cipPassed && tareDone && !hasGatePass && !exited;
    });
  }, [tankers]);

  // Issued Gate Passes: All tankers that have gate pass data recorded
  const issuedGatePasses = useMemo(() => {
    return tankers.filter((t) => {
      return Boolean(
        t.gate_pass != null ||
        t.stage_data?.gate_pass != null ||
        (t.journey as any)?.hasGatePass ||
        t.journey?.completedStageKeys?.includes('gate_pass')
      );
    });
  }, [tankers]);

  // Completed groups for review and Admin edit/modify
  const qcCompleted = useMemo(() => {
    return tankers.filter(
      (t) => t.stage_data?.qc_completed != null || t.journey?.completedStageKeys?.includes('qc_completed')
    );
  }, [tankers]);

  const cipCompleted = useMemo(() => {
    return tankers.filter(
      (t) => (t.stage_data?.cip_completed != null || t.journey?.completedStageKeys?.includes('cip_completed')) &&
             t.stage_data?.cip_completed?.cip_status !== 'unsatisfied' && t.stage_data?.cip_completed?.status !== 'rejected'
    );
  }, [tankers]);

  // Active tanker for modal form editing
  const activeTanker = useMemo(() => {
    if (selectedTankerId) {
      const found = tankers.find((t) => t.id === selectedTankerId);
      if (found) return found;
    }
    if (qcSubTab === 'gate-pass' && gatePassWaiters.length > 0) return gatePassWaiters[0];
    if (qcSubTab === 'cip' && cipEligibleTankers.length > 0) return cipEligibleTankers[0];
    if (qcSubTab === 'qc' && qcEligibleTankers.length > 0) return qcEligibleTankers[0];
    return tankers[0] || null;
  }, [selectedTankerId, tankers, qcSubTab, qcEligibleTankers, cipEligibleTankers, gatePassWaiters]);



  // Changes when the tanker's compartments or weighbridge figures change, so an open never shows old ones
  const formKey = (t: any) => `${t.id}|${JSON.stringify([t.compartments ?? t.stage_data?.compartments, t.stage_data?.gross_weight?.quality_breakdown])}`;

  // Fills the forms from one tanker
  const prefillForm = (activeTanker: any) => {
    lastLoadedTankerIdRef.current = formKey(activeTanker);

    const vNo = activeTanker.tanker_number || '';
    setQcVehicleNo(vNo);
    setCipVehicleNo(vNo);

    const resolvedDc =
      activeTanker.dc_number ||
      activeTanker.stage_data?.dc_number ||
      activeTanker.stage_data?.dc_no ||
      activeTanker.stage_data?.gross_weight?.dc_number ||
      activeTanker.stage_data?.vehicle_entered?.dc_number ||
      '';
    setQcDcNo(resolvedDc);
    setCipDcNo(resolvedDc);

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
    setQcReceivedFromList(bmcSources);
    setCipReceivedFromList(bmcSources);

    const dispDate = activeTanker.date || getLocalTodayIso();
    const [y, m, d] = dispDate.split('-');
    if (y && m && d) {
      setQcDispatchDate(`${d}/${m}/${y}`);
      setCipDispatchDate(`${d}/${m}/${y}`);
    } else {
      setQcDispatchDate(dispDate);
      setCipDispatchDate(dispDate);
    }

    const parsedDisp = parseDispatchTime(
      activeTanker.dispatch_time || activeTanker.stage_data?.dispatch_time,
      activeTanker.dispatch_ampm || activeTanker.stage_data?.dispatch_ampm,
      activeTanker.created_at
    );
    setQcDispatchTime(parsedDisp.time);
    setQcDispatchAmPm(parsedDisp.ampm);
    setCipDispatchTime(parsedDisp.time);
    setCipDispatchAmPm(parsedDisp.ampm);

    // Initialize Dispatch Quality List
    const dispQ: QcDispatchQuality[] = [];
    const grossRows = activeTanker.stage_data?.gross_weight?.quality_breakdown;
    if (grossRows && Array.isArray(grossRows) && grossRows.length > 0) {
      grossRows.forEach((r: any) => {
        dispQ.push({
          cell: r.cell || 'FC',
          fat: String(r.fat ?? activeTanker.dispatch_fat_pct ?? ''),
          snf: String(r.snf ?? activeTanker.dispatch_snf_pct ?? ''),
          clr: '',
          acidity: '',
          temp: String(r.temp ?? '4.0'),
          milkType: 'MIXED MILK',
          qty: String(r.qty ?? ''),
        });
      });
    } else {
      const comps = activeTanker.compartments || activeTanker.stage_data?.compartments;
      if (comps && Array.isArray(comps) && comps.length > 0) {
        comps.forEach((c: any, idx: number) => {
          let cellLabel = 'FC';
          if (c.cell && ['FC', 'MC', 'BC'].includes(String(c.cell).toUpperCase())) {
            cellLabel = String(c.cell).toUpperCase();
          } else if (comps.length === 3) {
            cellLabel = idx === 0 ? 'FC' : idx === 1 ? 'MC' : 'BC';
          } else if (comps.length === 2) {
            cellLabel = idx === 0 ? 'FC' : 'BC';
          }
          dispQ.push({
            cell: cellLabel,
            fat: String(c.fat_pct ?? c.fat ?? activeTanker.dispatch_fat_pct ?? ''),
            snf: String(c.snf_pct ?? c.snf ?? activeTanker.dispatch_snf_pct ?? ''),
            clr: '',
            acidity: '',
            temp: String(c.temperature ?? c.temp ?? '4.0'),
            milkType: c.milk_type || 'MIXED MILK',
            qty: String(c.quantity_litres ?? c.qty ?? ''),
          });
        });
      } else {
        const defaultFat = activeTanker.dispatch_fat_pct != null ? String(activeTanker.dispatch_fat_pct) : '';
        const defaultSnf = activeTanker.dispatch_snf_pct != null ? String(activeTanker.dispatch_snf_pct) : '';
        const halfQty = activeTanker.quantity_dispatched > 0 ? String(Math.round(activeTanker.quantity_dispatched / 2)) : '';
        dispQ.push({
          cell: 'FC',
          fat: defaultFat,
          snf: defaultSnf,
          clr: '',
          acidity: '',
          temp: '4.0',
          milkType: 'MIXED MILK',
          qty: halfQty,
        });
        dispQ.push({
          cell: 'BC',
          fat: defaultFat,
          snf: defaultSnf,
          clr: '',
          acidity: '',
          temp: '4.0',
          milkType: 'MIXED MILK',
          qty: halfQty,
        });
      }
    }
    setDispatchQualityList(dispQ);

    // Initialize Received Quality List
    const recQ: QcReceivedQuality[] = [];
    const cellNames = dispQ.map((d) => d.cell);
    const uniqueCells = Array.from(new Set(cellNames.length > 0 ? cellNames : ['FC', 'BC']));

    uniqueCells.forEach((cLabel) => {
      recQ.push({
        cell: cLabel,
        purpose: 'Purchase',
        cps: 'Chilled',
        // the lab types what it measures: never pre-filled from the dispatch values
        fat: '',
        snf: '',
        clr: '',
        acidity: '',
        temp: '4.0',
        seal: activeTanker.seal_number || activeTanker.stage_data?.seal_number || activeTanker.stage_data?.outlet_seal_no || '',
        mbrt: '',
        sampleDate: qcDate,
        sampleTime: '',
        spGr: '',
        cob: 'Negative',
        milkType: 'MIXED MILK',
        cellRejected: false,
        // a cell can hold the milk of several BMCs: its litres are all of them
        qty: String(dispQ.filter((d) => d.cell === cLabel).reduce((sum, d) => sum + (Number(d.qty) || 0), 0) || ''),
      });
    });
    setReceivedQualityList(recQ);

    // Initialize cellTests for all unique compartments
    setCellTests((prev) => {
      const next = { ...prev };
      uniqueCells.forEach((c) => {
        if (!next[c]) {
          next[c] = getDefaultCellTests(userChemist);
        }
      });
      return next;
    });
    if (uniqueCells.length > 0 && !uniqueCells.includes(selectedTestCellTab)) {
      setSelectedTestCellTab(uniqueCells[0]);
    }
  };

  // Pre-fill form when active tanker changes (guarded to avoid wiping active edits or polling reset)
  useEffect(() => {
    if (!activeTanker) return;
    const isAnyModalOpen = showQcModal || showCipModal || showRejectModal || showGatePassModal;
    if (isAnyModalOpen) return;
    if (formKey(activeTanker) === lastLoadedTankerIdRef.current) return;
    prefillForm(activeTanker);
  }, [
    activeTanker?.id,
    showQcModal,
    showCipModal,
    showRejectModal,
    showGatePassModal,
    userChemist,
  ]);

  /**
   * What the QC analyzer measured for this trip's cells (samples named "<DC>-FC", "<DC>-RC"...): fills the Received Quality rows.
   * On opening it only fills what is still empty; the button asks for the readings again and replaces the three values.
   */
  const fillFromAnalyzer = async (tripId: string | number, replace: boolean) => {
    try {
      const res = await api.get<{ dcs: string[]; cells: AnalyzerCellQuality[] }>(`/analyzer-quality/trip/${tripId}`);
      const cells = (res.data?.cells ?? []).filter((c) => !c.rejected); // a sample marked rejected in ResultsPlus is not a reading to fill in
      if (cells.length === 0) { setAnalyzerNote(replace ? `No analyzer sample found yet${res.data?.dcs?.length ? ` for DC ${res.data.dcs.join(', ')}` : ''}. Name the sample like "${res.data?.dcs?.[0] ?? '13251'}-FC" in ResultsPlus.` : ''); return; }
      const used: string[] = [];
      // the test fields (sugar, starch, salt ... FFA) of each cell: the numbers as the file shows them
      setCellTests((prev) => { const next = { ...prev }; for (const c of cells) if (prev[c.cell]) next[c.cell] = { ...prev[c.cell], ...c.tests } as QcCellTests; return next; });
      setReceivedQualityList((rows) => rows.map((row) => {
        const m = cells.find((c) => c.cell === row.cell);
        if (!m) return row;
        const next = { ...row };
        let changed = false;
        if ((replace || row.fat === '') && m.fat_pct !== null) { next.fat = show2(m.fat_pct); changed = true; }
        if ((replace || row.snf === '') && m.snf_pct !== null) { next.snf = show2(m.snf_pct); changed = true; }
        if ((replace || row.acidity === '') && m.acidity_pct !== null) { next.acidity = show2(m.acidity_pct); changed = true; }
        if (changed) { next.analyzerSample = m.sample_number; used.push(`${m.sample_number}${m.flagged.length ? ` (${m.flagged.join(', ')})` : ''}`); }
        return next;
      }));
      setAnalyzerNote(used.length ? `Fat / SNF / Acidity and the test values filled from the analyzer: ${used.join('; ')}. Check them before saving.` : (replace ? 'The analyzer values are already filled in.' : ''));
    } catch { setAnalyzerNote(replace ? 'Could not read the analyzer samples. Try again.' : ''); }
  };

  const openQcModal = (t: any, isEdit = false) => {
    setSelectedTankerId(t.id);
    if (isEdit || lastLoadedTankerIdRef.current !== formKey(t)) prefillForm(t);
    setIsEditingStage(isEdit);
    if (isEdit) {
      setEditReason('Correction of QC inspection parameters');
    }
    const vNo = t.tanker_number || '';
    setQcVehicleNo(vNo);
    const resolvedDc = t.dc_number || t.stage_data?.dc_number || t.stage_data?.dc_no || t.stage_data?.gross_weight?.dc_number || t.stage_data?.vehicle_entered?.dc_number || '';
    setQcDcNo(resolvedDc);
    try {
      const draftKey = `aavin_qc_draft_${t.id}`;
      const rawDraft = localStorage.getItem(draftKey);
      if (rawDraft) {
        const parsed = JSON.parse(rawDraft);
        if (parsed.savedCellTests) setSavedCellTests(parsed.savedCellTests);
        if (parsed.testTypes) setTestTypes(parsed.testTypes);
        if (parsed.cellTests) setCellTests(parsed.cellTests);
      }
    } catch {}
    if (isEdit) {
      const m = stageMoment(t, 'qc_completed', 'qc_date', 'qc_time');
      if (m) { setQcDate(m.date); setQcTime(m.time); setQcTimeAmPm(m.ampm); }
    }
    if (isEdit && t.stage_data?.qc_completed) {
      const qc = t.stage_data.qc_completed;
      if (qc.remarks) setQcRemarks(qc.remarks);
      if (qc.received_quality && Array.isArray(qc.received_quality)) {
        // one row per cell the tanker carries: saved values where recorded, an empty row where a cell was missed
        const saved: QcReceivedQuality[] = qc.received_quality;
        setReceivedQualityList((cells) => cells.map((row) => {
          const old = saved.find((r) => r.cell === row.cell);
          return old ? { ...old, qty: row.qty } : row;
        }));
      }
    }
    setShowQcModal(true);
    setAnalyzerNote('');
    if (!isEdit) void fillFromAnalyzer(t.id, false);
  };

  const openCipModal = (t: any, isEdit = false) => {
    setSelectedTankerId(t.id);
    if (lastLoadedTankerIdRef.current !== formKey(t)) prefillForm(t);
    setIsEditingStage(isEdit);
    if (isEdit) {
      setEditReason('Correction of CIP sanitization parameters');
    }
    const vNo = t.tanker_number || '';
    setCipVehicleNo(vNo);
    const resolvedDc = t.dc_number || t.stage_data?.dc_number || t.stage_data?.dc_no || t.stage_data?.gross_weight?.dc_number || t.stage_data?.vehicle_entered?.dc_number || '';
    setCipDcNo(resolvedDc);
    if (isEdit && t.stage_data?.cip_completed) {
      const cip = t.stage_data.cip_completed;
      if (cip.cip_operator || cip.operator_name) setCipOperator(cip.cip_operator || cip.operator_name);
      const cm = stageMoment(t, 'cip_completed', 'cip_date', 'cip_time');
      if (cm) { setCipDate(cm.date); setCipTime(cm.time); setCipTimeAmPm(cm.ampm); }
      if (cip.cip_clean_types) {
        if (cip.cip_clean_types.automatic_test !== undefined) setCipAutomaticTest(Boolean(cip.cip_clean_types.automatic_test));
        if (cip.cip_clean_types.manual_test !== undefined) setCipManualTest(Boolean(cip.cip_clean_types.manual_test));
      }
    }
    setShowCipModal(true);
  };

  const openGatePassModal = (t: any) => {
    setGatePassTanker(t);
    setSelectedTankerId(t.id);
    if (lastLoadedTankerIdRef.current !== formKey(t)) prefillForm(t);
    const existing = t.gate_pass || t.stage_data?.gate_pass || {};
    const vNo = t.tanker_number || '';
    setGatePassVehicleNo(existing.vehicle_no || vNo);

    // Reuse the existing serial number; a new pass gets its number from the server when it is issued.
    // The preview below is only shown in the form (the server sequence is the authority).
    const existingNo = existing.gate_pass_no || t.gate_pass_no;
    if (existingNo) {
      setGatePassNo(existingNo);
    } else {
      setGatePassNo('');
      api.get<{ next_gate_pass_no: string }>('/tanker/next-gate-pass-no')
        .then((res) => {
          if (res.data?.next_gate_pass_no) {
            setGatePassNo(res.data.next_gate_pass_no);
          }
        })
        .catch(() => {});
    }

    const d = new Date();
    const defaultDate = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getFullYear()).slice(-2)}`;
    setGatePassDate(existing.date || defaultDate);

    let hours = d.getHours();
    const mins = String(d.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    const defaultTime = `${hours}.${mins} ${ampm}`;
    setGatePassTime(existing.time || defaultTime);

    setGatePassSlNo(existing.sl_no || '1)');
    setGatePassItem(existing.item || 'EMPTY TANKER');
    setGatePassQty(existing.quantity || '');
    // Never the village or route name: the purpose is the general term
    setGatePassPurpose(existing.purpose || 'BMC ROUTE');
    setGatePassReturnable(existing.whether_returnable || 'Returnable');

    const driver = t.driver_name || t.stage_data?.vehicle_entered?.driver_name || '';
    setGatePassToWhom(existing.to_whom_issued || driver);
    setGatePassReceivedBy(existing.received_by || driver);
    setGatePassIssuedBy(existing.issued_by || 'Lab');
    setGatePassIssuingOfficer(existing.issuing_officer || userChemist || '');
    setGatePassSecurity(existing.security_officer || 'Security Incharge');

    setShowGatePassModal(true);
  };

  const handleSaveGatePass = async () => {
    const targetTanker = gatePassTanker || activeTanker;
    if (!targetTanker) return;
    setSubmitting(true);
    setError('');
    setSuccessMsg('');
    try {
      // No gate_pass_no: the server keeps an existing number or takes the next one from its sequence
      const payload = {
        date: gatePassDate,
        time: gatePassTime,
        sl_no: gatePassSlNo,
        item: gatePassItem,
        quantity: gatePassQty,
        purpose: gatePassPurpose,
        whether_returnable: gatePassReturnable,
        to_whom_issued: gatePassToWhom,
        issued_by: gatePassIssuedBy,
        vehicle_no: gatePassVehicleNo,
        issuing_officer: gatePassIssuingOfficer,
        received_by: gatePassReceivedBy,
        security_officer: gatePassSecurity,
      };

      const res = await api.post(`/tanker/${targetTanker.id}/gate-pass`, payload);
      const issuedNo = String(res.data?.gate_pass?.gate_pass_no || gatePassNo);
      setGatePassNo(issuedNo);
      setSuccessMsg(
        lang === 'ta'
          ? `வாயில் அனுமதிச் சீட்டு (Gate Pass № ${issuedNo}) வெற்றிகரமாக வழங்கப்பட்டது!`
          : `Gate Pass № ${issuedNo} issued successfully for Tanker ${gatePassVehicleNo}!`
      );
      if (res.data?.gate_pass) {
        setGatePassTanker((prev: any) => ({ ...prev, gate_pass: res.data.gate_pass, gate_pass_no: issuedNo }));
      }
      setShowGatePassModal(false);
      await fetchTankers();
    } catch (err: any) {
      setError(err.response?.data?.error || err.message || 'Failed to issue Gate Pass');
    } finally {
      setSubmitting(false);
    }
  };

  const printGatePassVoucher = (passData: any) => {
    const existing = document.getElementById('gate-pass-print-frame');
    if (existing) existing.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'gate-pass-print-frame';
    iframe.setAttribute('style', 'position:fixed;visibility:hidden;height:0;width:0;left:-9999px;border:none;');
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) return;

    const serialDigits = (String(passData.gate_pass_no || '000001').replace(/\D/g, '') || '1')
      .padStart(6, '0')
      .slice(-6)
      .split('');

    const depts = GATE_PASS_DEPTS;
    const selectedDept = passData.issued_by || 'Lab';
    const deptsHtml = depts
      .map((d) => (d.toLowerCase() === selectedDept.toLowerCase() ? `<u style="font-weight:900;border-bottom:2px solid #000;padding-bottom:1px;">${escapeHtml(d)}</u>` : escapeHtml(d)))
      .join(' / ');

    doc.open();
    doc.write(`<!DOCTYPE html>
<html>
<head>
  <title>Gate Pass № ${escapeHtml(passData.gate_pass_no || '000001')}</title>
  <style>
    @page {
      size: A5 landscape;
      margin: 6mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: 6px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background: #ffffff;
      color: #0f172a;
    }
    .voucher {
      position: relative;
      overflow: hidden;
      max-width: 195mm;
      margin: 0 auto;
      background: #fef9c3 !important;
      border: 2px solid #ca8a04;
      border-radius: 6px;
      padding: 12px 18px 10px 18px;
    }
    .voucher-watermark {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
      z-index: 0;
    }
    .voucher-watermark img {
      width: 68%;
      max-width: 480px;
      height: auto;
      opacity: 0.14;
      mix-blend-mode: multiply;
      -webkit-mask-image: radial-gradient(ellipse at center, black 55%, transparent 92%);
      mask-image: radial-gradient(ellipse at center, black 55%, transparent 92%);
      object-fit: contain;
    }
    .voucher-body {
      position: relative;
      z-index: 1;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #ca8a04;
      padding-bottom: 8px;
      margin-bottom: 8px;
    }
    .logo {
      height: 48px;
      width: auto;
      object-fit: contain;
    }
    .title-block {
      text-align: center;
      flex: 1;
      padding: 0 10px;
    }
    .title-main {
      font-size: 13px;
      font-weight: 800;
      color: #0f172a;
      line-height: 1.2;
    }
    .title-sub {
      font-size: 12px;
      font-weight: 800;
      color: #1e293b;
      margin-top: 2px;
    }
    .title-gatepass {
      font-size: 16px;
      font-weight: 900;
      text-decoration: underline;
      letter-spacing: 1px;
      color: #0f172a;
      margin-top: 3px;
    }
    .serial-container {
      display: flex;
      align-items: center;
      gap: 2px;
    }
    .serial-no {
      font-size: 16px;
      font-weight: 900;
      color: #991b1b !important;
      margin-right: 2px;
    }
    .digit-box {
      display: inline-block;
      width: 18px;
      height: 24px;
      line-height: 22px;
      border: 1.5px solid #991b1b;
      background: #ffffff !important;
      color: #991b1b !important;
      font-family: monospace;
      font-size: 13px;
      font-weight: 900;
      text-align: center;
      border-radius: 2px;
    }
    .meta-row {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      font-weight: 700;
      margin-bottom: 8px;
      color: #0f172a;
    }
    .meta-val {
      border-bottom: 1.5px dashed #b45309;
      padding: 0 4px;
    }
    .voucher-table {
      width: 100%;
      border-collapse: collapse;
      border: 1.5px solid #0f172a;
      margin-bottom: 10px;
      font-size: 12px;
    }
    .voucher-table th {
      background: #fef08a !important;
      border: 1.5px solid #0f172a;
      padding: 5px 6px;
      font-weight: 800;
      text-align: center;
      color: #0f172a;
    }
    .voucher-table td {
      border: 1.5px solid #0f172a;
      background: #ffffff !important;
      padding: 6px 8px;
      font-weight: 700;
      color: #0f172a;
    }
    .fields-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12px;
      margin-bottom: 10px;
    }
    .fields-list > div {
      display: flex;
      align-items: center;
    }
    .label {
      width: 140px;
      font-weight: 800;
      color: #0f172a;
    }
    .val-blue {
      font-weight: 800;
      color: #1b74b5 !important;
    }
    .val-amber {
      font-weight: 800;
      color: #b45309 !important;
    }
    .signatures {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
      border-top: 1.5px dashed #b45309;
      padding-top: 8px;
      font-size: 11px;
    }
    .sig-title {
      font-weight: 800;
      color: #0f172a;
      margin-bottom: 18px;
    }
    .sig-name {
      color: #1b74b5;
      font-weight: 700;
      border-top: 1px dotted #94a3b8;
      padding-top: 3px;
    }
  </style>
</head>
<body>
  <div class="voucher">
    <div class="voucher-watermark">
      <img src="${escapeHtml(gatePassWatermark)}" alt="" />
    </div>
    <div class="voucher-body">
    <div class="header">
      <img src="${escapeHtml(aavinLogo)}" class="logo" alt="Aavin" />
      <div class="title-block">
        <div class="title-main">Namakkal District Co-operative Milk Producers' Union Limited,</div>
        <div class="title-sub">NAMAKKAL MILK UNION</div>
        <div class="title-gatepass">GATE PASS</div>
      </div>
      <div class="serial-container">
        <span class="serial-no">№</span>
        ${serialDigits.map((d) => `<span class="digit-box">${escapeHtml(d)}</span>`).join('')}
      </div>
    </div>

    <div class="meta-row">
      <div>Time: <span class="meta-val">${escapeHtml(passData.time || '—')}</span></div>
      <div>Date: <span class="meta-val">${escapeHtml(passData.date || '—')}</span></div>
    </div>

    <table class="voucher-table">
      <thead>
        <tr>
          <th style="width: 10%;">Sl. No.</th>
          <th style="width: 40%;">Item</th>
          <th style="width: 12%;">Qty.</th>
          <th style="width: 22%;">Purpose</th>
          <th style="width: 16%;">Whether returnable</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td style="text-align: center;">${escapeHtml(passData.sl_no || '1)')}</td>
          <td>${escapeHtml(passData.item || 'EMPTY TANKER')}</td>
          <td style="text-align: center;">${escapeHtml(passData.quantity || '1')}</td>
          <td>${escapeHtml(passData.purpose || 'BMC ROUTE')}</td>
          <td style="text-align: center;">${escapeHtml(passData.whether_returnable || 'Returnable')}</td>
        </tr>
      </tbody>
    </table>

    <div class="fields-list">
      <div>
        <span class="label">To whom issued :</span>
        <span class="val-blue">${escapeHtml(passData.to_whom_issued || '—')}</span>
      </div>
      <div>
        <span class="label">Issued by :</span>
        <span>(${deptsHtml})</span>
      </div>
      <div>
        <span class="label">Vehicle No. if any :</span>
        <span class="val-amber">${escapeHtml(passData.vehicle_no || '—')}</span>
      </div>
    </div>

    <div class="signatures">
      <div>
        <div class="sig-title">Issuing Officer.</div>
        <div class="sig-name">${escapeHtml(passData.issuing_officer || 'P. Nathiya (Lab Incharge)')}</div>
      </div>
      <div>
        <div class="sig-title">Received.</div>
        <div class="sig-name">${escapeHtml(passData.received_by || passData.to_whom_issued || 'Driver')}</div>
      </div>
      <div>
        <div class="sig-title">Security.</div>
        <div class="sig-name">${escapeHtml(passData.security_officer || 'Security Staff')}</div>
      </div>
    </div>
    </div>
  </div>
</body>
</html>`);
    doc.close();

    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (err) {
        console.warn('[GatePass] iframe print failed, falling back to window.print:', err);
        window.print();
      } finally {
        setTimeout(() => {
          iframe.remove();
        }, 2000);
      }
    }, 200);
  };

  const handlePrintGatePass = async (tankerId?: string, _vehicleNo?: string) => {
    setPrintingPass(true);
    setError('');
    try {
      let passData: any = null;

      // When called from the open modal, print current modal inputs
      if (showGatePassModal && (!tankerId || tankerId === gatePassTanker?.id || tankerId === activeTanker?.id)) {
        passData = {
          gate_pass_no: gatePassNo,
          date: gatePassDate,
          time: gatePassTime,
          sl_no: gatePassSlNo,
          item: gatePassItem,
          quantity: gatePassQty,
          purpose: gatePassPurpose,
          whether_returnable: gatePassReturnable,
          to_whom_issued: gatePassToWhom,
          issued_by: gatePassIssuedBy,
          vehicle_no: gatePassVehicleNo,
          issuing_officer: gatePassIssuingOfficer,
          received_by: gatePassReceivedBy,
          security_officer: gatePassSecurity,
        };
      } else if (tankerId) {
        // Find tanker from tankers state
        const t = tankers.find((item) => String(item.id) === String(tankerId));
        const gp = t?.gate_pass || t?.stage_data?.gate_pass || (t?.stage_data?.cip_completed as any)?.gate_pass;
        if (gp && gp.gate_pass_no) {
          passData = {
            gate_pass_no: gp.gate_pass_no || gp.gate_pass_number || '000001',
            date: gp.date || t?.date || new Date().toISOString().slice(0, 10),
            time: gp.time || '—',
            sl_no: gp.sl_no || '1)',
            item: gp.item || 'EMPTY TANKER',
            quantity: gp.quantity || '1',
            purpose: gp.purpose || 'BMC ROUTE',
            whether_returnable: gp.whether_returnable || 'Returnable',
            to_whom_issued: gp.to_whom_issued || t?.driver_name || '—',
            issued_by: gp.issued_by || 'Lab',
            vehicle_no: gp.vehicle_no || t?.tanker_number || '',
            issuing_officer: gp.issuing_officer || 'P. Nathiya (Lab Incharge)',
            received_by: gp.received_by || gp.to_whom_issued || t?.driver_name || 'Driver',
            security_officer: gp.security_officer || 'Security Staff',
          };
        } else {
          // Fetch from /tanker/:id/gate-pass (with /export/gate-pass/:id available as API reference)
          const res = await api.get<{ gate_pass: any }>(`/tanker/${tankerId}/gate-pass`);
          const fetchedGp = res.data?.gate_pass;
          if (fetchedGp) {
            passData = fetchedGp;
          } else {
            passData = {
              gate_pass_no: t?.gate_pass_no || '000001',
              date: t?.date || new Date().toISOString().slice(0, 10),
              time: '—',
              sl_no: '1)',
              item: 'EMPTY TANKER',
              quantity: '1',
              purpose: 'BMC ROUTE',
              whether_returnable: 'Returnable',
              to_whom_issued: t?.driver_name || '—',
              issued_by: 'Lab',
              vehicle_no: t?.tanker_number || '',
              issuing_officer: 'P. Nathiya (Lab Incharge)',
              received_by: t?.driver_name || 'Driver',
              security_officer: 'Security Staff',
            };
          }
        }
      }

      if (!passData) {
        throw new Error('No Gate Pass details found to print');
      }

      // Directly launch printing interface
      printGatePassVoucher(passData);
    } catch (err: any) {
      setError(err.response?.data?.error || err.message || 'Failed to print Gate Pass');
    } finally {
      setPrintingPass(false);
    }
  };

  const updateReceivedQuality = (idx: number, field: keyof QcReceivedQuality, val: any) => {
    setReceivedQualityList((prev) => {
      const next = [...prev];
      if (next[idx]) {
        next[idx] = { ...next[idx], [field]: val };
      }
      return next;
    });
  };

  const handleUpdateQc = async () => {
    if (!activeTanker) return;
    for (let i = 0; i < receivedQualityList.length; i++) {
      const q = receivedQualityList[i];
      const f = parseFloat(q.fat);
      const s = parseFloat(q.snf);
      if (isNaN(f) || f <= 0) {
        setError(`Please enter valid Received Fat % for compartment ${q.cell}`);
        return;
      }
      if (isNaN(s) || s <= 0) {
        setError(`Please enter valid Received SNF % for compartment ${q.cell}`);
        return;
      }
    }

    let sumQty = 0;
    let sumFat = 0;
    let sumSnf = 0;
    for (const qRow of receivedQualityList) {
      const q = parseFloat(qRow.qty || '1');
      const f = parseFloat(qRow.fat) || 0;
      const s = parseFloat(qRow.snf) || 0;
      if (q > 0) {
        sumQty += q;
        sumFat += f * q;
        sumSnf += s * q;
      }
    }

    const avgFat = sumQty > 0 ? Number((sumFat / sumQty).toFixed(2)) : (parseFloat(receivedQualityList[0]?.fat) || 4.25);
    const avgSnf = sumQty > 0 ? Number((sumSnf / sumQty).toFixed(2)) : (parseFloat(receivedQualityList[0]?.snf) || 8.1);
    const avgTemp = parseFloat(receivedQualityList[0]?.temp || '4.0');

    await handleRecordStage('qc_completed', {
      qc_status: 'accepted',
      accepted: true,
      received_fat_pct: avgFat,
      received_snf_pct: avgSnf,
      temperature: avgTemp,
      dispatch_quality: dispatchQualityList,
      received_quality: receivedQualityList,
      test_categories: cellTests,
      freshness_test: cellTests,
      snf_adulteration_test: cellTests,
      special_test: cellTests,
      fat_adulteration_test: cellTests,
      tests_completed: Object.entries(testTypes).map(([c, t]) => `${c}: ${t}`).join(', ') || 'QC Completed',
      qc_date: qcDate,
      qc_time: `${qcTime} ${qcTimeAmPm}`,
      manual_entry_reason: manualEntryReason.trim() || undefined,
      remarks: qcRemarks.trim() || undefined,
      test_types: testTypes,
      dc_number: qcDcNo,
      received_from: qcReceivedFromList,
    });
  };

  const handleConfirmRejection = async () => {
    if (!activeTanker) return;
    const finalReason = rejectionReason.trim() || 'Quality parameters failed / Below standard';

    await handleRecordStage('qc_completed', {
      qc_status: 'rejected',
      accepted: false,
      rejection_reason: finalReason,
      dispatch_quality: dispatchQualityList,
      received_quality: receivedQualityList,
      remarks: qcRemarks.trim() || undefined,
      qc_date: qcDate,
      qc_time: `${qcTime} ${qcTimeAmPm}`,
    });
    setShowRejectModal(false);
  };

  const handleUpdateCip = async () => {
    if (!activeTanker) return;
    if (!isCipChecked) {
      setError('Please check "Is CIP Checked" before updating');
      return;
    }

    const isUnsatisfied = qcInspection === 'UNSATISFIED';
    await handleRecordStage('cip_completed', {
      vehicle_no: cipVehicleNo,
      received_from: cipReceivedFromList,
      dc_number: cipDcNo,
      dispatch_date: cipDispatchDate,
      dispatch_time: `${cipDispatchTime} ${cipDispatchAmPm}`,
      cip_date: cipDate,
      cip_time: `${cipTime} ${cipTimeAmPm}`,
      cip_operator: cipOperator.trim() || undefined,
      qc_inspection: qcInspection,
      cip_clean_types: {
        automatic_test: cipAutomaticTest,
        manual_test: cipManualTest,
      },
      is_cip_checked: isCipChecked,
      cip_status: isUnsatisfied ? 'unsatisfied' : 'pass',
      chemical_used: cipAutomaticTest ? 'Automated CIP 5-Step Cycle' : 'Manual Caustic/Acid Sanitization',
    });
  };

  useEmbeddedDone(showQcModal || showCipModal, embedded);
  useEditDeepLink(tankers, false, {
    qc_completed: openQcModal,
    cip_completed: openCipModal,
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
          reason: editReason.trim() || 'Admin modification of QC data',
        });
        setSuccessMsg(
          lang === 'ta'
            ? 'தகவல் வெற்றிகரமாக திருத்தப்பட்டு மாற்றப்பட்டது!'
            : `Stage ${stageKey.replace('_', ' ').toUpperCase()} data modified and updated successfully!`
        );
      } else {
        await api.post(`/tanker/${activeTanker.id}/stages/${stageKey}`, payload);
        if (stageKey === 'cip_completed' && payload.qc_inspection === 'UNSATISFIED') {
          setSuccessMsg(
            lang === 'ta'
              ? 'CIP சுத்தம் அதிருப்தி என பதிவு செய்யப்பட்டது! டேங்கர் மீண்டும் கழுவுவதற்காக இறக்கும் குழுவுக்கு திருப்பி அனுப்பப்பட்டது.'
              : 'CIP cleaning was marked UNSATISFIED. Tanker rejected and returned to Unloading / Cleaning team for re-washing!'
          );
        } else {
          setSuccessMsg(
            lang === 'ta'
              ? `QC தகவல் வெற்றிகரமாக பதிவு செய்யப்பட்டது! அடுத்த பணிக்கு அனுப்பப்பட்டது.`
              : `Stage ${stageKey.replace('_', ' ').toUpperCase()} recorded successfully!`
          );
        }
      }
      if (stageKey === 'qc_completed') {
        try {
          if (activeTanker) localStorage.removeItem(`aavin_qc_draft_${activeTanker.id}`);
        } catch {}
        setSavedCellTests({});
      }
      setShowQcModal(false);
      setShowCipModal(false);
      setShowRejectModal(false);
      setIsEditingStage(false);
      await fetchTankers();
    } catch (err: any) {
      setError(err.response?.data?.error || err.message || 'Failed to submit QC stage');
    } finally {
      setSubmitting(false);
    }
  };

  const quickRejectionReasons = [
    'Sour milk / Curdled',
    'Fat below minimum threshold (<3.5%)',
    'SNF below minimum threshold (<8.0%)',
    'High milk temperature (>10°C)',
    'Foreign odor or abnormal off-flavor',
    'Clot on boiling test positive',
    'Adulteration detected',
  ];

  // Search filter
  const matchesSearch = (t: any) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const v = (t.tanker_number || '').toLowerCase();
    const dc = (t.dc_number || t.stage_data?.dc_number || '').toLowerCase();
    const bmc = (t.bmcs?.name || '').toLowerCase();
    const driver = (t.driver_name || '').toLowerCase();
    const gpNo = (t.gate_pass?.gate_pass_no || t.gate_pass_no || t.stage_data?.gate_pass?.gate_pass_no || '').toLowerCase();
    return v.includes(q) || dc.includes(q) || bmc.includes(q) || driver.includes(q) || gpNo.includes(q);
  };

  const filteredQcWaiters = qcEligibleTankers.filter(matchesSearch);
  const filteredCipWaiters = cipEligibleTankers.filter(matchesSearch);
  const filteredGatePassWaiters = gatePassWaiters.filter(matchesSearch);
  const filteredIssuedGatePasses = issuedGatePasses.filter(matchesSearch);

  const filteredQcCompleted = qcCompleted.filter(matchesSearch);
  const filteredCipCompleted = cipCompleted.filter(matchesSearch);

  const currentQcWaitersCount =
    qcSubTab === 'gate-pass'
      ? filteredGatePassWaiters.length
      : qcSubTab === 'cip'
      ? filteredCipWaiters.length
      : filteredQcWaiters.length;

  const currentQcCompletedCount =
    qcSubTab === 'gate-pass'
      ? filteredIssuedGatePasses.length
      : qcSubTab === 'cip'
      ? filteredCipCompleted.length
      : filteredQcCompleted.length;
  return { lang, tankers, setTankers, setLoading, error, setError, successMsg, setSuccessMsg, selectedTankerId, setSelectedTankerId, submitting, setSubmitting, searchQuery, setSearchQuery, qcSubTab, setQcSubTab, qcViewMode, setQcViewMode, isEditingStage, setIsEditingStage, editReason, setEditReason, showQcModal, setShowQcModal, showCipModal, setShowCipModal, showGatePassModal, setShowGatePassModal, gatePassTanker, setGatePassTanker, gatePassNo, setGatePassNo, gatePassDate, setGatePassDate, gatePassTime, setGatePassTime, gatePassSlNo, setGatePassSlNo, gatePassItem, setGatePassItem, gatePassQty, setGatePassQty, gatePassPurpose, setGatePassPurpose, gatePassReturnable, setGatePassReturnable, gatePassToWhom, setGatePassToWhom, gatePassIssuedBy, setGatePassIssuedBy, gatePassVehicleNo, setGatePassVehicleNo, gatePassIssuingOfficer, setGatePassIssuingOfficer, gatePassReceivedBy, setGatePassReceivedBy, gatePassSecurity, setGatePassSecurity, printingPass, setPrintingPass, qcVehicleNo, setQcVehicleNo, qcReceivedFromList, setQcReceivedFromList, qcDcNo, setQcDcNo, qcDispatchDate, setQcDispatchDate, qcDispatchTime, setQcDispatchTime, qcDispatchAmPm, setQcDispatchAmPm, qcDate, setQcDate, qcTime, setQcTime, qcTimeAmPm, setQcTimeAmPm, dispatchQualityList, setDispatchQualityList, receivedQualityList, setReceivedQualityList, profile, isAdmin, userChemist, lastLoadedTankerIdRef, manualEntryReason, setManualEntryReason, testTypes, setTestTypes, qcRemarks, setQcRemarks, showRejectModal, setShowRejectModal, rejectionReason, setRejectionReason, cellTests, setCellTests, selectedTestCellTab, setSelectedTestCellTab, savedCellTests, setSavedCellTests, testSavedToast, setTestSavedToast, handleSaveTest, handleSaveAllTestsForCell, updateCellTest, cipVehicleNo, setCipVehicleNo, cipReceivedFromList, setCipReceivedFromList, cipDcNo, setCipDcNo, cipDispatchDate, setCipDispatchDate, cipDispatchTime, setCipDispatchTime, cipDispatchAmPm, setCipDispatchAmPm, cipDate, setCipDate, cipTime, setCipTime, cipTimeAmPm, setCipTimeAmPm, cipOperator, setCipOperator, qcInspection, setQcInspection, cipAutomaticTest, setCipAutomaticTest, cipManualTest, setCipManualTest, isCipChecked, setIsCipChecked, fetchTankers, qcEligibleTankers, cipEligibleTankers, gatePassWaiters, issuedGatePasses, qcCompleted, cipCompleted, activeTanker, openQcModal, openCipModal, openGatePassModal, handleSaveGatePass, printGatePassVoucher, handlePrintGatePass, updateReceivedQuality, handleUpdateQc, handleConfirmRejection, handleUpdateCip, handleRecordStage, quickRejectionReasons, matchesSearch, filteredQcWaiters, filteredCipWaiters, filteredGatePassWaiters, filteredIssuedGatePasses, filteredQcCompleted, filteredCipCompleted, currentQcWaitersCount, currentQcCompletedCount, activeView, embedded, analyzerNote, fillFromAnalyzer };
}

export type QCLabState = ReturnType<typeof useQCLab>;
