import { Locked } from '../../../components/Locked';
import type { UnloadingBayState } from './useUnloadingBay';

/** One step of the UnloadingBay screen — markup moved as it was; all state and handlers come from useUnloadingBay. */
export function UnloadModal({ s }: { s: UnloadingBayState }) {
  const { submitting, showUnloadModal, setShowUnloadModal, setShowDcModal, isEditingStage, editReason, setEditReason, vehicleNo, setVehicleNo, receivedFromList, dcNumber, setDcNumber, unloadingDate, setUnloadingDate, unloadingTime, setUnloadingTime, unloadingAmPm, setUnloadingAmPm, outletSealNumber, setOutletSealNumber, unloadedToSilo, setUnloadedToSilo, unloadOperatorName, setUnloadOperatorName, lineNumber, setLineNumber, grossWeightKg, setGrossWeightKg, remarks, setRemarks, cellFcChecked, setCellFcChecked, cellBcChecked, setCellBcChecked, isNpdTransfer, setIsNpdTransfer, receivedQualityList, activeTanker, updateReceivedQuality, handleUpdateUnloading } = s;
  return (
    <>
      {showUnloadModal && activeTanker && (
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
          onClick={() => setShowUnloadModal(false)}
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
              <span>{isEditingStage ? 'EDIT / MODIFY UNLOADING DETAILS' : 'UNLOADING DETAILS'}</span>
              <button
                type="button"
                onClick={() => setShowUnloadModal(false)}
                style={{ background: 'none', border: 'none', color: '#ffffff', fontSize: '1.2rem', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto' }}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleUpdateUnloading();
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
                          placeholder="Reason for modifying unloading details (required)"
                          required
                          style={{ flex: 1, height: '30px', padding: '2px 8px', fontSize: '0.825rem', border: '1px solid #86efac', borderRadius: 4 }}
                        />
                      </div>
                    </div>
                  </div>
                )}
                {/* 4.1 Vehicle Details */}
                <Locked when={isEditingStage}>
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Vehicle No
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input
                      value={vehicleNo || activeTanker.tanker_number || ''}
                      onChange={(e) => setVehicleNo(e.target.value.toUpperCase())}
                      style={{ width: 140, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3, fontWeight: 600 }}
                    />
                    <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '2px 8px', borderRadius: 3, fontWeight: 700, fontSize: '0.85rem', color: '#1e293b' }}>
                      {vehicleNo || activeTanker.tanker_number}
                    </span>
                  </div>
                </div>
                </Locked>

                <div style={{ display: 'flex', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem', paddingTop: '4px' }}>
                    Received From :
                  </label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {receivedFromList.map((bmc, idx) => (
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

                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '1.25rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    DC NO: <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={dcNumber || activeTanker.dc_number || ''}
                    onChange={(e) => setDcNumber(e.target.value)}
                    style={{ width: 150, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                  />
                </div>

                {/* 4.2 Unloading Details Section */}
                <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '1rem', marginBottom: '1rem' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#334155', marginBottom: '0.75rem' }}>
                    Unloading Parameters
                  </div>

                  {/* 1. Unloading Date */}
                  <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                      Unloading Date
                    </label>
                    <input
                      type="text"
                      value={unloadingDate}
                      onChange={(e) => setUnloadingDate(e.target.value)}
                      style={{ width: 150, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                    />
                  </div>

                  {/* 2. Unloading Time */}
                  <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                      Unloading Time(HHMM)[12 hour format]
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <input
                        type="text"
                        value={unloadingTime}
                        onChange={(e) => setUnloadingTime(e.target.value)}
                        style={{ width: 90, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                      />
                      <select
                        value={unloadingAmPm}
                        onChange={(e) => setUnloadingAmPm(e.target.value as any)}
                        style={{ height: 28, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 3, backgroundColor: '#ffffff' }}
                      >
                        <option value="AM">AM</option>
                        <option value="PM">PM</option>
                      </select>
                    </div>
                  </div>

                  {/* 3. Outlet Seal Number */}
                  <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                      Outlet Seal No <span style={{ color: '#ef4444' }}>*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={outletSealNumber}
                      onChange={(e) => setOutletSealNumber(e.target.value)}
                      style={{ width: 180, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                    />
                  </div>

                  {/* 4. Unloaded To Silo */}
                  <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                      Unloaded To Silo (Receiving Silo / Raw Milk Bay) <span style={{ color: '#ef4444' }}>*</span>
                    </label>
                    <select
                      value={unloadedToSilo}
                      onChange={(e) => setUnloadedToSilo(e.target.value)}
                      style={{ width: 220, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3, backgroundColor: '#ffffff', fontWeight: 600 }}
                    >
                      <option value="Silo-1">Receiving Silo / Raw Milk Bay 1 (Silo-1)</option>
                      <option value="Silo-2">Receiving Silo / Raw Milk Bay 2 (Silo-2)</option>
                      <option value="Silo-3">Receiving Silo / Raw Milk Bay 3 (Silo-3)</option>
                      <option value="Silo-4">Receiving Silo / Raw Milk Bay 4 (Silo-4)</option>
                    </select>
                  </div>

                  {/* 5. Unload Operator Name */}
                  <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                      Unload Operator Name <span style={{ color: '#ef4444' }}>*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={unloadOperatorName}
                      onChange={(e) => setUnloadOperatorName(e.target.value)}
                      style={{ width: 220, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                    />
                  </div>

                  {/* 6. Line Number */}
                  <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                      Line Number
                    </label>
                    <select
                      value={lineNumber}
                      onChange={(e) => setLineNumber(e.target.value as any)}
                      style={{ width: 140, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3, backgroundColor: '#ffffff', fontWeight: 600 }}
                    >
                      <option value="Line 1">Line 1</option>
                      <option value="Line 2">Line 2</option>
                      <option value="Line 3">Line 3</option>
                      <option value="Line 4">Line 4</option>
                    </select>
                  </div>

                  {/* 7. Gross Weight (Kgs) */}
                  <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                      Gross Weight (Kgs)
                    </label>
                    <input
                      type="text"
                      value={grossWeightKg}
                      onChange={(e) => setGrossWeightKg(e.target.value)}
                      style={{ width: 140, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                    />
                  </div>

                  {/* 8. Remarks */}
                  <div style={{ display: 'flex', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
                    <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem', paddingTop: '4px' }}>
                      Remarks
                    </label>
                    <textarea
                      rows={2}
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      style={{ width: '100%', maxWidth: 420, padding: '4px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                    />
                  </div>

                  {/* 9. Unloading Cells: FC & DC (Dialog Box) */}
                  <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                      Unloading Cells
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.88rem', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={cellFcChecked}
                          onChange={(e) => setCellFcChecked(e.target.checked)}
                        />
                        FC
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.88rem', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={cellBcChecked}
                          onChange={(e) => setCellBcChecked(e.target.checked)}
                        />
                        BC
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowDcModal(true)}
                        style={{
                          backgroundColor: '#f1f5f9',
                          border: '1px solid #cbd5e1',
                          borderRadius: 3,
                          padding: '2px 10px',
                          fontSize: '0.82rem',
                          fontWeight: 700,
                          color: 'var(--primary-dark)',
                          cursor: 'pointer',
                        }}
                      >
                        DC (Dialog Box) ▾
                      </button>
                    </div>
                  </div>

                  {/* 10. Is NPD Transfer? */}
                  <div style={{ display: 'flex', alignItems: 'center', marginBottom: '1rem' }}>
                    <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                      Is NPD Transfer?
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '0.88rem' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input
                          type="radio"
                          name="isNpdTransfer"
                          value="Yes"
                          checked={isNpdTransfer === 'Yes'}
                          onChange={() => setIsNpdTransfer('Yes')}
                        />
                        Yes
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input
                          type="radio"
                          name="isNpdTransfer"
                          value="No"
                          checked={isNpdTransfer === 'No'}
                          onChange={() => setIsNpdTransfer('No')}
                        />
                        No
                      </label>
                    </div>
                  </div>
                </div>

                {/* 4.3 Received Quality Section */}
                <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '1rem', marginBottom: '1.5rem' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#334155', marginBottom: '0.75rem' }}>
                    Received Quality
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    {receivedQualityList.map((row, idx) => (
                      <div key={idx} style={{ border: '1px solid #cbd5e1', borderRadius: 4, padding: '10px 12px', background: '#f8fafc' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                          <span style={{ fontWeight: 800, fontSize: '0.95rem', color: '#0f172a' }}>
                            {row.cell}
                          </span>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '0.82rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <span style={{ fontWeight: 600, color: '#334155', minWidth: 40 }}>Fat%</span>
                              <input
                                type="text"
                                value={row.fat}
                                onChange={(e) => updateReceivedQuality(idx, 'fat', e.target.value)}
                                style={{ width: 45, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                              />
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <span style={{ fontWeight: 600, color: '#334155', minWidth: 42 }}>SNF%</span>
                              <input
                                type="text"
                                value={row.snf}
                                onChange={(e) => updateReceivedQuality(idx, 'snf', e.target.value)}
                                style={{ width: 45, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                              />
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <span style={{ fontWeight: 600, color: '#334155', minWidth: 35 }}>CLR</span>
                              <input
                                type="text"
                                value={row.clr}
                                onChange={(e) => updateReceivedQuality(idx, 'clr', e.target.value)}
                                style={{ width: 45, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                              />
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <span style={{ fontWeight: 600, color: '#334155', minWidth: 55 }}>Acidity%</span>
                              <input
                                type="text"
                                value={row.acidity}
                                onChange={(e) => updateReceivedQuality(idx, 'acidity', e.target.value)}
                                style={{ width: 40, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                              />
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <span style={{ fontWeight: 600, color: '#334155', minWidth: 40 }}>Temp</span>
                              <input
                                type="text"
                                value={row.temp}
                                onChange={(e) => updateReceivedQuality(idx, 'temp', e.target.value)}
                                style={{ width: 40, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                              />
                              <span style={{ color: '#64748b' }}>°C</span>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', fontSize: '0.85rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <span style={{ fontWeight: 600, color: '#334155', minWidth: 42 }}>Seal</span>
                              <input
                                type="text"
                                value={row.seal}
                                onChange={(e) => updateReceivedQuality(idx, 'seal', e.target.value)}
                                style={{ width: 70, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                              />
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <span style={{ fontWeight: 600, color: '#334155', minWidth: 45 }}>MBRT</span>
                              <input
                                type="text"
                                value={row.mbrt}
                                onChange={(e) => updateReceivedQuality(idx, 'mbrt', e.target.value)}
                                style={{ width: 45, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                              />
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <span style={{ fontWeight: 600, color: '#334155', minWidth: 45 }}>S.Time</span>
                              <input
                                type="text"
                                value={row.sTime}
                                onChange={(e) => updateReceivedQuality(idx, 'sTime', e.target.value)}
                                style={{ width: 55, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                              />
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <span style={{ fontWeight: 600, color: '#334155', minWidth: 40 }}>Sp. Gr.</span>
                              <input
                                type="text"
                                value={row.spGr}
                                onChange={(e) => updateReceivedQuality(idx, 'spGr', e.target.value)}
                                style={{ width: 50, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                              />
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <span style={{ fontWeight: 600, color: '#334155', minWidth: 35 }}>COB</span>
                              <select
                                value={row.cob}
                                onChange={(e) => updateReceivedQuality(idx, 'cob', e.target.value as any)}
                                style={{ padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2, backgroundColor: '#ffffff' }}
                              >
                                <option value="Negative">Negative</option>
                                <option value="Positive">Positive</option>
                              </select>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <span style={{ fontWeight: 600, color: '#334155', minWidth: 65 }}>Milk Type</span>
                              <input
                                type="text"
                                value={row.milkType}
                                onChange={(e) => updateReceivedQuality(idx, 'milkType', e.target.value)}
                                style={{ width: 90, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '1.5rem', paddingTop: '0.75rem', borderTop: '1px solid #e2e8f0' }}>
                  <button
                    type="button"
                    onClick={() => setShowUnloadModal(false)}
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
