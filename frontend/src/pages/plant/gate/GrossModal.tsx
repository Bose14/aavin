import { cellName } from '../../../lib/tankerCells';
import { Locked } from '../../../components/Locked';
import { GetWeight } from '../../../components/GetWeight';
import type { GateOperationsState } from './useGateOperations';
import TripDestination from '../../../components/TripDestination';

/** One step of the GateOperations screen — markup moved as it was; all state and handlers come from useGateOperations. */
export function GrossModal({ s }: { s: GateOperationsState }) {
  const { setError, isEditingStage, editReason, setEditReason, showGrossModal, setShowGrossModal, submitting, grossVehicleNo, setGrossVehicleNo, grossReceivedFromList, grossDcNo, setGrossDcNo, numberOfCells, grossDate, setGrossDate, grossEntryTime, setGrossEntryTime, grossEntryAmPm, setGrossEntryAmPm, grossDispatchQty, setGrossDispatchQty, grossWeightKg, setGrossWeightKg, weighbridgeSlip, grossQualityRows, activeTanker, handleRecordStage, updateQualityRow } = s;
  return (
    <>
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
                    <GetWeight onTake={(w) => setGrossWeightKg(String(w))} />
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
                              {cellName(cellKey)}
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
    </>
  );
}
