import { Locked } from '../../../components/Locked';
import type { QCLabState } from './useQCLab';
import TripDestination from '../../../components/TripDestination';

/** One step of the QCLab screen — markup moved as it was; all state and handlers come from useQCLab. */
export function CipModal({ s }: { s: QCLabState }) {
  const { submitting, isEditingStage, editReason, setEditReason, showCipModal, setShowCipModal, cipVehicleNo, setCipVehicleNo, cipReceivedFromList, cipDcNo, setCipDcNo, cipDispatchDate, setCipDispatchDate, cipDispatchTime, setCipDispatchTime, cipDispatchAmPm, setCipDispatchAmPm, cipDate, setCipDate, cipTime, setCipTime, cipTimeAmPm, setCipTimeAmPm, cipOperator, setCipOperator, qcInspection, setQcInspection, cipAutomaticTest, setCipAutomaticTest, cipManualTest, setCipManualTest, isCipChecked, setIsCipChecked, activeTanker, handleUpdateCip } = s;
  return (
    <>
      {showCipModal && activeTanker && (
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
          onClick={() => setShowCipModal(false)}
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
              <span>{isEditingStage ? 'EDIT / MODIFY CIP DETAILS' : 'CIP DETAILS'}</span>
              <button
                type="button"
                onClick={() => setShowCipModal(false)}
                style={{ background: 'none', border: 'none', color: '#ffffff', fontSize: '1.2rem', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto' }}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleUpdateCip();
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
                          placeholder="Reason for modifying CIP data (required)"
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
                      value={cipVehicleNo || activeTanker.tanker_number || ''}
                      onChange={(e) => setCipVehicleNo(e.target.value.toUpperCase())}
                      style={{ width: 140, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3, fontWeight: 600 }}
                    />
                    <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '2px 8px', borderRadius: 3, fontWeight: 700, fontSize: '0.85rem', color: '#1e293b' }}>
                      {cipVehicleNo || activeTanker.tanker_number}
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
                    {cipReceivedFromList.map((bmc, idx) => (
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
                    value={cipDcNo || activeTanker.dc_number || ''}
                    onChange={(e) => setCipDcNo(e.target.value)}
                    style={{ width: 150, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                  />
                </div>
                </Locked>

                {/* 4. Dispatch Date */}
                <Locked when={isEditingStage}>
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Dispatch Date
                  </label>
                  <input
                    type="text"
                    value={cipDispatchDate}
                    onChange={(e) => setCipDispatchDate(e.target.value)}
                    style={{ width: 150, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                  />
                </div>
                </Locked>

                {/* 5. Dispatch Time(HHMM)[12 hour format] */}
                <Locked when={isEditingStage}>
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Dispatch Time(HHMM)[12 hour format]
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="text"
                      value={cipDispatchTime}
                      onChange={(e) => setCipDispatchTime(e.target.value)}
                      style={{ width: 90, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                    />
                    <select
                      value={cipDispatchAmPm}
                      onChange={(e) => setCipDispatchAmPm(e.target.value as any)}
                      style={{ height: 28, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 3, backgroundColor: '#ffffff' }}
                    >
                      <option value="AM">AM</option>
                      <option value="PM">PM</option>
                    </select>
                  </div>
                </div>
                </Locked>

                {/* 6. CIP Date */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    CIP Date
                  </label>
                  <input
                    type="text"
                    value={cipDate}
                    onChange={(e) => setCipDate(e.target.value)}
                    style={{ width: 150, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                  />
                </div>

                {/* 7. CIP Time(HHMM)[12 hour format] */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    CIP Time(HHMM)[12 hour format]
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="text"
                      value={cipTime}
                      onChange={(e) => setCipTime(e.target.value)}
                      style={{ width: 90, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                    />
                    <select
                      value={cipTimeAmPm}
                      onChange={(e) => setCipTimeAmPm(e.target.value as any)}
                      style={{ height: 28, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 3, backgroundColor: '#ffffff' }}
                    >
                      <option value="AM">AM</option>
                      <option value="PM">PM</option>
                    </select>
                  </div>
                </div>

                {/* 8. CIP Operator */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    CIP Operator
                  </label>
                  <input
                    type="text"
                    placeholder="Operator name"
                    value={cipOperator}
                    onChange={(e) => setCipOperator(e.target.value)}
                    style={{ width: 200, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                  />
                </div>

                {/* 9. QC Inspection */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    QC Inspection
                  </label>
                  <select
                    value={qcInspection}
                    onChange={(e) => setQcInspection(e.target.value as any)}
                    style={{ width: 140, height: 28, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 3, backgroundColor: '#ffffff', fontWeight: 600 }}
                  >
                    <option value="SATISFIED">SATISFIED</option>
                    <option value="UNSATISFIED">UNSATISFIED</option>
                  </select>
                </div>

                {/* 10. CIP Clean Types */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    CIP Clean Types
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '0.88rem' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', color: '#16a34a' }}>
                      <input
                        type="checkbox"
                        checked={cipAutomaticTest}
                        onChange={(e) => setCipAutomaticTest(e.target.checked)}
                      />
                      Automatic Test
                    </label>

                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', color: '#dc2626' }}>
                      <input
                        type="checkbox"
                        checked={cipManualTest}
                        onChange={(e) => setCipManualTest(e.target.checked)}
                      />
                      Manual Test
                    </label>
                  </div>
                </div>

                {/* 11. Is CIP Checked */}
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '1.25rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Is CIP Checked <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <input
                    type="checkbox"
                    checked={isCipChecked}
                    onChange={(e) => setIsCipChecked(e.target.checked)}
                    style={{ width: 18, height: 18, cursor: 'pointer' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '1.5rem', paddingTop: '0.75rem', borderTop: '1px solid #e2e8f0' }}>
                  <button
                    type="button"
                    onClick={() => setShowCipModal(false)}
                    className="btn btn-secondary"
                    style={{ padding: '6px 16px' }}
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    disabled={submitting}
                    style={{
                      backgroundColor: 'var(--primary)',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: 3,
                      padding: '6px 20px',
                      fontWeight: 700,
                      fontSize: '0.88rem',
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
