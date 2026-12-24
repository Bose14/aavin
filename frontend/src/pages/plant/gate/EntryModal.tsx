import TripDestination from '../../../components/TripDestination';
import { useEffect, useState } from 'react';
import ReceiptEntryModal from '../../../components/ReceiptEntryModal';
import api from '../../../lib/api';
import type { GateOperationsState } from './useGateOperations';

/** One step of the GateOperations screen — markup moved as it was; all state and handlers come from useGateOperations. */
export function EntryModal({ s }: { s: GateOperationsState }) {
  const [destinations, setDestinations] = useState<{ id: string; code: string; name: string; is_default?: boolean }[]>([]);
  const [receivingId, setReceivingId] = useState('');
  const { setError, setSuccessMsg, isEditingStage, showEntryModal, setShowEntryModal, submitting, vehicleNo, driverName, setDriverName, entryDate, setEntryDate, entryTime, setEntryTime, entryAmPm, setEntryAmPm, dispatchDate, setDispatchDate, dispatchTime, setDispatchTime, dispatchAmPm, setDispatchAmPm, dcNumber, setDcNumber, vehicleStatus, setVehicleStatus, delayReason, setDelayReason, outletSealNo, setOutletSealNo, fetchTankers, activeTanker, calculatedTimeDiff, handleRecordStage } = s;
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
      {showEntryModal && activeTanker && isEditingStage && (
        <ReceiptEntryModal
          editTripId={String(activeTanker.id)}
          onClose={() => setShowEntryModal(false)}
          onSuccess={(message) => { setSuccessMsg(message); void fetchTankers(); }}
        />
      )}
      {showEntryModal && activeTanker && !isEditingStage && (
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
              <span>VEHICLE ENTRY DETAILS</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 500, color: '#cbd5e1' }}>
                  Dairy Gate 1 Reception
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
                <TripDestination trip={activeTanker} routeOnly />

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

            </div>
          </div>
        </div>
      )}
    </>
  );
}
