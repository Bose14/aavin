import { cellName } from '../../../lib/tankerCells';
import type { GateOperationsState } from './useGateOperations';

/** One step of the GateOperations screen — markup moved as it was; all state and handlers come from useGateOperations. */
export function GrossReportModal({ s }: { s: GateOperationsState }) {
  const { profile, showGrossReportModal, setShowGrossReportModal, grossVehicleNo, grossDcNo, numberOfCells, grossDate, grossEntryTime, grossEntryAmPm, grossWeightKg, grossQualityRows, activeTanker } = s;
  return (
    <>
      {showGrossReportModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: 680, padding: '1.5rem', background: '#ffffff', borderRadius: 8, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #047857', paddingBottom: '0.75rem', marginBottom: '1rem' }}>
              <div>
                <h3 style={{ margin: 0, color: '#065f46', fontSize: '1.2rem', fontWeight: 800 }}>
                  AAVIN DAIRY PLANT — WEIGHBRIDGE CERTIFICATE
                </h3>
                <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
                  Namakkal District Co-operative Milk Producers' Union Ltd.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGrossReportModal(false)}
                style={{ background: 'none', border: 'none', fontSize: '1.25rem', cursor: 'pointer', color: '#64748b' }}
              >
                ✕
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem', fontSize: '0.85rem', marginBottom: '1rem' }}>
              <div><strong>Vehicle No:</strong> {grossVehicleNo || activeTanker?.tanker_number || '—'}</div>
              <div><strong>DC Number:</strong> #{grossDcNo || activeTanker?.dc_number || '—'}</div>
              <div><strong>Route:</strong> {activeTanker?.route_name || '—'}</div>
              <div><strong>Destination:</strong> {activeTanker?.destination_name || '—'}</div>
              <div><strong>Weighment Date:</strong> {grossDate}</div>
              <div><strong>Entry Time:</strong> {grossEntryTime} {grossEntryAmPm}</div>
              <div><strong>Contractor / Supplier:</strong> {activeTanker?.contractor_name || activeTanker?.bmcs?.name || 'Aavin Transport'}</div>
              <div><strong>Number of Cells:</strong> {numberOfCells} Cells</div>
            </div>

            <div style={{ background: '#ecfdf5', border: '2px solid #059669', padding: '0.85rem', borderRadius: 6, textAlign: 'center', marginBottom: '1.25rem' }}>
              <span style={{ fontSize: '0.78rem', color: '#065f46', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Certified Loaded Gross Weight
              </span>
              <div style={{ fontSize: '1.8rem', fontWeight: 800, color: '#047857', marginTop: 2 }}>
                {grossWeightKg ? `${Number(grossWeightKg).toLocaleString('en-IN')} kg` : '—'}
              </div>
            </div>

            <h5 style={{ margin: '0 0 0.5rem 0', fontSize: '0.88rem', fontWeight: 700, color: '#1e293b' }}>
              Dispatch Quality Breakdown
            </h5>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', marginBottom: '1.25rem' }}>
              <thead>
                <tr style={{ background: '#f1f5f9', borderBottom: '1px solid #cbd5e1', textAlign: 'left' }}>
                  <th style={{ padding: '6px 8px' }}>Cell</th>
                  <th style={{ padding: '6px 8px' }}>CC / BMC</th>
                  <th style={{ padding: '6px 8px' }}>Fat %</th>
                  <th style={{ padding: '6px 8px' }}>SNF %</th>
                  <th style={{ padding: '6px 8px' }}>Temp</th>
                  <th style={{ padding: '6px 8px' }}>Qty (L)</th>
                  <th style={{ padding: '6px 8px' }}>DC No</th>
                </tr>
              </thead>
              <tbody>
                {grossQualityRows.map((r, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '6px 8px', fontWeight: 700 }}>{cellName(r.cell)}</td>
                    <td style={{ padding: '6px 8px' }}>{r.bmc}</td>
                    <td style={{ padding: '6px 8px' }}>{r.fat}</td>
                    <td style={{ padding: '6px 8px' }}>{r.snf}</td>
                    <td style={{ padding: '6px 8px' }}>{r.temp}°C</td>
                    <td style={{ padding: '6px 8px' }}>{r.qty}</td>
                    <td style={{ padding: '6px 8px' }}>{r.dcNo}</td>
                  </tr>
                ))}
              </tbody>
            </table>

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
                  onClick={() => setShowGrossReportModal(false)}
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
