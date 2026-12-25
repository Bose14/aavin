import aavinLogo from '../../../assets/aavin-logo.png';
import gatePassWatermark from '../../../assets/gatepass-watermark.jpg';
import { GATE_PASS_DEPTS } from './useQCLab';
import type { QCLabState } from './useQCLab';
import TripDestination from '../../../components/TripDestination';

/** One step of the QCLab screen — markup moved as it was; all state and handlers come from useQCLab. */
export function GatePassModal({ s }: { s: QCLabState }) {
  const { submitting, showGatePassModal, setShowGatePassModal, gatePassTanker, gatePassNo, gatePassDate, setGatePassDate, gatePassTime, setGatePassTime, gatePassSlNo, setGatePassSlNo, gatePassItem, setGatePassItem, gatePassQty, setGatePassQty, gatePassPurpose, setGatePassPurpose, gatePassReturnable, setGatePassReturnable, gatePassToWhom, setGatePassToWhom, gatePassIssuedBy, setGatePassIssuedBy, gatePassVehicleNo, setGatePassVehicleNo, gatePassIssuingOfficer, setGatePassIssuingOfficer, gatePassReceivedBy, setGatePassReceivedBy, gatePassSecurity, setGatePassSecurity, printingPass, activeTanker, handleSaveGatePass, handlePrintGatePass } = s;
  return (
    <>
      {showGatePassModal && (gatePassTanker || activeTanker) && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: '1rem',
          }}
          onClick={() => setShowGatePassModal(false)}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              border: '2px solid #0f172a',
              borderRadius: 8,
              width: '100%',
              maxWidth: 780,
              maxHeight: '94vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top Bar with Close button */}
            <div
              style={{
                backgroundColor: '#ffffff',
                color: '#0f172a',
                borderBottom: '1px solid #cbd5e1',
                padding: '0.45rem 1rem',
                fontSize: '0.85rem',
                fontWeight: 700,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>AAVIN GATE PASS VOUCHER — (CIP COMPLETED VEHICLE)</span>
              <button
                type="button"
                onClick={() => setShowGatePassModal(false)}
                style={{ background: 'none', border: 'none', color: '#0f172a', fontSize: '1.2rem', cursor: 'pointer', fontWeight: 800 }}
              >
                ✕
              </button>
            </div>

            <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto', position: 'relative' }}>
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'none',
                  zIndex: 0,
                }}
              >
                <img
                  src={gatePassWatermark}
                  alt=""
                  style={{
                    width: '68%',
                    maxWidth: 480,
                    height: 'auto',
                    opacity: 0.14,
                    mixBlendMode: 'multiply',
                    WebkitMaskImage: 'radial-gradient(ellipse at center, black 55%, transparent 92%)',
                    maskImage: 'radial-gradient(ellipse at center, black 55%, transparent 92%)',
                    objectFit: 'contain',
                  }}
                />
              </div>
              <form
                style={{ position: 'relative', zIndex: 1 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveGatePass();
                }}
              >
                <TripDestination trip={gatePassTanker || activeTanker} />
                {/* 1. Header: Aavin logo, Union title, Gate Pass, Serial Number */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1.5px solid #0f172a', paddingBottom: '0.75rem', marginBottom: '0.75rem', gap: '8px' }}>
                  {/* Left: Aavin Logo */}
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <img
                      src={aavinLogo}
                      alt="AAVIN"
                      style={{
                        height: '44px',
                        width: 'auto',
                        objectFit: 'contain',
                        borderRadius: '4px',
                        display: 'block',
                      }}
                    />
                  </div>

                  {/* Center: Union Title & Gate Pass heading */}
                  <div style={{ textAlign: 'center', flex: 1, padding: '0 8px' }}>
                    <div style={{ fontSize: '0.9rem', fontWeight: 800, color: '#0f172a', lineHeight: 1.25 }}>
                      Namakkal District Co-operative Milk Producers' Union Limited,
                    </div>
                    <div style={{ fontSize: '0.85rem', fontWeight: 800, color: '#1e293b', marginTop: '2px' }}>
                      NAMAKKAL MILK UNION
                    </div>
                    <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#0f172a', textDecoration: 'underline', marginTop: '4px', letterSpacing: '0.05em' }}>
                      GATE PASS
                    </div>
                  </div>

                  {/* Right: Boxed Red Serial Number */}
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '3px' }}>
                      <span style={{ fontSize: '1.2rem', fontWeight: 800, color: '#991b1b', marginRight: '2px' }}>№</span>
                      {gatePassNo.padStart(6, '0').slice(-6).split('').map((digit, i) => (
                        <span
                          key={i}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: '20px',
                            height: '26px',
                            border: '1.5px solid #991b1b',
                            backgroundColor: '#ffffff',
                            color: '#991b1b',
                            fontFamily: 'monospace',
                            fontWeight: 800,
                            fontSize: '14px',
                            borderRadius: '2px',
                          }}
                        >
                          {digit}
                        </span>
                      ))}
                    </div>
                    <div style={{ marginTop: '3px' }}>
                      <span style={{ fontSize: '9px', color: '#991b1b', fontWeight: 700, letterSpacing: '0.4px' }}>
                        AUTO-GENERATED
                      </span>
                    </div>
                  </div>
                </div>

                {/* 2. Date and Time Row */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', fontSize: '0.88rem', fontWeight: 700, color: '#0f172a' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>Time:</span>
                    <input
                      type="text"
                      value={gatePassTime}
                      onChange={(e) => setGatePassTime(e.target.value)}
                      placeholder="e.g. 3.08 PM"
                      style={{
                        backgroundColor: '#ffffff',
                        border: 'none',
                        borderBottom: '1.5px dashed #334155',
                        padding: '2px 6px',
                        fontWeight: 700,
                        fontSize: '0.88rem',
                        width: '100px',
                        color: '#0f172a',
                      }}
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>Date:</span>
                    <input
                      type="text"
                      value={gatePassDate}
                      onChange={(e) => setGatePassDate(e.target.value)}
                      placeholder="e.g. 23.11.26"
                      style={{
                        backgroundColor: '#ffffff',
                        border: 'none',
                        borderBottom: '1.5px dashed #334155',
                        padding: '2px 6px',
                        fontWeight: 700,
                        fontSize: '0.88rem',
                        width: '100px',
                        color: '#0f172a',
                      }}
                    />
                  </div>
                </div>

                {/* 3. 5-Column Grid Table */}
                <div style={{ marginBottom: '1rem', border: '1.5px solid #1e293b', borderRadius: 4, overflow: 'hidden' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#ffffff', borderBottom: '1.5px solid #1e293b', textAlign: 'center', fontWeight: 800, color: '#0f172a' }}>
                        <th style={{ width: '60px', padding: '6px 8px', borderRight: '1.5px solid #1e293b' }}>Sl. No.</th>
                        <th style={{ padding: '6px 8px', borderRight: '1.5px solid #1e293b' }}>Item</th>
                        <th style={{ width: '60px', padding: '6px 8px', borderRight: '1.5px solid #1e293b' }}>Qty.</th>
                        <th style={{ padding: '6px 8px', borderRight: '1.5px solid #1e293b' }}>Purpose</th>
                        <th style={{ padding: '6px 8px' }}>Whether returnable</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr style={{ backgroundColor: '#ffffff' }}>
                        <td style={{ padding: '6px', borderRight: '1.5px solid #1e293b', textAlign: 'center' }}>
                          <input
                            type="text"
                            value={gatePassSlNo}
                            onChange={(e) => setGatePassSlNo(e.target.value)}
                            style={{
                              width: '100%',
                              textAlign: 'center',
                              fontWeight: 700,
                              border: '1px solid #cbd5e1',
                              borderRadius: 2,
                              padding: '4px 2px',
                            }}
                          />
                        </td>
                        <td style={{ padding: '6px', borderRight: '1.5px solid #1e293b' }}>
                          <input
                            type="text"
                            value={gatePassItem}
                            onChange={(e) => setGatePassItem(e.target.value)}
                            style={{
                              width: '100%',
                              fontWeight: 700,
                              border: '1px solid #cbd5e1',
                              borderRadius: 2,
                              padding: '4px 8px',
                              color: '#0f172a',
                            }}
                          />
                        </td>
                        <td style={{ padding: '6px', borderRight: '1.5px solid #1e293b', textAlign: 'center' }}>
                          <input
                            type="text"
                            value={gatePassQty}
                            onChange={(e) => setGatePassQty(e.target.value)}
                            style={{
                              width: '100%',
                              textAlign: 'center',
                              fontWeight: 700,
                              border: '1px solid #cbd5e1',
                              borderRadius: 2,
                              padding: '4px 2px',
                            }}
                          />
                        </td>
                        <td style={{ padding: '6px', borderRight: '1.5px solid #1e293b' }}>
                          <input
                            type="text"
                            value={gatePassPurpose}
                            onChange={(e) => setGatePassPurpose(e.target.value)}
                            style={{
                              width: '100%',
                              fontWeight: 700,
                              border: '1px solid #cbd5e1',
                              borderRadius: 2,
                              padding: '4px 8px',
                              color: '#0f172a',
                            }}
                          />
                        </td>
                        <td style={{ padding: '6px' }}>
                          <input
                            type="text"
                            value={gatePassReturnable}
                            onChange={(e) => setGatePassReturnable(e.target.value)}
                            style={{
                              width: '100%',
                              fontWeight: 700,
                              border: '1px solid #cbd5e1',
                              borderRadius: 2,
                              padding: '4px 8px',
                              color: '#0f172a',
                            }}
                          />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* 4. Bottom Fields */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '1.25rem', fontSize: '0.88rem' }}>
                  {/* To whom issued */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <label style={{ width: '130px', fontWeight: 700, color: '#0f172a' }}>
                      To whom issued :
                    </label>
                    <input
                      type="text"
                      required
                      value={gatePassToWhom}
                      onChange={(e) => setGatePassToWhom(e.target.value)}
                      placeholder="Driver name (e.g. S. PERIYASAMY)"
                      style={{
                        flex: 1,
                        backgroundColor: '#ffffff',
                        border: '1px solid #b45309',
                        borderRadius: 3,
                        padding: '5px 10px',
                        fontWeight: 700,
                        color: 'var(--primary-dark)',
                        fontSize: '0.9rem',
                      }}
                    />
                  </div>

                  {/* Issued by */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <label style={{ width: '130px', fontWeight: 700, color: '#0f172a' }}>
                      Issued by :
                    </label>
                    <div style={{ display: 'flex', gap: '4px', alignItems: 'center', flexWrap: 'wrap' }}>
                      {GATE_PASS_DEPTS.map((dept) => {
                        const isSelected = gatePassIssuedBy === dept;
                        return (
                          <button
                            key={dept}
                            type="button"
                            onClick={() => setGatePassIssuedBy(dept)}
                            style={{
                              padding: '3px 10px',
                              borderRadius: 4,
                              fontSize: '0.8rem',
                              fontWeight: isSelected ? 800 : 600,
                              cursor: 'pointer',
                              border: isSelected ? '1.5px solid var(--primary)' : '1px solid #cbd5e1',
                              backgroundColor: isSelected ? 'var(--primary)' : '#ffffff',
                              color: isSelected ? '#ffffff' : '#475569',
                            }}
                          >
                            {dept}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Vehicle No */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <label style={{ width: '130px', fontWeight: 700, color: '#0f172a' }}>
                      Vehicle No. if any :
                    </label>
                    <input
                      type="text"
                      required
                      value={gatePassVehicleNo}
                      onChange={(e) => setGatePassVehicleNo(e.target.value)}
                      placeholder="Tanker No (e.g. TN 18 AF 3000)"
                      style={{
                        flex: 1,
                        backgroundColor: '#ffffff',
                        border: '1px solid #b45309',
                        borderRadius: 3,
                        padding: '5px 10px',
                        fontWeight: 700,
                        color: '#b45309',
                        fontSize: '0.9rem',
                      }}
                    />
                  </div>
                </div>

                {/* 5. Signatures Row */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: '12px',
                    paddingTop: '0.75rem',
                    borderTop: '1px dashed #334155',
                    marginBottom: '1.25rem',
                  }}
                >
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#0f172a', marginBottom: '4px' }}>
                      Issuing Officer.
                    </label>
                    <input
                      type="text"
                      value={gatePassIssuingOfficer}
                      onChange={(e) => setGatePassIssuingOfficer(e.target.value)}
                      placeholder="QC Officer name"
                      style={{
                        width: '100%',
                        backgroundColor: '#ffffff',
                        border: '1px solid #cbd5e1',
                        borderRadius: 3,
                        padding: '4px 8px',
                        fontSize: '0.82rem',
                        fontWeight: 700,
                        color: 'var(--primary-dark)',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#0f172a', marginBottom: '4px' }}>
                      Received.
                    </label>
                    <input
                      type="text"
                      value={gatePassReceivedBy}
                      onChange={(e) => setGatePassReceivedBy(e.target.value)}
                      placeholder="Driver Signature / Name"
                      style={{
                        width: '100%',
                        backgroundColor: '#ffffff',
                        border: '1px solid #cbd5e1',
                        borderRadius: 3,
                        padding: '4px 8px',
                        fontSize: '0.82rem',
                        fontWeight: 700,
                        color: '#334155',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#0f172a', marginBottom: '4px' }}>
                      Security.
                    </label>
                    <input
                      type="text"
                      value={gatePassSecurity}
                      onChange={(e) => setGatePassSecurity(e.target.value)}
                      placeholder="Security Incharge"
                      style={{
                        width: '100%',
                        backgroundColor: '#ffffff',
                        border: '1px solid #cbd5e1',
                        borderRadius: 3,
                        padding: '4px 8px',
                        fontSize: '0.82rem',
                        fontWeight: 700,
                        color: '#334155',
                      }}
                    />
                  </div>
                </div>

                {/* 6. Form Footer Actions */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingTop: '0.75rem',
                    borderTop: '1.5px solid #0f172a',
                    flexWrap: 'wrap',
                    gap: '8px',
                  }}
                >
                  <div>
                    {(gatePassTanker?.id || activeTanker?.id) && (
                      <button
                        type="button"
                        onClick={() => handlePrintGatePass(gatePassTanker?.id || activeTanker.id, gatePassVehicleNo)}
                        disabled={printingPass}
                        style={{
                          backgroundColor: '#ffffff',
                          color: '#0f172a',
                          border: '1.5px solid #0f172a',
                          borderRadius: 4,
                          padding: '6px 14px',
                          fontWeight: 700,
                          fontSize: '0.85rem',
                          cursor: printingPass ? 'not-allowed' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                        title="Print gate pass"
                      >
                        <span>Print</span>
                        {printingPass && <span style={{ fontSize: '11px' }}>(Opening...)</span>}
                      </button>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setShowGatePassModal(false)}
                      className="btn btn-secondary"
                      style={{ padding: '6px 16px', fontSize: '0.85rem' }}
                    >
                      Close
                    </button>

                    <button
                      type="submit"
                      disabled={submitting}
                      style={{
                        backgroundColor: 'var(--primary)',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: 4,
                        padding: '6px 20px',
                        fontWeight: 700,
                        fontSize: '0.88rem',
                        cursor: submitting ? 'not-allowed' : 'pointer',
                        boxShadow: '0 2px 4px rgba(22, 163, 74, 0.3)',
                      }}
                    >
                      {submitting ? 'Issuing…' : 'Save & Issue Gate Pass'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
