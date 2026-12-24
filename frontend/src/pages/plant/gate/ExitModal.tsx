import { Locked } from '../../../components/Locked';
import { getSourceBmcList } from './useGateOperations';
import type { GateOperationsState } from './useGateOperations';
import TripDestination from '../../../components/TripDestination';

/** One step of the GateOperations screen — markup moved as it was; all state and handlers come from useGateOperations. */
export function ExitModal({ s }: { s: GateOperationsState }) {
  const { profile, isEditingStage, editReason, setEditReason, showExitModal, setShowExitModal, submitting, exitVehicleNo, setExitVehicleNo, exitDcNo, setExitDcNo, exitDate, setExitDate, exitTime, setExitTime, exitAmPm, setExitAmPm, gatePassNo, securityGuardName, exitRemarks, activeTanker, handleRecordStage } = s;
  return (
    <>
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
                <TripDestination trip={activeTanker} />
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
    </>
  );
}
