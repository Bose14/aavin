import type { QCLabState } from './useQCLab';

/** One step of the QCLab screen — markup moved as it was; all state and handlers come from useQCLab. */
export function RejectModal({ s }: { s: QCLabState }) {
  const { submitting, showRejectModal, setShowRejectModal, rejectionReason, setRejectionReason, activeTanker, handleConfirmRejection, quickRejectionReasons } = s;
  return (
    <>
      {showRejectModal && activeTanker && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: 500, padding: '1.5rem', background: '#ffffff', borderRadius: 8 }}>
            <h3 style={{ color: '#dc2626', margin: '0 0 0.5rem 0', fontSize: '1.15rem' }}>
              Confirm Tanker Milk Rejection
            </h3>
            <p style={{ fontSize: '0.88rem', color: '#475569', marginBottom: '1rem' }}>
              Are you sure you want to REJECT Tanker <strong>{activeTanker.tanker_number}</strong>? This tanker will be blocked from unloading bay and rerouted directly to weighbridge for Tare weighing and departure. Destination: <strong>{activeTanker.destination_name || '—'}</strong>.
            </p>

            <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.4rem', color: '#1e293b' }}>
              Rejection Reason <span style={{ color: '#dc2626' }}>*</span>
            </label>
            <textarea
              required
              rows={3}
              placeholder="Specify the lab test failure, off-flavor, high temperature, or adulteration reason..."
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              style={{ width: '100%', padding: '0.5rem', border: '1px solid #f87171', borderRadius: 4, fontSize: '0.85rem' }}
            />

            <div style={{ marginTop: '0.5rem', display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
              {quickRejectionReasons.map((r, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setRejectionReason(r)}
                  style={{
                    fontSize: '0.72rem',
                    padding: '2px 8px',
                    borderRadius: 4,
                    border: '1px solid #cbd5e1',
                    background: '#f8fafc',
                    cursor: 'pointer',
                  }}
                >
                  {r}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1.25rem' }}>
              <button type="button" onClick={() => setShowRejectModal(false)} className="btn btn-secondary">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRejection()}
                disabled={submitting}
                className="btn btn-danger"
                style={{ backgroundColor: '#dc2626', borderColor: '#b91c1c' }}
              >
                {submitting ? 'Rejecting…' : 'Confirm Rejection'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
