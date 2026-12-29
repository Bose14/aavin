import { WeighmentSlipButton } from '../../../components/WeighmentSlipButton';
import { formatLitres, formatTime12 } from '../../../lib/format';
import type { QCLabState } from './useQCLab';

/** The QCLab list — markup moved as it was; all state and handlers come from useQCLab. */
export function MainSection({ s }: { s: QCLabState }) {
  const { selectedTankerId, searchQuery, setSearchQuery, qcSubTab, qcViewMode, setQcViewMode, printingPass, isAdmin, gatePassWaiters, issuedGatePasses, openQcModal, openCipModal, openGatePassModal, handlePrintGatePass, filteredQcWaiters, filteredCipWaiters, filteredGatePassWaiters, filteredIssuedGatePasses, filteredQcCompleted, filteredCipCompleted, currentQcWaitersCount, currentQcCompletedCount } = s;
  return (
    <>
      <div
        className="card card-body" style={{ minHeight: '350px' }}
      >
        {/* Search & Filter Toolbar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '10px' }}>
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

        {/* Card Header & Title */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#1e293b' }}>
              {qcSubTab === 'gate-pass'
                ? `Today's Gate Pass Register (${gatePassWaiters.length} Awaiting / ${issuedGatePasses.length} Issued)`
                : qcSubTab === 'cip'
                ? `Today's CIP Sanitization Register (${qcViewMode === 'waiting' ? currentQcWaitersCount : currentQcCompletedCount} Vehicles)`
                : `Today's QC Laboratory Register (${qcViewMode === 'waiting' ? currentQcWaitersCount : currentQcCompletedCount} Vehicles)`}
            </h3>
          </div>
          {qcSubTab !== 'gate-pass' && (
            <div style={{ display: 'inline-flex', background: 'var(--border)', borderRadius: '8px', padding: '3px', gap: '3px' }}>
              <button
                type="button"
                onClick={() => setQcViewMode('waiting')}
                style={{
                  padding: '6px 14px',
                  borderRadius: '6px',
                  border: 'none',
                  background: qcViewMode === 'waiting' ? 'var(--white)' : 'transparent',
                  color: qcViewMode === 'waiting' ? 'var(--primary-dark)' : 'var(--text-muted)',
                  fontWeight: qcViewMode === 'waiting' ? 700 : 500,
                  fontSize: '0.825rem',
                  cursor: 'pointer',
                  boxShadow: qcViewMode === 'waiting' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                }}
              >
                Waiting Queue ({currentQcWaitersCount})
              </button>
              <button
                type="button"
                onClick={() => setQcViewMode('completed')}
                style={{
                  padding: '6px 14px',
                  borderRadius: '6px',
                  border: 'none',
                  background: qcViewMode === 'completed' ? 'var(--white)' : 'transparent',
                  color: qcViewMode === 'completed' ? 'var(--primary-dark)' : 'var(--text-muted)',
                  fontWeight: qcViewMode === 'completed' ? 700 : 500,
                  fontSize: '0.825rem',
                  cursor: 'pointer',
                  boxShadow: qcViewMode === 'completed' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                }}
              >
                Completed / Modify Data ({currentQcCompletedCount})
              </button>
            </div>
          )}
        </div>

        {/* SHEET 1: Vehicles Waiting for QC (Gross Weight Completed) */}
        {qcSubTab === 'qc' && (
          <div>
            {qcViewMode === 'completed' ? (
              filteredQcCompleted.length === 0 ? (
                <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
                  
                  <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '1.1rem' }}>
                    No completed QC inspection records found
                  </div>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                        <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                        <th style={{ padding: '10px 12px' }}>DC # / DC NO</th>
                        <th style={{ padding: '10px 12px' }}>RECEIVED FROM (BMC)</th>
                        <th style={{ padding: '10px 12px' }}>QC STATUS</th>
                        <th style={{ padding: '10px 12px' }}>FAT %</th>
                        <th style={{ padding: '10px 12px' }}>SNF %</th>
                        <th style={{ padding: '10px 12px' }}>INSPECTION TIME</th>
                        {isAdmin && <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTION</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredQcCompleted.map((t) => {
                        const dc = t.dc_number || t.stage_data?.dc_number || '—';
                        const qcData = t.stage_data?.qc_completed || {};
                        const isRej = t.journey?.isQcRejected || t.qc_status === 'rejected' || qcData.qc_status === 'rejected';
                        const fat = qcData.received_fat_pct ?? t.received_fat_pct ?? '—';
                        const snf = qcData.received_snf_pct ?? t.received_snf_pct ?? '—';
                        const qcT = qcData.qc_time ? `${qcData.qc_date || ''} ${qcData.qc_time}` : (t.created_at ? formatTime12(t.created_at) : '—');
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
                            <td style={{ padding: '10px 12px' }}>
                              <span style={{ backgroundColor: isRej ? '#fee2e2' : '#dcfce7', color: isRej ? '#991b1b' : '#166534', padding: '2px 8px', borderRadius: 4, fontWeight: 700, fontSize: '0.75rem' }}>
                                {isRej ? 'REJECTED' : 'ACCEPTED'}
                              </span>
                            </td>
                            <td style={{ padding: '10px 12px', fontWeight: 600, color: '#0f172a' }}>{fat !== '—' ? `${Number(fat).toFixed(2)}%` : '—'}</td>
                            <td style={{ padding: '10px 12px', fontWeight: 600, color: '#0f172a' }}>{snf !== '—' ? `${Number(snf).toFixed(2)}%` : '—'}</td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>{qcT}</td>
                            {isAdmin && (
                              <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                                <button
                                  type="button"
                                  onClick={() => openQcModal(t, true)}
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
            ) : filteredQcWaiters.length === 0 ? (
              <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
                
                <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '1.1rem' }}>
                  No vehicles currently waiting for QC Inspection
                </div>
                <p style={{ fontSize: '0.85rem', margin: '0.4rem 0' }}>
                  Condition: Only vehicles for which Gross Weight has been completed will appear in this sheet.
                </p>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                      <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                      <th style={{ padding: '10px 12px' }}>DC # / DC NO</th>
                      <th style={{ padding: '10px 12px' }}>RECEIVED FROM (BMC)</th>
                      <th style={{ padding: '10px 12px' }}>DRIVER NAME</th>
                      <th style={{ padding: '10px 12px' }}>GROSS WEIGHT (KG)</th>
                      <th style={{ padding: '10px 12px' }}>DISPATCHED (L)</th>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredQcWaiters.map((t) => {
                      const dc = t.dc_number || t.stage_data?.dc_number || '—';
                      const grossKg = t.stage_data?.gross_weight?.gross_weight_kg || t.gross_weight_kg || '—';
                      return (
                        <tr
                          key={t.id}
                          onClick={() => openQcModal(t)}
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
                            {grossKg !== '—' ? `${Number(grossKg).toLocaleString('en-IN')} kg` : '—'}
                          </td>
                          <td style={{ padding: '10px 12px', color: '#0f172a' }}>
                            {formatLitres(t.quantity_dispatched)}
                          </td>
                          <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openQcModal(t);
                              }}
                              className="btn btn-primary btn-sm"
                              style={{ fontWeight: 700, padding: '4px 12px' }}
                            >
                              Conduct QC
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

        {/* SHEET 2: Vehicles Waiting for CIP (Unloading Completed) */}
        {qcSubTab === 'cip' && (
          <div>
            {qcViewMode === 'completed' ? (
              filteredCipCompleted.length === 0 ? (
                <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
                  
                  <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '1.1rem' }}>
                    No completed CIP sanitization records found
                  </div>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                        <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                        <th style={{ padding: '10px 12px' }}>DC # / DC NO</th>
                        <th style={{ padding: '10px 12px' }}>RECEIVED FROM (BMC)</th>
                        <th style={{ padding: '10px 12px' }}>WASH STATUS</th>
                        <th style={{ padding: '10px 12px' }}>WASH TEMP</th>
                        <th style={{ padding: '10px 12px' }}>WASH BAY & OPERATOR</th>
                        {isAdmin && <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTION</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCipCompleted.map((t) => {
                        const dc = t.dc_number || t.stage_data?.dc_number || '—';
                        const cip = t.stage_data?.cip_completed || {};
                        const status = cip.qc_inspection || (cip.cip_status === 'pass' ? 'SATISFIED' : 'UNSATISFIED');
                        const isSatisfied = status === 'SATISFIED' || cip.cip_status === 'pass';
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
                            <td style={{ padding: '10px 12px' }}>
                              <span style={{ backgroundColor: isSatisfied ? '#dcfce7' : '#fee2e2', color: isSatisfied ? '#166534' : '#991b1b', padding: '2px 8px', borderRadius: 4, fontWeight: 700, fontSize: '0.75rem' }}>
                                {isSatisfied ? 'SATISFIED' : 'UNSATISFIED'}
                              </span>
                            </td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>{cip.wash_temperature ? `${cip.wash_temperature}°C` : '—'}</td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>
                              {cip.wash_bay_number || 'Bay 1'}{cip.operator_name ? ` · ${cip.operator_name}` : ''}
                            </td>
                            {isAdmin && (
                              <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                                <button
                                  type="button"
                                  onClick={() => openCipModal(t, true)}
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
            ) : filteredCipWaiters.length === 0 ? (
              <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
                
                <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '1.1rem' }}>
                  No vehicles currently waiting for CIP Sanitization
                </div>
                <p style={{ fontSize: '0.85rem', margin: '0.4rem 0' }}>
                  Condition: Only vehicles that have finished unloading will appear in this sheet.
                </p>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                      <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                      <th style={{ padding: '10px 12px' }}>DC # / DC NO</th>
                      <th style={{ padding: '10px 12px' }}>RECEIVED FROM (BMC)</th>
                      <th style={{ padding: '10px 12px' }}>UNLOADED (L)</th>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCipWaiters.map((t) => {
                      const dc = t.dc_number || t.stage_data?.dc_number || '—';
                      const unloadedL = t.stage_data?.unloaded?.unloaded_litres || t.unloaded_litres || '—';
                      return (
                        <tr
                          key={t.id}
                          onClick={() => openCipModal(t)}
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
                            {unloadedL !== '—' ? `${Number(unloadedL).toLocaleString('en-IN')} L` : '—'}
                          </td>
                          <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openCipModal(t);
                              }}
                              className="btn btn-primary btn-sm"
                              style={{ fontWeight: 700, padding: '4px 12px' }}
                            >
                              CIP Inspection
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

        {/* SHEET 3: Gate Pass (After CIP Completed) */}
        {qcSubTab === 'gate-pass' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
            {/* Section A: Vehicles Waiting for Gate Pass */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
                <div>
                  <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>
                    Vehicles Awaiting Gate Pass ({filteredGatePassWaiters.length})
                  </h4>
                  <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: '#64748b' }}>
                    Condition: Tankers that passed CIP inspection and require an authentic Gate Pass before exiting through the gate.
                  </p>
                </div>
              </div>

              {filteredGatePassWaiters.length === 0 ? (
                <div style={{ padding: '2rem 1rem', textAlign: 'center', color: '#64748b', background: '#f8fafc', borderRadius: 6, border: '1px dashed #cbd5e1' }}>
                  <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '0.95rem' }}>
                    No vehicles currently waiting for Gate Pass
                  </div>
                  <p style={{ fontSize: '0.8rem', margin: '0.25rem 0' }}>
                    Vehicles will automatically appear here once CIP Sanitization is completed with SATISFIED status.
                  </p>
                </div>
              ) : (
                <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 6 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                        <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                        <th style={{ padding: '10px 12px' }}>DC # / DC NO</th>
                        <th style={{ padding: '10px 12px' }}>RECEIVED FROM (BMC)</th>
                        <th style={{ padding: '10px 12px' }}>DRIVER NAME</th>
                        <th style={{ padding: '10px 12px' }}>CIP STATUS</th>
                        <th style={{ padding: '10px 12px' }}>CIP TIME</th>
                        <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTION</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredGatePassWaiters.map((t) => {
                        const dc = t.dc_number || t.stage_data?.dc_number || '—';
                        const cipTimeStr = t.stage_data?.cip_completed?.cip_time || t.stage_data?.cip_completed?.cip_date || 'Completed';
                        return (
                          <tr
                            key={t.id}
                            onClick={() => openGatePassModal(t)}
                            style={{
                              borderBottom: '1px solid #f1f5f9',
                              cursor: 'pointer',
                              backgroundColor: selectedTankerId === t.id ? '#fefce8' : '#ffffff',
                              transition: 'background-color 0.15s ease',
                            }}
                            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#fefce8')}
                            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = selectedTankerId === t.id ? '#fefce8' : '#ffffff')}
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
                            <td style={{ padding: '10px 12px' }}>
                              <span style={{ backgroundColor: '#dcfce7', color: '#15803d', border: '1px solid #86efac', padding: '2px 8px', borderRadius: 4, fontWeight: 700, fontSize: '11px' }}>
                                ✓ CIP PASSED
                              </span>
                            </td>
                            <td style={{ padding: '10px 12px', color: '#64748b', fontSize: '12px' }}>
                              {cipTimeStr}
                            </td>
                            <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openGatePassModal(t);
                                }}
                                className="btn btn-primary btn-sm"
                                style={{ fontWeight: 700, padding: '4px 12px' }}
                              >
                                Issue Gate Pass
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

            {/* Section B: Issued Gate Passes Register */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
                <div>
                  <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>
                    Issued Gate Passes Register ({filteredIssuedGatePasses.length})
                  </h4>
                  <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: '#64748b' }}>
                    Official Gate Pass vouchers stored for tankers. Click "Print" to print the gate pass.
                  </p>
                </div>
              </div>

              {filteredIssuedGatePasses.length === 0 ? (
                <div style={{ padding: '2rem 1rem', textAlign: 'center', color: '#64748b', background: '#f8fafc', borderRadius: 6, border: '1px dashed #cbd5e1' }}>
                  
                  <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '0.95rem' }}>
                    No Gate Passes issued yet
                  </div>
                  <p style={{ fontSize: '0.8rem', margin: '0.25rem 0' }}>
                    Once you issue a Gate Pass for a vehicle above, it will be catalogued in this register.
                  </p>
                </div>
              ) : (
                <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 6 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                        <th style={{ padding: '10px 12px' }}>GATE PASS №</th>
                        <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                        <th style={{ padding: '10px 12px' }}>ISSUED TO (DRIVER)</th>
                        <th style={{ padding: '10px 12px' }}>PURPOSE</th>
                        <th style={{ padding: '10px 12px' }}>ISSUED BY</th>
                        <th style={{ padding: '10px 12px' }}>DATE & TIME</th>
                        <th style={{ padding: '10px 12px' }}>EXIT STATUS</th>
                        <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTIONS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredIssuedGatePasses.map((t) => {
                        const gp = t.gate_pass || t.stage_data?.gate_pass || {};
                        const gpNo = gp.gate_pass_no || t.gate_pass_no || '000001';
                        const driver = gp.to_whom_issued || t.driver_name || '—';
                        const purpose = gp.purpose || 'BMC ROUTE';
                        const isExited = t.journey?.tripStatus === 'exited' || t.stage_data?.vehicle_exit != null;

                        return (
                          <tr
                            key={t.id}
                            style={{
                              borderBottom: '1px solid #f1f5f9',
                              backgroundColor: '#ffffff',
                            }}
                          >
                            <td style={{ padding: '10px 12px' }}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '2px',
                                  border: '1.5px solid #991b1b',
                                  backgroundColor: '#fffbeb',
                                  color: '#991b1b',
                                  fontFamily: 'monospace',
                                  fontWeight: 800,
                                  fontSize: '12px',
                                  padding: '2px 8px',
                                  borderRadius: 4,
                                }}
                              >
                                № {gpNo}
                              </span>
                            </td>
                            <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap' }}>
                              <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', display: 'inline-block', minWidth: 120, padding: '2px 8px', borderRadius: 3 }}>
                                {t.tanker_number}
                              </span>
                              <WeighmentSlipButton kind="tanker" id={t.id} slipNo={t.weighment_slip_no} />
                            </td>
                            <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--primary-dark)' }}>
                              {driver}
                            </td>
                            <td style={{ padding: '10px 12px', color: '#334155' }}>
                              {purpose}
                            </td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>
                              <span style={{ backgroundColor: '#f1f5f9', padding: '2px 6px', borderRadius: 3, fontSize: '11px', fontWeight: 700 }}>
                                {gp.issued_by || 'Lab'}
                              </span>
                            </td>
                            <td style={{ padding: '10px 12px', color: '#64748b', fontSize: '12px' }}>
                              {gp.date || '—'} {gp.time || ''}
                            </td>
                            <td style={{ padding: '10px 12px' }}>
                              {isExited ? (
                                <span style={{ backgroundColor: '#f1f5f9', color: '#475569', padding: '2px 8px', borderRadius: 4, fontSize: '11px', fontWeight: 700 }}>
                                  EXITED
                                </span>
                              ) : (
                                <span style={{ backgroundColor: '#dcfce7', color: '#166534', border: '1px solid #86efac', padding: '2px 8px', borderRadius: 4, fontSize: '11px', fontWeight: 700 }}>
                                  READY FOR EXIT
                                </span>
                              )}
                            </td>
                            <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                              <div style={{ display: 'inline-flex', gap: '6px' }}>
                                <button
                                  type="button"
                                  onClick={() => handlePrintGatePass(t.id, t.tanker_number)}
                                  disabled={printingPass}
                                  className="btn btn-sm"
                                  style={{
                                    backgroundColor: '#fef08a',
                                    border: '1px solid #ca8a04',
                                    color: '#854d0e',
                                    fontWeight: 700,
                                    padding: '3px 10px',
                                    borderRadius: 4,
                                    fontSize: '12px',
                                    cursor: printingPass ? 'not-allowed' : 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                  }}
                                  title="Print gate pass"
                                >
                                  Print
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openGatePassModal(t)}
                                  className="btn btn-sm"
                                  style={{
                                    backgroundColor: '#f1f5f9',
                                    border: '1px solid #cbd5e1',
                                    color: '#334155',
                                    fontWeight: 600,
                                    padding: '3px 10px',
                                    borderRadius: 4,
                                    fontSize: '12px',
                                    cursor: 'pointer',
                                  }}
                                  title="View or modify Gate Pass voucher"
                                >
                                  View
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
