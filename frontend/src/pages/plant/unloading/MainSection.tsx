import { WeighmentSlipButton } from '../../../components/WeighmentSlipButton';
import { formatLitres } from '../../../lib/format';
import type { UnloadingBayState } from './useUnloadingBay';

/** The UnloadingBay list — markup moved as it was; all state and handlers come from useUnloadingBay. */
export function MainSection({ s }: { s: UnloadingBayState }) {
  const { isAdmin, selectedTankerId, searchQuery, setSearchQuery, unloadViewMode, setUnloadViewMode, openUnloadModal, filteredUnloadWaiters, filteredUnloadCompleted } = s;
  return (
    <>
      <div
        className="card card-body" style={{ minHeight: '350px' }}
      >
        {/* Card Header & Title */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#1e293b' }}>
              Today's Unloading Bay Reception Register ({unloadViewMode === 'waiting' ? filteredUnloadWaiters.length : filteredUnloadCompleted.length} Vehicles)
            </h3>
          </div>
          <div style={{ display: 'inline-flex', background: 'var(--border)', borderRadius: '8px', padding: '3px', gap: '3px' }}>
            <button
              type="button"
              onClick={() => setUnloadViewMode('waiting')}
              style={{
                padding: '6px 14px',
                borderRadius: '6px',
                border: 'none',
                background: unloadViewMode === 'waiting' ? 'var(--white)' : 'transparent',
                color: unloadViewMode === 'waiting' ? 'var(--primary-dark)' : 'var(--text-muted)',
                fontWeight: unloadViewMode === 'waiting' ? 700 : 500,
                fontSize: '0.825rem',
                cursor: 'pointer',
                boxShadow: unloadViewMode === 'waiting' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
              }}
            >
              Ready for Unloading ({filteredUnloadWaiters.length})
            </button>
            <button
              type="button"
              onClick={() => setUnloadViewMode('completed')}
              style={{
                padding: '6px 14px',
                borderRadius: '6px',
                border: 'none',
                background: unloadViewMode === 'completed' ? 'var(--white)' : 'transparent',
                color: unloadViewMode === 'completed' ? 'var(--primary-dark)' : 'var(--text-muted)',
                fontWeight: unloadViewMode === 'completed' ? 700 : 500,
                fontSize: '0.825rem',
                cursor: 'pointer',
                boxShadow: unloadViewMode === 'completed' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
              }}
            >
              Completed / Modify Data ({filteredUnloadCompleted.length})
            </button>
          </div>
        </div>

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

        {/* VEHICLE SHEET: Vehicles Waiting for Unloading (QC Completed) */}
        {unloadViewMode === 'completed' ? (
          filteredUnloadCompleted.length === 0 ? (
            <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
              
              <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '1.1rem' }}>
                No completed milk unloading records found
              </div>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                    <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                    <th style={{ padding: '10px 12px' }}>DC # / DC NO</th>
                    <th style={{ padding: '10px 12px' }}>SOURCE CC / BMC</th>
                    <th style={{ padding: '10px 12px' }}>UNLOADED SILO</th>
                    <th style={{ padding: '10px 12px' }}>UNLOADED LITRES (L)</th>
                    <th style={{ padding: '10px 12px' }}>OPERATOR &amp; LINE</th>
                    {isAdmin && <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTION</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredUnloadCompleted.map((t) => {
                    const dc = t.dc_number || t.stage_data?.dc_number || '—';
                    const uData = t.stage_data?.unloaded || {};
                    const silo = uData.unloaded_to_silo || uData.silo_or_bay || 'SILO-01';
                    const litres = uData.unloaded_litres ?? t.received_litres ?? t.quantity_dispatched ?? 0;
                    const op = uData.unload_operator_name || '—';
                    const line = uData.line_number || 'Line 1';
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
                          <span style={{ backgroundColor: '#e0f2fe', color: '#0369a1', padding: '2px 8px', borderRadius: 4, fontWeight: 700, fontSize: '0.8rem' }}>
                            {silo}
                          </span>
                        </td>
                        <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0f172a' }}>
                          {formatLitres(litres)}
                        </td>
                        <td style={{ padding: '10px 12px', color: '#475569' }}>{op} · {line}</td>
                        {isAdmin && (
                          <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                            <button
                              type="button"
                              onClick={() => openUnloadModal(t, true)}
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
        ) : filteredUnloadWaiters.length === 0 ? (
          <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
            
            <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '1.1rem' }}>
              No vehicles currently waiting for Milk Unloading
            </div>
            <p style={{ fontSize: '0.85rem', margin: '0.4rem 0' }}>
              Condition: Only vehicles for which QC has been completed and accepted will appear in this sheet.
            </p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                  <th style={{ padding: '10px 12px' }}>VEHICLE / TANKER NO</th>
                  <th style={{ padding: '10px 12px' }}>DC # / DC NO</th>
                  <th style={{ padding: '10px 12px' }}>SOURCE CC / BMC</th>
                  <th style={{ padding: '10px 12px' }}>DRIVER NAME</th>
                  <th style={{ padding: '10px 12px' }}>DISPATCHED (L)</th>
                  <th style={{ padding: '10px 12px' }}>GROSS WEIGHT (KG)</th>
                  <th style={{ padding: '10px 12px' }}>QC STATUS</th>
                  <th style={{ padding: '10px 12px', textAlign: 'right' }}>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {filteredUnloadWaiters.map((t) => {
                  const dc = t.dc_number || t.stage_data?.dc_number || '—';
                  const grossKg = t.stage_data?.gross_weight?.gross_weight_kg || t.gross_weight_kg || '—';
                  return (
                    <tr
                      key={t.id}
                      onClick={() => openUnloadModal(t)}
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
                      <td style={{ padding: '10px 12px', color: '#0f172a' }}>
                        {grossKg !== '—' ? `${Number(grossKg).toLocaleString('en-IN')} kg` : '—'}
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <span style={{ backgroundColor: '#dcfce7', color: '#166534', padding: '2px 8px', borderRadius: 4, fontWeight: 700, fontSize: '0.78rem' }}>
                          ✓ Accepted
                        </span>
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openUnloadModal(t);
                          }}
                          className="btn btn-primary btn-sm"
                          style={{ fontWeight: 700, padding: '4px 12px' }}
                        >
                          Unload Tanker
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
    </>
  );
}
