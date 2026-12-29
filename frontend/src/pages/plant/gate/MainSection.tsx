import { WeighmentSlipButton } from '../../../components/WeighmentSlipButton';
import { useState } from 'react';
import { ConfirmDialog } from '../../../components/UiPrimitives';
import api, { getApiErrorMessage } from '../../../lib/api';
import { formatLitres, formatTime12, slipNumber } from '../../../lib/format';
import type { GateOperationsState } from './useGateOperations';

/** The GateOperations list — markup moved as it was; all state and handlers come from useGateOperations. */
export function MainSection({ s }: { s: GateOperationsState }) {
  const { isAdmin, selectedTankerId, gateSubTab, searchQuery, setSearchQuery, gateViewMode, setGateViewMode, setReceiptForm, openEntryModal, openGrossModal, openTareModal, openExitModal, filteredReceiptWaiters, filteredGrossWaiters, filteredTareWaiters, filteredExitWaiters, filteredReceiptCompleted, filteredGrossCompleted, filteredTareCompleted, filteredExitCompleted, currentWaitersCount, currentCompletedCount, embedded, fetchTankers, setError, setSuccessMsg } = s;
  const [deleting, setDeleting] = useState<any>(null);
  const [removing, setRemoving] = useState(false);
  const removeEntry = async () => {
    setRemoving(true);
    try {
      await api.delete(`/tanker/${deleting.id}`);
      await fetchTankers(true);
      setSuccessMsg(`Tanker entry ${deleting.tanker_number} deleted.`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not delete the tanker entry.'));
    } finally {
      setRemoving(false);
      setDeleting(null);
    }
  };
  const deleteButton = (t: any) => (
    <button type="button" className="btn-secondary btn-sm" style={{ marginLeft: 8, color: '#b91c1c' }} onClick={(e) => { e.stopPropagation(); setDeleting(t); }}>
      Delete
    </button>
  );
  return (
    <>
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
                + BMCs to Metro / Union Dispatch Form
              </button>
            </div>
          )}
        </div>

        {/* Search & Filter Toolbar */}
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '10px 20px' }}>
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
                            <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap' }}>
                              <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', display: 'inline-block', minWidth: 120, padding: '2px 8px', borderRadius: 3 }}>
                                {t.tanker_number}
                              </span>
                              <WeighmentSlipButton kind="tanker" id={t.id} slipNo={t.weighment_slip_no} />
                            </td>
                            <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--primary)' }}>#{dc}</td>
                            <td style={{ padding: '10px 12px', color: '#334155' }}>{t.bmcs?.name || t.source_bmc_name || 'BMC'}</td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>
                              <strong>{vEntry?.driver_name || t.driver_name || '—'}</strong>
                              {(vEntry?.driver_phone || t.driver_phone) ? ` (${vEntry?.driver_phone || t.driver_phone})` : ''}
                            </td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>{vEntry?.seal_number || t.seal_number || '—'}</td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>
                              {vEntry?.entry_time ? `${vEntry.entry_time} ${vEntry.entry_ampm || ''}` : (t.created_at ? formatTime12(t.created_at) : '—')}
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
                                {deleteButton(t)}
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
                  No tankers waiting. Use “+ BMCs to Metro / Union Dispatch Form” when a tanker arrives with its dispatch note.
                </div>
                <p style={{ fontSize: '0.85rem', margin: '0.4rem 0' }}>
                  The dispatch note is typed in once, and the tanker then moves straight on to Gross Weight.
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
                          <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap' }}>
                            <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', display: 'inline-block', minWidth: 120, padding: '2px 8px', borderRadius: 3 }}>
                              {t.tanker_number}
                            </span>
                            <WeighmentSlipButton kind="tanker" id={t.id} slipNo={t.weighment_slip_no} />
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
                            {isAdmin && deleteButton(t)}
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
                        const slip = t.weighment_slip_no ? slipNumber(t.weighment_slip_no) : '—';
                        return (
                          <tr key={t.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap' }}>
                              <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', display: 'inline-block', minWidth: 120, padding: '2px 8px', borderRadius: 3 }}>
                                {t.tanker_number}
                              </span>
                              <WeighmentSlipButton kind="tanker" id={t.id} slipNo={t.weighment_slip_no} />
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
                          <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap' }}>
                            <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', display: 'inline-block', minWidth: 120, padding: '2px 8px', borderRadius: 3 }}>
                              {t.tanker_number}
                            </span>
                            <WeighmentSlipButton kind="tanker" id={t.id} slipNo={t.weighment_slip_no} />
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

        {/* SHEET 3: Tare Weight Entry (CIP Passed or QC Rejected) */}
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
                            <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap' }}>
                              <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', display: 'inline-block', minWidth: 120, padding: '2px 8px', borderRadius: 3 }}>
                                {t.tanker_number}
                              </span>
                              <WeighmentSlipButton kind="tanker" id={t.id} slipNo={t.weighment_slip_no} />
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
                          <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap' }}>
                            <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', display: 'inline-block', minWidth: 120, padding: '2px 8px', borderRadius: 3 }}>
                              {t.tanker_number}
                            </span>
                            <WeighmentSlipButton kind="tanker" id={t.id} slipNo={t.weighment_slip_no} />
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
                            <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap' }}>
                              <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', display: 'inline-block', minWidth: 120, padding: '2px 8px', borderRadius: 3 }}>
                                {t.tanker_number}
                              </span>
                              <WeighmentSlipButton kind="tanker" id={t.id} slipNo={t.weighment_slip_no} />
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
                          <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap' }}>
                            <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', display: 'inline-block', minWidth: 120, padding: '2px 8px', borderRadius: 3 }}>
                              {t.tanker_number}
                            </span>
                            <WeighmentSlipButton kind="tanker" id={t.id} slipNo={t.weighment_slip_no} />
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
      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete this tanker entry?"
        message={deleting ? `Tanker ${deleting.tanker_number}, DC ${deleting.dc_number || '—'}: the dispatch note and everything recorded for this trip (weighment, QC, unloading, CIP, gate pass, acknowledgement) will be permanently deleted. This cannot be undone.` : ''}
        confirmLabel="Delete"
        danger
        loading={removing}
        onConfirm={() => void removeEntry()}
        onCancel={() => setDeleting(null)}
      />
    </>
  );
}
