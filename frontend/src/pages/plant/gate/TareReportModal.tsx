import { getSourceBmcList } from './useGateOperations';
import type { GateOperationsState } from './useGateOperations';

/** One step of the GateOperations screen — markup moved as it was; all state and handlers come from useGateOperations. */
export function TareReportModal({ s }: { s: GateOperationsState }) {
  const { profile, grossWeightKg, tareVehicleNo, tareDcNo, tareDispatchWeightKg, tareDate, tareTime, tareAmPm, tareWeightKg, showTareReportModal, setShowTareReportModal, activeTanker } = s;
  return (
    <>
      {showTareReportModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: 680, padding: '1.5rem', background: '#ffffff', borderRadius: 8, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #047857', paddingBottom: '0.75rem', marginBottom: '1rem' }}>
              <div>
                <h3 style={{ margin: 0, color: '#065f46', fontSize: '1.2rem', fontWeight: 800 }}>
                  AAVIN DAIRY PLANT — TARE WEIGHMENT CERTIFICATE
                </h3>
                <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
                  Namakkal District Co-operative Milk Producers' Union Ltd.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowTareReportModal(false)}
                style={{ background: 'none', border: 'none', fontSize: '1.25rem', cursor: 'pointer', color: '#64748b' }}
              >
                ✕
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem', fontSize: '0.85rem', marginBottom: '1rem' }}>
              <div><strong>Vehicle No:</strong> {tareVehicleNo || activeTanker?.tanker_number || '—'}</div>
              <div><strong>DC Number:</strong> #{tareDcNo || activeTanker?.dc_number || '—'}</div>
              <div><strong>Route:</strong> {activeTanker?.route_name || '—'}</div>
              <div><strong>Destination:</strong> {activeTanker?.destination_name || '—'}</div>
              <div><strong>Tare Date:</strong> {tareDate}</div>
              <div><strong>Tare Time:</strong> {tareTime} {tareAmPm}</div>
              <div><strong>Dispatch Weight:</strong> {tareDispatchWeightKg ? `${Number(tareDispatchWeightKg).toLocaleString('en-IN')} kg` : '—'}</div>
              <div><strong>Gross Weight:</strong> {grossWeightKg ? `${Number(grossWeightKg).toLocaleString('en-IN')} kg` : '—'}</div>
              <div><strong>Tare Weight:</strong> {tareWeightKg ? `${Number(tareWeightKg).toLocaleString('en-IN')} kg` : '—'}</div>
              <div>
                <strong>Net Milk Weight:</strong>{' '}
                <span style={{ fontWeight: 800, color: '#047857' }}>
                  {grossWeightKg && tareWeightKg ? `${(Number(grossWeightKg) - Number(tareWeightKg)).toLocaleString('en-IN')} kg` : '—'}
                </span>
              </div>
            </div>

            <h5 style={{ margin: '0 0 0.5rem 0', fontSize: '0.88rem', fontWeight: 700, color: '#1e293b' }}>
              Source BMC Units
            </h5>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '1.25rem' }}>
              {getSourceBmcList(activeTanker).map((bmc, i) => (
                <div key={i} style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '4px 8px', borderRadius: 3, fontSize: '0.82rem', fontWeight: 700, color: '#1e293b' }}>
                  {bmc}
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px dashed #cbd5e1' }}>
              <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                Weighbridge Operator: <strong>{profile?.full_name || 'Weighbridge Staff'}</strong>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="btn btn-secondary"
                  style={{ fontSize: '0.85rem', padding: '0.4rem 1rem' }}
                >
                  Print Slip
                </button>
                <button
                  type="button"
                  onClick={() => setShowTareReportModal(false)}
                  className="btn btn-primary"
                  style={{ fontSize: '0.85rem', padding: '0.4rem 1rem' }}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
