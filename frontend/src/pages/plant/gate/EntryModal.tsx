import { tankerCellKeys } from '../../../lib/tankerCells';
import { useEffect, useState } from 'react';
import { Locked } from '../../../components/Locked';
import SearchSelect from '../../../components/SearchSelect';
import api, { getApiErrorMessage } from '../../../lib/api';
import type { GateOperationsState } from './useGateOperations';

/** One step of the GateOperations screen — markup moved as it was; all state and handlers come from useGateOperations. */
export function EntryModal({ s }: { s: GateOperationsState }) {
  const [destinations, setDestinations] = useState<{ id: string; code: string; name: string; is_default?: boolean }[]>([]);
  const [receivingId, setReceivingId] = useState('');
  const { setError, setSuccessMsg, isEditingStage, editReason, setEditReason, bmcOptions, showAddBmcs, setShowAddBmcs, addingBmcs, setAddingBmcs, addBmcError, setAddBmcError, addBmcLines, setAddBmcLines, showEntryModal, setShowEntryModal, submitting, vehicleNo, driverName, setDriverName, entryDate, setEntryDate, entryTime, setEntryTime, entryAmPm, setEntryAmPm, dispatchDate, setDispatchDate, dispatchTime, setDispatchTime, dispatchAmPm, setDispatchAmPm, dcNumber, setDcNumber, vehicleStatus, setVehicleStatus, delayReason, setDelayReason, outletSealNo, setOutletSealNo, fetchTankers, activeTanker, calculatedTimeDiff, handleRecordStage } = s;
  const tripDestinationId = activeTanker?.destination_id ? String(activeTanker.destination_id) : '';
  useEffect(() => {
    if (!showEntryModal) return;
    let cancelled = false;
    api
      .get<{ id: string; code: string; name: string; is_default?: boolean }[]>('/tanker/destinations')
      .then((r) => {
        if (cancelled) return;
        const list = r.data || [];
        setDestinations(list);
        setReceivingId(tripDestinationId || String(list.find((d) => d.is_default)?.id ?? list[0]?.id ?? ''));
      })
      .catch(() => { if (!cancelled) setDestinations([]); });
    return () => { cancelled = true; };
  }, [showEntryModal, tripDestinationId]);
  const receivingName = destinations.find((d) => String(d.id) === receivingId)?.name.toUpperCase() ?? 'NAMAKKAL DAIRY';
  return (
    <>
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
                    receiving_dairy: receivingName,
                    ...(receivingId ? { destination_id: receivingId } : {}),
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
                  {destinations.length > 0 ? (
                    <select
                      value={receivingId}
                      onChange={(e) => setReceivingId(e.target.value)}
                      style={{ width: 260, height: 30, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3, fontWeight: 700 }}
                    >
                      {destinations.map((d) => (
                        <option key={d.id} value={String(d.id)}>{d.name.toUpperCase()}</option>
                      ))}
                    </select>
                  ) : (
                    <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.95rem' }}>NAMAKKAL DAIRY</div>
                  )}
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
                        const cellChoices = tankerCellKeys({ cells: activeTanker.cells });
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
    </>
  );
}
