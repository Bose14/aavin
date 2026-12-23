import { useEffect, useState, useMemo, useRef } from 'react';
import { useEditDeepLink, useEmbeddedDone } from '../../../lib/useEditDeepLink';
import { stageMoment } from '../../../lib/stageMoment';
import type { EmbeddedEdit } from '../../../lib/useEditDeepLink';
import api from '../../../lib/api';
import { useAuth } from '../../../context/AuthContext';
import { useTranslation } from '../../../context/LanguageContext';

export interface UnloadReceivedQuality {
  cell: string; // 'FC' | 'BC'
  fat: string;
  snf: string;
  clr: string;
  acidity: string;
  temp: string;
  seal: string;
  mbrt: string;
  sTime: string;
  spGr: string;
  cob: 'Negative' | 'Positive';
  milkType: string;
}

export function useUnloadingBay({ embedded }: { embedded?: EmbeddedEdit } = {}) {
  const { profile } = useAuth();
  const isAdmin = (profile?.role || '').toLowerCase() === 'admin';
  const { lang } = useTranslation();
  const [tankers, setTankers] = useState<any[]>([]);
  const [, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [selectedTankerId, setSelectedTankerId] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Dialog Modals
  const [showUnloadModal, setShowUnloadModal] = useState(false);
  const [showDcModal, setShowDcModal] = useState(false);
  const [unloadViewMode, setUnloadViewMode] = useState<'waiting' | 'completed'>('waiting');
  const [isEditingStage, setIsEditingStage] = useState(false);
  const [editReason, setEditReason] = useState('Data modification / correction');

  // Ref to prevent background 30s poll from resetting open user input
  const lastLoadedTankerIdRef = useRef<string | null>(null);

  // 4.1 Vehicle Details
  const [vehicleNo, setVehicleNo] = useState('');
  const [receivedFromList, setReceivedFromList] = useState<string[]>([]);
  const [dcNumber, setDcNumber] = useState('');

  // 4.2 Unloading Details
  const [unloadingDate, setUnloadingDate] = useState(() => {
    const d = new Date();
    const day = String(d.getDate()).padStart(2, '0');
    const mon = String(d.getMonth() + 1).padStart(2, '0');
    return `${day}/${mon}/${d.getFullYear()}`;
  });
  const [unloadingTime, setUnloadingTime] = useState(() => {
    const d = new Date();
    const hr = d.getHours() % 12 || 12;
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${String(hr).padStart(2, '0')}:${min}`;
  });
  const [unloadingAmPm, setUnloadingAmPm] = useState<'AM' | 'PM'>(() => {
    return new Date().getHours() >= 12 ? 'PM' : 'AM';
  });
  const [outletSealNumber, setOutletSealNumber] = useState('');
  const [unloadedToSilo, setUnloadedToSilo] = useState('Silo-1');
  const [unloadOperatorName, setUnloadOperatorName] = useState(() => profile?.full_name || '');
  const [lineNumber, setLineNumber] = useState<'Line 1' | 'Line 2' | 'Line 3' | 'Line 4'>('Line 1');
  const [grossWeightKg, setGrossWeightKg] = useState('');
  const [remarks, setRemarks] = useState('');
  // every cell the tanker carries starts ticked; this holds the ones the operator unticked
  const [uncheckedCells, setUncheckedCells] = useState<string[]>([]);
  const [isNpdTransfer, setIsNpdTransfer] = useState<'Yes' | 'No'>('No');

  // 4.3 Received Quality (FC and BC)
  const [receivedQualityList, setReceivedQualityList] = useState<UnloadReceivedQuality[]>([
    {
      cell: 'FC',
      fat: '',
      snf: '',
      clr: '',
      acidity: '',
      temp: '',
      seal: '',
      mbrt: '',
      sTime: '',
      spGr: '',
      cob: 'Negative',
      milkType: 'MIXED MILK',
    },
    {
      cell: 'BC',
      fat: '',
      snf: '',
      clr: '',
      acidity: '',
      temp: '',
      seal: '',
      mbrt: '',
      sTime: '',
      spGr: '',
      cob: 'Negative',
      milkType: 'MIXED MILK',
    },
  ]);

  const fetchTankers = async (isBackground = false) => {
    if (!isBackground) setLoading(true);
    setError('');
    try {
      const res = await api.get<any[]>('/tanker');
      const list = Array.isArray(res.data) ? res.data : ((res.data as any)?.tankers || []);
      setTankers(list);
    } catch (err: any) {
      if (!isBackground) {
        setError(err.response?.data?.error || err.message || 'Failed to load tankers');
      }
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

  // 4. VEHICLES WAITING FOR UNLOADING: Condition: Display only vehicles for which QC has been completed.
  const unloadEligibleTankers = useMemo(() => {
    return tankers.filter((t) => {
      const isQcRej =
        t.journey?.isQcRejected ||
        t.qc_status === 'rejected' ||
        t.stage_data?.qc_completed?.qc_status === 'rejected';
      const qcDone =
        t.stage_data?.qc_completed?.qc_status === 'accepted' ||
        t.stage_data?.qc_completed != null ||
        t.journey?.completedStageKeys?.includes('qc_completed');
      const unloadedDone =
        t.stage_data?.unloaded != null || t.journey?.completedStageKeys?.includes('unloaded');
      return !t.stage_data?.unloaded && qcDone && !isQcRej && !unloadedDone && t.journey?.tripStatus !== 'exited';
    });
  }, [tankers]);

  const activeTanker = useMemo(() => {
    if (selectedTankerId) {
      const found = tankers.find((t) => t.id === selectedTankerId);
      if (found) return found;
    }
    return unloadEligibleTankers[0] || tankers[0] || null;
  }, [selectedTankerId, tankers, unloadEligibleTankers]);

  const journey = activeTanker?.journey;
  const isQcRejected = journey?.isQcRejected || activeTanker?.qc_status === 'rejected' || activeTanker?.stage_data?.qc_completed?.qc_status === 'rejected';

  // Tankers requiring CIP re-cleaning after unsatisfied wash inspection
  const cipUnsatisfiedTankers = useMemo(() => {
    return tankers.filter((t) => {
      const isCipUnsatisfied =
        t.cip_status === 'unsatisfied' ||
        t.stage_data?.cip_completed?.cip_status === 'unsatisfied' ||
        t.stage_data?.cip_completed?.qc_inspection === 'UNSATISFIED' ||
        t.journey?.tripStatus === 'cip_unsatisfied';
      return isCipUnsatisfied && t.journey?.tripStatus !== 'exited';
    });
  }, [tankers]);

  // Completed unloading list for review and Admin edit/modify
  const unloadCompleted = useMemo(() => {
    return tankers.filter(
      (t) => t.stage_data?.unloaded != null || t.journey?.completedStageKeys?.includes('unloaded')
    );
  }, [tankers]);

  const populateUnloadForm = (t: any) => {
    if (!t) return;
    setVehicleNo(t.tanker_number || '');

    const resolvedDc =
      t.dc_number ||
      t.stage_data?.dc_number ||
      t.stage_data?.dc_no ||
      t.stage_data?.qc_completed?.dc_number ||
      t.stage_data?.gross_weight?.dc_number ||
      t.stage_data?.vehicle_entered?.dc_number ||
      t.journey?.dc_number ||
      '';
    setDcNumber(resolvedDc);

    const bmcSources: string[] = [];
    if (t.bmcs?.name) {
      bmcSources.push(`${t.bmcs.name.toUpperCase()}${t.bmcs.bmc_code ? ` [${t.bmcs.bmc_code}]` : ''}`);
    }
    if (t.compartments && Array.isArray(t.compartments)) {
      t.compartments.forEach((c: any) => {
        if (c.bmc_name && !bmcSources.some((b) => b.includes(c.bmc_name.toUpperCase()))) {
          bmcSources.push(`${c.bmc_name.toUpperCase()}`);
        }
      });
    }
    if (bmcSources.length === 0 && (t.source_bmc_name || t.bmcs?.name)) {
      bmcSources.push(t.source_bmc_name || t.bmcs?.name);
    }
    setReceivedFromList(bmcSources);

    const resolvedSeal =
      t.seal_number ||
      t.stage_data?.outlet_seal_no ||
      t.stage_data?.seal_number ||
      t.stage_data?.vehicle_entered?.outlet_seal_no ||
      t.stage_data?.vehicle_entered?.seal_number ||
      '';
    setOutletSealNumber(resolvedSeal);

    const gw =
      t.stage_data?.gross_weight?.gross_weight_kg ||
      t.gross_weight_kg ||
      t.journey?.calculated?.gross_weight_kg ||
      '';
    setGrossWeightKg(gw ? String(gw) : '');

    if (profile?.full_name) {
      setUnloadOperatorName(profile.full_name);
    }

    const qcRecQ = t.stage_data?.qc_completed?.received_quality;
    if (qcRecQ && Array.isArray(qcRecQ) && qcRecQ.length > 0) {
      setReceivedQualityList(
        qcRecQ.map((q: any) => ({
          cell: q.cell || 'FC',
          fat: q.fat !== undefined && q.fat !== null ? String(q.fat) : '',
          snf: q.snf !== undefined && q.snf !== null ? String(q.snf) : '',
          clr: q.clr !== undefined && q.clr !== null ? String(q.clr) : '',
          acidity: q.acidity !== undefined && q.acidity !== null ? String(q.acidity) : '',
          temp: q.temp !== undefined && q.temp !== null ? String(q.temp) : '',
          seal: String(q.seal || resolvedSeal || ''),
          mbrt: q.mbrt !== undefined && q.mbrt !== null ? String(q.mbrt) : '',
          sTime: q.sampleTime ? String(q.sampleTime) : (q.sTime ? String(q.sTime) : ''),
          spGr: q.spGr !== undefined && q.spGr !== null ? String(q.spGr) : '',
          cob: q.cob === 'Positive' ? 'Positive' : 'Negative',
          milkType: q.milkType || 'MIXED MILK',
        }))
      );
    } else {
      const grossRows = t.stage_data?.gross_weight?.quality_breakdown;
      const comps = t.compartments || t.stage_data?.compartments;
      const cellItems = grossRows && Array.isArray(grossRows) && grossRows.length > 0
        ? grossRows.map((r: any) => ({ cell: r.cell || 'FC', fat: r.fat, snf: r.snf }))
        : comps && Array.isArray(comps) && comps.length > 0
        ? comps.map((c: any, idx: number) => ({
            cell: c.cell || c.cell_key || (comps.length === 3 ? (idx === 0 ? 'FC' : idx === 1 ? 'MC' : 'BC') : (idx === 0 ? 'FC' : 'BC')),
            fat: c.fat_pct ?? c.fat,
            snf: c.snf_pct ?? c.snf,
          }))
        : [{ cell: 'FC', fat: '', snf: '' }, { cell: 'BC', fat: '', snf: '' }];

      setReceivedQualityList(
        cellItems.map((item: any) => ({
          cell: item.cell,
          fat: item.fat !== undefined && item.fat !== null ? String(item.fat) : '',
          snf: item.snf !== undefined && item.snf !== null ? String(item.snf) : '',
          clr: '',
          acidity: '',
          temp: '',
          seal: resolvedSeal || '',
          mbrt: '',
          sTime: '',
          spGr: '',
          cob: 'Negative',
          milkType: 'MIXED MILK',
        }))
      );
    }

    const savedCells = t.stage_data?.unloaded?.unloading_cells ?? {};
    setUncheckedCells(Object.keys(savedCells).filter((k) => savedCells[k] === false).map((k) => k.toUpperCase()));

    if (t.stage_data?.unloaded) {
      const u = t.stage_data.unloaded;
      if (u.unloaded_to_silo || u.silo_or_bay) setUnloadedToSilo(u.unloaded_to_silo || u.silo_or_bay);
      if (u.unload_operator_name) setUnloadOperatorName(u.unload_operator_name);
      if (u.line_number) setLineNumber(u.line_number);
      if (u.remarks) setRemarks(u.remarks);
      if (u.is_npd_transfer != null) setIsNpdTransfer(u.is_npd_transfer ? 'Yes' : 'No');
    }
  };

  const openUnloadModal = (t: any, isEdit = false) => {
    setSelectedTankerId(t.id);
    lastLoadedTankerIdRef.current = t.id;
    setIsEditingStage(isEdit);
    if (isEdit) {
      setEditReason('Correction of milk reception / unloading parameters');
    }
    populateUnloadForm(t);
    if (isEdit) {
      const m = stageMoment(t, 'unloaded', 'unloading_date', 'unloading_time');
      if (m) { setUnloadingDate(m.date); setUnloadingTime(m.time); setUnloadingAmPm(m.ampm); }
    }
    setShowUnloadModal(true);
  };

  // Pre-fill form when active tanker changes (only when modal is not open, avoiding wiping user typing)
  useEffect(() => {
    if (showUnloadModal || showDcModal) return;
    if (!activeTanker) return;
    if (activeTanker.id === lastLoadedTankerIdRef.current) return;
    lastLoadedTankerIdRef.current = activeTanker.id;
    populateUnloadForm(activeTanker);
  }, [
    activeTanker?.id,
    showUnloadModal,
    showDcModal,
  ]);

  const carried: string[] = [
    ...(activeTanker?.compartments ?? []).map((c: any) => String(c.cell ?? c.cell_key ?? '')),
    ...receivedQualityList.map((r) => r.cell),
  ];
  const unloadCells = ['FC', 'MC', 'BC'].filter((c) => carried.includes(c));

  const updateReceivedQuality = (idx: number, field: keyof UnloadReceivedQuality, val: any) => {
    setReceivedQualityList((prev) => {
      const next = [...prev];
      if (next[idx]) {
        next[idx] = { ...next[idx], [field]: val };
      }
      return next;
    });
  };

  useEmbeddedDone(showUnloadModal, embedded);
  useEditDeepLink(tankers, false, { unloaded: openUnloadModal }, embedded);

  const handleUpdateUnloading = async () => {
    if (!activeTanker) return;

    setSubmitting(true);
    setError('');
    setSuccessMsg('');
    try {
      const payload = {
        unloading_date: unloadingDate,
        unloading_time: `${unloadingTime} ${unloadingAmPm}`,
        seal_number: outletSealNumber,
        unloaded_to_silo: unloadedToSilo,
        silo_or_bay: unloadedToSilo,
        unload_operator_name: unloadOperatorName,
        line_number: lineNumber,
        gross_weight_kg: Number(grossWeightKg) || activeTanker.gross_weight_kg,
        remarks: remarks.trim() || undefined,
        unloading_cells: Object.fromEntries(unloadCells.map((c) => [c.toLowerCase(), !uncheckedCells.includes(c)])),
        dc_details: {
          dc_number: dcNumber,
          vehicle_number: vehicleNo,
          received_from: receivedFromList,
        },
        is_npd_transfer: isNpdTransfer === 'Yes',
        received_quality: receivedQualityList,
        // When editing, the litres follow the weights and QC quality instead of the old figure
        ...(isEditingStage ? {} : { unloaded_litres: activeTanker.journey?.calculated?.net_litres || activeTanker.quantity_dispatched }),
        dc_number: dcNumber,
        received_from: receivedFromList,
      };

      if (isEditingStage) {
        await api.post(`/tanker/${activeTanker.id}/correct`, {
          stage_name: 'unloaded',
          changes: payload,
          reason: editReason.trim() || 'Admin modification of unloading data',
        });
        setSuccessMsg(
          lang === 'ta'
            ? 'இறக்குதல் விவரங்கள் வெற்றிகரமாக திருத்தப்பட்டு மாற்றப்பட்டது!'
            : 'Unloading details modified and updated successfully!'
        );
      } else {
        await api.post(`/tanker/${activeTanker.id}/stages/unloaded`, payload);
        setSuccessMsg(
          lang === 'ta'
            ? 'இறக்குதல் விவரங்கள் வெற்றிகரமாக பதிவு செய்யப்பட்டது!'
            : 'Unloading Details updated successfully! Tanker moved to CIP Cleaning.'
        );
      }
      setShowUnloadModal(false);
      setIsEditingStage(false);
      await fetchTankers();
    } catch (err: any) {
      setError(err.response?.data?.error || err.message || 'Failed to update unloading details');
    } finally {
      setSubmitting(false);
    }
  };

  // Search filter
  const matchesSearch = (t: any) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const v = (t.tanker_number || '').toLowerCase();
    const dc = (t.dc_number || t.stage_data?.dc_number || '').toLowerCase();
    const bmc = (t.bmcs?.name || '').toLowerCase();
    const driver = (t.driver_name || '').toLowerCase();
    return v.includes(q) || dc.includes(q) || bmc.includes(q) || driver.includes(q);
  };

  const filteredUnloadWaiters = unloadEligibleTankers.filter(matchesSearch);
  const filteredUnloadCompleted = unloadCompleted.filter(matchesSearch);
  return { unloadCells, uncheckedCells, setUncheckedCells, profile, isAdmin, lang, tankers, setTankers, setLoading, error, setError, successMsg, setSuccessMsg, selectedTankerId, setSelectedTankerId, submitting, setSubmitting, searchQuery, setSearchQuery, showUnloadModal, setShowUnloadModal, showDcModal, setShowDcModal, unloadViewMode, setUnloadViewMode, isEditingStage, setIsEditingStage, editReason, setEditReason, lastLoadedTankerIdRef, vehicleNo, setVehicleNo, receivedFromList, setReceivedFromList, dcNumber, setDcNumber, unloadingDate, setUnloadingDate, unloadingTime, setUnloadingTime, unloadingAmPm, setUnloadingAmPm, outletSealNumber, setOutletSealNumber, unloadedToSilo, setUnloadedToSilo, unloadOperatorName, setUnloadOperatorName, lineNumber, setLineNumber, grossWeightKg, setGrossWeightKg, remarks, setRemarks, isNpdTransfer, setIsNpdTransfer, receivedQualityList, setReceivedQualityList, fetchTankers, unloadEligibleTankers, activeTanker, journey, isQcRejected, cipUnsatisfiedTankers, unloadCompleted, populateUnloadForm, openUnloadModal, updateReceivedQuality, handleUpdateUnloading, matchesSearch, filteredUnloadWaiters, filteredUnloadCompleted, embedded };
}

export type UnloadingBayState = ReturnType<typeof useUnloadingBay>;
