import { formatLitres } from '../../../lib/format';
import type { UnloadingBayState } from './useUnloadingBay';

/** One step of the UnloadingBay screen — markup moved as it was; all state and handlers come from useUnloadingBay. */
export function DcModal({ s }: { s: UnloadingBayState }) {
  const { showDcModal, setShowDcModal, vehicleNo, receivedFromList, dcNumber, activeTanker } = s;
  return (
    <>
      {showDcModal && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1200,
            padding: '1rem',
          }}
          onClick={() => setShowDcModal(false)}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: 8,
              width: '100%',
              maxWidth: 500,
              boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                backgroundColor: 'var(--primary)',
                color: '#ffffff',
                padding: '0.75rem 1rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontWeight: 700,
              }}
            >
              <span>Delivery Challan (DC) Details</span>
              <button
                type="button"
                onClick={() => setShowDcModal(false)}
                style={{ background: 'none', border: 'none', color: '#ffffff', fontSize: '1.1rem', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>
            <div style={{ padding: '1rem', fontSize: '0.88rem' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody>
                  <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '6px', fontWeight: 600, color: '#475569' }}>DC Number:</td>
                    <td style={{ padding: '6px', fontWeight: 700, color: 'var(--primary-dark)' }}>#{dcNumber}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '6px', fontWeight: 600, color: '#475569' }}>Vehicle Number:</td>
                    <td style={{ padding: '6px', fontWeight: 700 }}>{vehicleNo}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '6px', fontWeight: 600, color: '#475569' }}>Source BMC:</td>
                    <td style={{ padding: '6px' }}>{receivedFromList.join(', ')}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '6px', fontWeight: 600, color: '#475569' }}>Dispatch Date:</td>
                    <td style={{ padding: '6px' }}>{activeTanker?.date || 'Today'}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '6px', fontWeight: 600, color: '#475569' }}>Dispatched Qty:</td>
                    <td style={{ padding: '6px', fontWeight: 700 }}>{formatLitres(activeTanker?.quantity_dispatched || 0)}</td>
                  </tr>
                </tbody>
              </table>

              <div style={{ marginTop: '1rem', textAlign: 'right' }}>
                <button
                  type="button"
                  onClick={() => setShowDcModal(false)}
                  className="btn btn-primary"
                  style={{ fontSize: '0.85rem', padding: '4px 14px' }}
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
