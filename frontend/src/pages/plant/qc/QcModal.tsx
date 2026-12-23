import { Locked } from '../../../components/Locked';
import { getDefaultCellTests } from './useQCLab';
import type { AdulterationTestResult } from './useQCLab';
import type { QCLabState } from './useQCLab';

/** One step of the QCLab screen — markup moved as it was; all state and handlers come from useQCLab. */
export function QcModal({ s }: { s: QCLabState }) {
  const { submitting, isEditingStage, editReason, setEditReason, showQcModal, setShowQcModal, qcVehicleNo, setQcVehicleNo, qcReceivedFromList, qcDcNo, setQcDcNo, qcDispatchDate, setQcDispatchDate, qcDispatchTime, setQcDispatchTime, qcDispatchAmPm, setQcDispatchAmPm, qcDate, setQcDate, qcTime, setQcTime, qcTimeAmPm, setQcTimeAmPm, dispatchQualityList, setDispatchQualityList, receivedQualityList, manualEntryReason, setManualEntryReason, testTypes, setTestTypes, qcRemarks, setQcRemarks, setShowRejectModal, cellTests, selectedTestCellTab, setSelectedTestCellTab, savedCellTests, testSavedToast, handleSaveTest, handleSaveAllTestsForCell, updateCellTest, activeTanker, updateReceivedQuality, handleUpdateQc, analyzerNote, fillFromAnalyzer } = s;
  return (
    <>
      {showQcModal && activeTanker && (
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
          onClick={() => setShowQcModal(false)}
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
              <span>{isEditingStage ? 'EDIT / MODIFY QUALITY CONTROL DETAILS' : 'QUALITY CONTROL DETAILS'}</span>
              <button
                type="button"
                onClick={() => setShowQcModal(false)}
                style={{ background: 'none', border: 'none', color: '#ffffff', fontSize: '1.2rem', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto' }}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleUpdateQc();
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
                          placeholder="Reason for modifying QC data (required)"
                          required
                          style={{ flex: 1, height: '30px', padding: '2px 8px', fontSize: '0.825rem', border: '1px solid #86efac', borderRadius: 4 }}
                        />
                      </div>
                    </div>
                  </div>
                )}
                {/* 3.1 Vehicle Details */}
                <Locked when={isEditingStage}>
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Vehicle No
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input
                      value={qcVehicleNo || activeTanker.tanker_number || ''}
                      onChange={(e) => setQcVehicleNo(e.target.value.toUpperCase())}
                      style={{ width: 140, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3, fontWeight: 600 }}
                    />
                    <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '2px 8px', borderRadius: 3, fontWeight: 700, fontSize: '0.85rem', color: '#1e293b' }}>
                      {qcVehicleNo || activeTanker.tanker_number}
                    </span>
                  </div>
                </div>
                </Locked>

                <div style={{ display: 'flex', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem', paddingTop: '4px' }}>
                    Received From :
                  </label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {qcReceivedFromList.map((bmc, idx) => (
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

                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    DC NO: <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={qcDcNo || activeTanker.dc_number || ''}
                    onChange={(e) => setQcDcNo(e.target.value)}
                    style={{ width: 150, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Dispatch Date
                  </label>
                  <input
                    type="text"
                    value={qcDispatchDate}
                    onChange={(e) => setQcDispatchDate(e.target.value)}
                    style={{ width: 150, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    Dispatch Time(HHMM)[12 hour format]
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="text"
                      value={qcDispatchTime}
                      onChange={(e) => setQcDispatchTime(e.target.value)}
                      style={{ width: 90, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                    />
                    <select
                      value={qcDispatchAmPm}
                      onChange={(e) => setQcDispatchAmPm(e.target.value as any)}
                      style={{ height: 28, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 3, backgroundColor: '#ffffff' }}
                    >
                      <option value="AM">AM</option>
                      <option value="PM">PM</option>
                    </select>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    QC Date
                  </label>
                  <input
                    type="text"
                    value={qcDate}
                    onChange={(e) => setQcDate(e.target.value)}
                    style={{ width: 150, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '1.25rem' }}>
                  <label style={{ width: 220, fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>
                    QC Time(HHMM)[12 hour format]
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="text"
                      value={qcTime}
                      onChange={(e) => setQcTime(e.target.value)}
                      style={{ width: 90, height: 28, padding: '2px 8px', border: '1px solid #94a3b8', borderRadius: 3 }}
                    />
                    <select
                      value={qcTimeAmPm}
                      onChange={(e) => setQcTimeAmPm(e.target.value as any)}
                      style={{ height: 28, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 3, backgroundColor: '#ffffff' }}
                    >
                      <option value="AM">AM</option>
                      <option value="PM">PM</option>
                    </select>
                  </div>
                </div>

                {/* 3.2 Dispatch Quality */}
                <Locked when={isEditingStage}>
                <div style={{ marginTop: '1.5rem', marginBottom: '1.25rem' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#475569', marginBottom: '0.5rem' }}>
                    Dispatch Quality
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {dispatchQualityList.map((row, idx) => (
                      <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '0.85rem' }}>
                        <span style={{ fontWeight: 800, width: 35, color: '#1e293b' }}>{row.cell}</span>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <span style={{ color: '#475569' }}>Fat%</span>
                          <input
                            type="text"
                            value={row.fat}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDispatchQualityList((prev) => prev.map((r, i) => (i === idx ? { ...r, fat: val } : r)));
                            }}
                            style={{ width: 50, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                          />
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <span style={{ color: '#475569' }}>SNF%</span>
                          <input
                            type="text"
                            value={row.snf}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDispatchQualityList((prev) => prev.map((r, i) => (i === idx ? { ...r, snf: val } : r)));
                            }}
                            style={{ width: 50, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                          />
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <span style={{ color: '#475569' }}>CLR</span>
                          <input
                            type="text"
                            value={row.clr}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDispatchQualityList((prev) => prev.map((r, i) => (i === idx ? { ...r, clr: val } : r)));
                            }}
                            style={{ width: 50, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                          />
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <span style={{ color: '#475569' }}>Acidity%</span>
                          <input
                            type="text"
                            value={row.acidity}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDispatchQualityList((prev) => prev.map((r, i) => (i === idx ? { ...r, acidity: val } : r)));
                            }}
                            style={{ width: 45, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                          />
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <span style={{ color: '#475569' }}>Temp</span>
                          <input
                            type="text"
                            value={row.temp}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDispatchQualityList((prev) => prev.map((r, i) => (i === idx ? { ...r, temp: val } : r)));
                            }}
                            style={{ width: 40, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                          />
                          <span style={{ color: '#64748b' }}>°C</span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <span style={{ color: '#475569' }}>Milk Type</span>
                          <span style={{ backgroundColor: '#fef9c3', border: '1px solid #fde047', padding: '2px 6px', borderRadius: 2, fontWeight: 700, fontSize: '0.8rem' }}>
                            {row.milkType}
                          </span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <span style={{ color: '#475569' }}>Quantity</span>
                          <input
                            type="text"
                            value={row.qty}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDispatchQualityList((prev) => prev.map((r, i) => (i === idx ? { ...r, qty: val } : r)));
                            }}
                            style={{ width: 60, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                </Locked>

                {/* 3.3 Received Quality */}
                <div style={{ marginTop: '1.5rem', marginBottom: '1.25rem' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#475569', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <span>Received Quality</span>
                    {!isEditingStage && <button type="button" className="btn btn-secondary btn-sm" onClick={() => void fillFromAnalyzer(activeTanker.id, true)}>Get from analyzer</button>}
                    {analyzerNote && <span style={{ fontWeight: 500, fontSize: '0.8rem', color: '#0f766e' }}>{analyzerNote}</span>}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    {receivedQualityList.map((row, idx) => (
                      <div key={idx} style={{ border: '1px solid #cbd5e1', borderRadius: 4, padding: '10px 12px', background: '#f8fafc' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                          <span style={{ fontWeight: 800, fontSize: '0.95rem', color: '#0f172a' }}>
                            {row.cell}
                          </span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '0.82rem', marginBottom: '8px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontWeight: 600, color: '#334155' }}>Purpose</span>
                            <select
                              value={row.purpose}
                              onChange={(e) => updateReceivedQuality(idx, 'purpose', e.target.value)}
                              style={{ padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2, backgroundColor: '#ffffff' }}
                            >
                              <option value="Purchase">Purchase</option>
                              <option value="Inter Unit Transfer">Inter Unit Transfer</option>
                              <option value="Conversion">Conversion</option>
                            </select>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontWeight: 600, color: '#334155' }}>C/P/S</span>
                            <select
                              value={row.cps}
                              onChange={(e) => updateReceivedQuality(idx, 'cps', e.target.value)}
                              style={{ padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2, backgroundColor: '#ffffff' }}
                            >
                              <option value="Chilled">Chilled</option>
                              <option value="Pasteurized">Pasteurized</option>
                              <option value="Skim Separated Milk">Skim Separated Milk</option>
                              <option value="Condensed Skim Milk">Condensed Skim Milk</option>
                            </select>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontWeight: 600, color: '#334155' }}>Fat% *</span>
                            <input
                              type="text"
                              required
                              value={row.fat}
                              onChange={(e) => updateReceivedQuality(idx, 'fat', e.target.value)}
                              style={{ width: 45, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                            />
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontWeight: 600, color: '#334155' }}>SNF% *</span>
                            <input
                              type="text"
                              required
                              value={row.snf}
                              onChange={(e) => updateReceivedQuality(idx, 'snf', e.target.value)}
                              style={{ width: 45, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                            />
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontWeight: 600, color: '#334155' }}>CLR</span>
                            <input
                              type="text"
                              value={row.clr}
                              onChange={(e) => updateReceivedQuality(idx, 'clr', e.target.value)}
                              style={{ width: 45, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                            />
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontWeight: 600, color: '#334155' }}>Acidity%</span>
                            <input
                              type="text"
                              value={row.acidity}
                              onChange={(e) => updateReceivedQuality(idx, 'acidity', e.target.value)}
                              style={{ width: 40, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                            />
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontWeight: 600, color: '#334155' }}>Temp</span>
                            <input
                              type="text"
                              value={row.temp}
                              onChange={(e) => updateReceivedQuality(idx, 'temp', e.target.value)}
                              style={{ width: 40, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                            />
                            <span style={{ color: '#64748b' }}>°C</span>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '0.82rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontWeight: 600, color: '#334155' }}>Seal</span>
                            <input
                              type="text"
                              value={row.seal}
                              onChange={(e) => updateReceivedQuality(idx, 'seal', e.target.value)}
                              style={{ width: 70, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                            />
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontWeight: 600, color: '#334155' }}>MBRT</span>
                            <input
                              type="text"
                              value={row.mbrt}
                              onChange={(e) => updateReceivedQuality(idx, 'mbrt', e.target.value)}
                              style={{ width: 55, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                            />
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontWeight: 600, color: '#334155' }}>Sample Date</span>
                            <input
                              type="text"
                              value={row.sampleDate}
                              onChange={(e) => updateReceivedQuality(idx, 'sampleDate', e.target.value)}
                              style={{ width: 85, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                            />
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontWeight: 600, color: '#334155' }}>Sample Time</span>
                            <input
                              type="text"
                              value={row.sampleTime}
                              onChange={(e) => updateReceivedQuality(idx, 'sampleTime', e.target.value)}
                              style={{ width: 55, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                            />
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontWeight: 600, color: '#334155' }}>Sp Gr</span>
                            <input
                              type="text"
                              value={row.spGr}
                              onChange={(e) => updateReceivedQuality(idx, 'spGr', e.target.value)}
                              style={{ width: 50, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                            />
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontWeight: 600, color: '#334155' }}>COB</span>
                            <select
                              value={row.cob}
                              onChange={(e) => updateReceivedQuality(idx, 'cob', e.target.value as any)}
                              style={{ padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2, backgroundColor: '#ffffff' }}
                            >
                              <option value="">-</option>
<option value="Negative">Negative</option>
                              <option value="Positive">Positive</option>
                            </select>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontWeight: 600, color: '#334155' }}>Milk Type</span>
                            <input
                              type="text"
                              value={row.milkType}
                              onChange={(e) => updateReceivedQuality(idx, 'milkType', e.target.value)}
                              style={{ width: 90, height: 26, padding: '2px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 3.4 QC Manual Entry Reason */}
                <div style={{ marginTop: '1.5rem', marginBottom: '1.25rem' }}>
                  <label style={{ display: 'block', fontWeight: 700, fontSize: '0.88rem', color: '#1e293b', marginBottom: '4px' }}>
                    Qc Manual Entry Reason
                  </label>
                  <textarea
                    rows={2}
                    value={manualEntryReason}
                    onChange={(e) => setManualEntryReason(e.target.value)}
                    style={{ width: '100%', maxWidth: 450, padding: '4px 8px', border: '1px solid #94a3b8', borderRadius: 3, fontSize: '0.85rem' }}
                  />
                </div>

                {/* 3.5 SELECT TEST: test categories dynamically for each cell (FC, MC, BC, etc.) */}
                {(() => {
                  const availableCells = receivedQualityList.length > 0
                    ? Array.from(new Set(receivedQualityList.map((r) => r.cell)))
                    : ['FC', 'BC'];
                  const activeCell = selectedTestCellTab && availableCells.includes(selectedTestCellTab)
                    ? selectedTestCellTab
                    : availableCells[0] || 'FC';

                  return (
                    <div style={{ marginTop: '1.5rem', marginBottom: '1.25rem' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#475569', marginBottom: '0.5rem' }}>
                        Select Test
                      </div>
                      {testSavedToast && (
                        <div
                          style={{
                            backgroundColor: '#f0fdf4',
                            border: '1px solid #86efac',
                            borderRadius: 4,
                            padding: '6px 12px',
                            color: '#15803d',
                            fontWeight: 700,
                            fontSize: '0.84rem',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            marginBottom: '0.65rem',
                          }}
                        >
                          <span style={{ fontSize: '1rem' }}>✓</span>
                          <span>
                            <strong>{testSavedToast.test}</strong> test for compartment <strong>{testSavedToast.cell}</strong> saved successfully!
                          </span>
                        </div>
                      )}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                        {availableCells.map((cellKey) => (
                          <div key={cellKey} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span style={{ fontSize: '0.85rem', color: '#1e293b' }}>Test Type For {cellKey}</span>
                            <select
                              value={testTypes[cellKey] || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setTestTypes((prev) => ({ ...prev, [cellKey]: val }));
                                setSelectedTestCellTab(cellKey);
                              }}
                              style={{ padding: '3px 8px', fontSize: '0.82rem', border: '1px solid #94a3b8', borderRadius: 2, backgroundColor: '#ffffff', minWidth: 110 }}
                            >
                              <option value="">SELECT</option>
                              <option value="ALL">All Tests</option>
                              <option value="Freshness">Freshness Test</option>
                              <option value="SNF Adulteration">SNF Adulteration Test</option>
                              <option value="Special">Special Test</option>
                              <option value="FAT Adulteration">FAT Adulteration Test</option>
                            </select>
                          </div>
                        ))}

                        <div style={{ display: 'flex', gap: '6px', marginLeft: 'auto' }}>
                          {availableCells.map((cell) => (
                            <button
                              key={cell}
                              type="button"
                              onClick={() => setSelectedTestCellTab(cell)}
                              style={{
                                padding: '3px 10px',
                                borderRadius: 3,
                                border: activeCell === cell ? '2px solid var(--primary)' : '1px solid #cbd5e1',
                                backgroundColor: activeCell === cell ? 'var(--primary-light)' : '#f8fafc',
                                color: activeCell === cell ? 'var(--primary-dark)' : '#475569',
                                fontWeight: 700,
                                fontSize: '0.8rem',
                                cursor: 'pointer',
                              }}
                            >
                              {cell} {cell === 'FC' ? '(Front Cell)' : cell === 'BC' ? '(Back Cell)' : cell === 'MC' ? '(Middle Cell)' : ''}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Active Compartment Tests Container */}
                      {(() => {
                        const currentTests = cellTests[activeCell] || getDefaultCellTests();
                        const selectedType = testTypes[activeCell] || '';

                        if (!selectedType) {
                          return (
                            <div
                              style={{
                                padding: '2rem 1.5rem',
                                textAlign: 'center',
                                backgroundColor: '#f8fafc',
                                border: '1px dashed #cbd5e1',
                                borderRadius: 6,
                                color: '#64748b',
                              }}
                            >
                              
                              <div style={{ fontWeight: 700, color: '#1e293b', marginBottom: '0.25rem', fontSize: '0.95rem' }}>
                                No Test Category Selected for {activeCell}
                              </div>
                              <div style={{ fontSize: '0.84rem' }}>
                                Please select a test from the <strong>Test Type For {activeCell}</strong> dropdown above to display test parameters.
                              </div>
                            </div>
                          );
                        }

                        const showFreshness = selectedType === 'ALL' || selectedType === 'Freshness';
                        const showSnf = selectedType === 'ALL' || selectedType === 'SNF Adulteration';
                        const showSpecial = selectedType === 'ALL' || selectedType === 'Special';
                        const showFat = selectedType === 'ALL' || selectedType === 'FAT Adulteration';

                        return (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                            {/* A. Freshness Test */}
                            {showFreshness && (
                              <div style={{ border: '1px solid #bbf7d0', borderRadius: 6, padding: '10px 12px', backgroundColor: '#f0fdf4' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                                  <div style={{ fontWeight: 700, fontSize: '0.85rem', color: '#166534', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span>A. Freshness Test — {activeCell}</span>
                                    {savedCellTests[`${activeCell}_Freshness`] && (
                                      <span style={{ fontSize: '0.76rem', color: '#15803d', fontWeight: 700, backgroundColor: '#dcfce7', padding: '1px 6px', borderRadius: 3, border: '1px solid #86efac' }}>
                                        ✓ Saved
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveTest(activeCell, 'Freshness')}
                                    style={{
                                      backgroundColor: savedCellTests[`${activeCell}_Freshness`] ? '#15803d' : '#16a34a',
                                      color: '#ffffff',
                                      border: 'none',
                                      borderRadius: 3,
                                      padding: '3px 12px',
                                      fontWeight: 700,
                                      fontSize: '0.8rem',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {savedCellTests[`${activeCell}_Freshness`] ? '✓ Saved' : 'Save'}
                                  </button>
                                </div>
                                <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', alignItems: 'center' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.82rem' }}>
                                    <span>Temperature:</span>
                                    <input
                                      type="text"
                                      value={currentTests.freshnessTemp}
                                      onChange={(e) => updateCellTest(activeCell, 'freshnessTemp', e.target.value)}
                                      style={{ width: 45, height: 24, padding: '1px 4px', border: '1px solid #86efac', borderRadius: 2 }}
                                    />
                                    <span>°C</span>
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.82rem' }}>
                                    <span>Organoleptic:</span>
                                    <select
                                      value={currentTests.freshnessOrganoleptic}
                                      onChange={(e) => updateCellTest(activeCell, 'freshnessOrganoleptic', e.target.value as any)}
                                      style={{ height: 24, padding: '1px 6px', border: '1px solid #86efac', borderRadius: 2, backgroundColor: '#ffffff' }}
                                    >
                                      <option value="">-</option>
<option value="Satisfied">Satisfied</option>
                                      <option value="Unsatisfied">Unsatisfied</option>
                                    </select>
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.82rem' }}>
                                    <span>Chemist Name:</span>
                                    <input
                                      type="text"
                                      value={currentTests.freshnessChemist}
                                      onChange={(e) => updateCellTest(activeCell, 'freshnessChemist', e.target.value)}
                                      style={{ width: 160, height: 24, padding: '1px 6px', border: '1px solid #86efac', borderRadius: 2 }}
                                    />
                                  </div>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px', paddingTop: '6px', borderTop: '1px dashed #bbf7d0' }}>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveTest(activeCell, 'Freshness')}
                                    style={{
                                      backgroundColor: '#16a34a',
                                      color: '#ffffff',
                                      border: 'none',
                                      borderRadius: 3,
                                      padding: '4px 14px',
                                      fontWeight: 700,
                                      fontSize: '0.8rem',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {savedCellTests[`${activeCell}_Freshness`] ? '✓ Freshness Test Saved' : 'Save Freshness Test'}
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* B. SNF Adulteration Test */}
                            {showSnf && (
                              <div style={{ border: '1px solid #fed7aa', borderRadius: 6, padding: '10px 12px', backgroundColor: '#fff7ed' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                                  <div style={{ fontWeight: 700, fontSize: '0.85rem', color: '#9a3412', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span>B. SNF Adulteration Test — {activeCell}</span>
                                    {savedCellTests[`${activeCell}_SNF Adulteration`] && (
                                      <span style={{ fontSize: '0.76rem', color: '#15803d', fontWeight: 700, backgroundColor: '#dcfce7', padding: '1px 6px', borderRadius: 3, border: '1px solid #86efac' }}>
                                        ✓ Saved
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveTest(activeCell, 'SNF Adulteration')}
                                    style={{
                                      backgroundColor: savedCellTests[`${activeCell}_SNF Adulteration`] ? '#15803d' : '#ea580c',
                                      color: '#ffffff',
                                      border: 'none',
                                      borderRadius: 3,
                                      padding: '3px 12px',
                                      fontWeight: 700,
                                      fontSize: '0.8rem',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {savedCellTests[`${activeCell}_SNF Adulteration`] ? '✓ Saved' : 'Save'}
                                  </button>
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '8px', fontSize: '0.82rem' }}>
                                  {[
                                    { label: 'Sugar Test', key: 'sugarTest' as const },
                                    { label: 'Starch Test', key: 'starchTest' as const },
                                    { label: 'Maltose Test', key: 'maltoseTest' as const },
                                    { label: 'Salt', key: 'saltTest' as const },
                                    { label: 'Urea', key: 'ureaTest' as const },
                                    { label: 'Neutralizers', key: 'neutralizersTest' as const },
                                    { label: 'Water', key: 'waterTest' as const },
                                    { label: 'Ammonium Sulphate', key: 'ammoniumSulphateTest' as const },
                                    { label: 'Abnormal', key: 'abnormalTest' as const },
                                  ].map((tItem) => (
                                    <div key={tItem.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px', background: '#ffffff', padding: '3px 6px', borderRadius: 3, border: '1px solid #fed7aa' }}>
                                      <span style={{ color: '#431407' }}>{tItem.label}:</span>
                                      <select
                                        value={currentTests[tItem.key]}
                                        onChange={(e) => updateCellTest(activeCell, tItem.key, e.target.value as AdulterationTestResult)}
                                        style={{
                                          height: 22,
                                          fontSize: '0.78rem',
                                          border: '1px solid #fdba74',
                                          borderRadius: 2,
                                          backgroundColor: currentTests[tItem.key] === 'Positive' ? '#fee2e2' : '#ffffff',
                                          color: currentTests[tItem.key] === 'Positive' ? '#991b1b' : '#1e293b',
                                          fontWeight: currentTests[tItem.key] === 'Positive' ? 700 : 500,
                                        }}
                                      >
                                        {!['', 'Negative', 'Positive', 'Not Tested'].includes(currentTests[tItem.key]) && <option value={currentTests[tItem.key]}>{currentTests[tItem.key]}</option>}
                                        <option value="">-</option>
<option value="Negative">Negative</option>
                                        <option value="Positive">Positive</option>
                                        <option value="Not Tested">Not Tested</option>
                                      </select>
                                    </div>
                                  ))}
                                </div>
                                <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem' }}>
                                  <span style={{ color: '#9a3412', fontWeight: 600 }}>Chemist Name:</span>
                                  <input
                                    type="text"
                                    value={currentTests.snfChemist}
                                    onChange={(e) => updateCellTest(activeCell, 'snfChemist', e.target.value)}
                                    style={{ width: 180, height: 24, padding: '1px 6px', border: '1px solid #fdba74', borderRadius: 2 }}
                                  />
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px', paddingTop: '6px', borderTop: '1px dashed #fed7aa' }}>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveTest(activeCell, 'SNF Adulteration')}
                                    style={{
                                      backgroundColor: '#ea580c',
                                      color: '#ffffff',
                                      border: 'none',
                                      borderRadius: 3,
                                      padding: '4px 14px',
                                      fontWeight: 700,
                                      fontSize: '0.8rem',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {savedCellTests[`${activeCell}_SNF Adulteration`] ? '✓ SNF Test Saved' : 'Save SNF Adulteration Test'}
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* C. Special Test */}
                            {showSpecial && (
                              <div style={{ border: '1px solid #e9d5ff', borderRadius: 6, padding: '10px 12px', backgroundColor: '#faf5ff' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                                  <div style={{ fontWeight: 700, fontSize: '0.85rem', color: '#6b21a8', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span>C. Special Test — {activeCell}</span>
                                    {savedCellTests[`${activeCell}_Special`] && (
                                      <span style={{ fontSize: '0.76rem', color: '#15803d', fontWeight: 700, backgroundColor: '#dcfce7', padding: '1px 6px', borderRadius: 3, border: '1px solid #86efac' }}>
                                        ✓ Saved
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveTest(activeCell, 'Special')}
                                    style={{
                                      backgroundColor: savedCellTests[`${activeCell}_Special`] ? '#15803d' : '#9333ea',
                                      color: '#ffffff',
                                      border: 'none',
                                      borderRadius: 3,
                                      padding: '3px 12px',
                                      fontWeight: 700,
                                      fontSize: '0.8rem',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {savedCellTests[`${activeCell}_Special`] ? '✓ Saved' : 'Save'}
                                  </button>
                                </div>
                                <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', alignItems: 'center', fontSize: '0.82rem' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', background: '#ffffff', padding: '3px 8px', borderRadius: 3, border: '1px solid #e9d5ff' }}>
                                    <span>Antibiotic:</span>
                                    <select
                                      value={currentTests.antibioticTest}
                                      onChange={(e) => updateCellTest(activeCell, 'antibioticTest', e.target.value as AdulterationTestResult)}
                                      style={{
                                        height: 24,
                                        fontSize: '0.78rem',
                                        border: '1px solid #d8b4fe',
                                        borderRadius: 2,
                                        backgroundColor: currentTests.antibioticTest === 'Positive' ? '#fee2e2' : '#ffffff',
                                        color: currentTests.antibioticTest === 'Positive' ? '#991b1b' : '#1e293b',
                                        fontWeight: currentTests.antibioticTest === 'Positive' ? 700 : 500,
                                      }}
                                    >
                                      <option value="">-</option>
<option value="Negative">Negative</option>
                                      <option value="Positive">Positive</option>
                                      <option value="Not Tested">Not Tested</option>
                                    </select>
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', background: '#ffffff', padding: '3px 8px', borderRadius: 3, border: '1px solid #e9d5ff' }}>
                                    <span>Aflatoxin Test:</span>
                                    <select
                                      value={currentTests.aflatoxinTest}
                                      onChange={(e) => updateCellTest(activeCell, 'aflatoxinTest', e.target.value as AdulterationTestResult)}
                                      style={{
                                        height: 24,
                                        fontSize: '0.78rem',
                                        border: '1px solid #d8b4fe',
                                        borderRadius: 2,
                                        backgroundColor: currentTests.aflatoxinTest === 'Positive' ? '#fee2e2' : '#ffffff',
                                        color: currentTests.aflatoxinTest === 'Positive' ? '#991b1b' : '#1e293b',
                                        fontWeight: currentTests.aflatoxinTest === 'Positive' ? 700 : 500,
                                      }}
                                    >
                                      <option value="">-</option>
<option value="Negative">Negative</option>
                                      <option value="Positive">Positive</option>
                                      <option value="Not Tested">Not Tested</option>
                                    </select>
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <span style={{ color: '#6b21a8', fontWeight: 600 }}>Chemist Name:</span>
                                    <input
                                      type="text"
                                      value={currentTests.specialChemist}
                                      onChange={(e) => updateCellTest(activeCell, 'specialChemist', e.target.value)}
                                      style={{ width: 180, height: 24, padding: '1px 6px', border: '1px solid #d8b4fe', borderRadius: 2 }}
                                    />
                                  </div>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px', paddingTop: '6px', borderTop: '1px dashed #e9d5ff' }}>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveTest(activeCell, 'Special')}
                                    style={{
                                      backgroundColor: '#9333ea',
                                      color: '#ffffff',
                                      border: 'none',
                                      borderRadius: 3,
                                      padding: '4px 14px',
                                      fontWeight: 700,
                                      fontSize: '0.8rem',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {savedCellTests[`${activeCell}_Special`] ? '✓ Special Test Saved' : 'Save Special Test'}
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* D. FAT Adulteration Test */}
                            {showFat && (
                              <div style={{ border: '1px solid #fecdd3', borderRadius: 6, padding: '10px 12px', backgroundColor: '#fff1f2' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                                  <div style={{ fontWeight: 700, fontSize: '0.85rem', color: '#9f1239', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span>D. FAT Adulteration Test — {activeCell}</span>
                                    {savedCellTests[`${activeCell}_FAT Adulteration`] && (
                                      <span style={{ fontSize: '0.76rem', color: '#15803d', fontWeight: 700, backgroundColor: '#dcfce7', padding: '1px 6px', borderRadius: 3, border: '1px solid #86efac' }}>
                                        ✓ Saved
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveTest(activeCell, 'FAT Adulteration')}
                                    style={{
                                      backgroundColor: savedCellTests[`${activeCell}_FAT Adulteration`] ? '#15803d' : '#e11d48',
                                      color: '#ffffff',
                                      border: 'none',
                                      borderRadius: 3,
                                      padding: '3px 12px',
                                      fontWeight: 700,
                                      fontSize: '0.8rem',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {savedCellTests[`${activeCell}_FAT Adulteration`] ? '✓ Saved' : 'Save'}
                                  </button>
                                </div>
                                <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', alignItems: 'center', fontSize: '0.82rem' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.82rem' }}>
                                    <span>Free Fatty Acid:</span>
                                    <input
                                      type="text"
                                      value={currentTests.freeFattyAcid}
                                      onChange={(e) => updateCellTest(activeCell, 'freeFattyAcid', e.target.value)}
                                      style={{ width: 45, height: 24, padding: '1px 4px', border: '1px solid #fda4af', borderRadius: 2 }}
                                    />
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <span>B.R.:</span>
                                    <input
                                      type="text"
                                      value={currentTests.brReading}
                                      onChange={(e) => updateCellTest(activeCell, 'brReading', e.target.value)}
                                      style={{ width: 45, height: 24, padding: '1px 4px', border: '1px solid #fda4af', borderRadius: 2 }}
                                    />
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', background: '#ffffff', padding: '2px 6px', borderRadius: 3, border: '1px solid #fecdd3' }}>
                                    <span>MOT:</span>
                                    <select
                                      value={currentTests.motTest}
                                      onChange={(e) => updateCellTest(activeCell, 'motTest', e.target.value as AdulterationTestResult)}
                                      style={{
                                        height: 22,
                                        fontSize: '0.78rem',
                                        border: '1px solid #fda4af',
                                        borderRadius: 2,
                                        backgroundColor: currentTests.motTest === 'Positive' ? '#fee2e2' : '#ffffff',
                                        color: currentTests.motTest === 'Positive' ? '#991b1b' : '#1e293b',
                                        fontWeight: currentTests.motTest === 'Positive' ? 700 : 500,
                                      }}
                                    >
                                      <option value="">-</option>
<option value="Negative">Negative</option>
                                      <option value="Positive">Positive</option>
                                      <option value="Not Tested">Not Tested</option>
                                    </select>
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <span>R.M.:</span>
                                    <input
                                      type="text"
                                      value={currentTests.rmValue}
                                      onChange={(e) => updateCellTest(activeCell, 'rmValue', e.target.value)}
                                      style={{ width: 45, height: 24, padding: '1px 4px', border: '1px solid #fda4af', borderRadius: 2 }}
                                    />
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <span style={{ color: '#9f1239', fontWeight: 600 }}>Chemist Name:</span>
                                    <input
                                      type="text"
                                      value={currentTests.fatChemist}
                                      onChange={(e) => updateCellTest(activeCell, 'fatChemist', e.target.value)}
                                      style={{ width: 170, height: 24, padding: '1px 6px', border: '1px solid #fda4af', borderRadius: 2 }}
                                    />
                                  </div>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px', paddingTop: '6px', borderTop: '1px dashed #fecdd3' }}>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveTest(activeCell, 'FAT Adulteration')}
                                    style={{
                                      backgroundColor: '#e11d48',
                                      color: '#ffffff',
                                      border: 'none',
                                      borderRadius: 3,
                                      padding: '4px 14px',
                                      fontWeight: 700,
                                      fontSize: '0.8rem',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {savedCellTests[`${activeCell}_FAT Adulteration`] ? '✓ FAT Test Saved' : 'Save FAT Adulteration Test'}
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Save All Tests for this Compartment */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px', paddingTop: '8px', borderTop: '1px dashed #cbd5e1' }}>
                              <span style={{ fontSize: '0.82rem', color: '#64748b' }}>
                                Selected Test for <strong>{activeCell}</strong>: <strong style={{ color: '#0f172a' }}>{selectedType}</strong>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleSaveAllTestsForCell(activeCell)}
                                style={{
                                  backgroundColor: '#16a34a',
                                  color: '#ffffff',
                                  border: 'none',
                                  borderRadius: 3,
                                  padding: '5px 16px',
                                  fontWeight: 700,
                                  fontSize: '0.82rem',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                }}
                              >
                                Save All Tests For {activeCell}
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}

                {/* 3.6 QC Completion */}
                <div style={{ marginTop: '1.25rem', marginBottom: '1.25rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#1e293b' }}>
                      Tests Completed:
                    </span>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      {(receivedQualityList.length > 0 ? Array.from(new Set(receivedQualityList.map((r) => r.cell))) : ['FC', 'BC']).map((cell) => {
                        const cellType = testTypes[cell];
                        const isDone = Boolean(cellType && cellType !== '');
                        const isSaved = Boolean(savedCellTests[cell]);
                        return (
                          <span
                            key={cell}
                            style={{
                              color: isSaved ? '#15803d' : isDone ? '#16a34a' : '#ca8a04',
                              fontWeight: 800,
                              fontSize: '0.85rem',
                              backgroundColor: isSaved ? '#bbf7d0' : isDone ? '#dcfce7' : '#fef9c3',
                              border: isSaved ? '1px solid #86efac' : '1px solid transparent',
                              padding: '2px 8px',
                              borderRadius: 4,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            {cell} {isSaved ? `✓ (${cellType || 'Saved'})` : isDone ? `✓ (${cellType})` : 'Pending'}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontWeight: 700, fontSize: '0.88rem', color: '#1e293b', marginBottom: '4px' }}>
                      Remarks
                    </label>
                    <textarea
                      rows={2}
                      value={qcRemarks}
                      onChange={(e) => setQcRemarks(e.target.value)}
                      style={{ width: '100%', maxWidth: 500, padding: '4px 8px', border: '1px solid #94a3b8', borderRadius: 3, fontSize: '0.85rem' }}
                    />
                  </div>
                </div>

                {/* Action Buttons */}
                <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '10px', marginTop: '1.5rem', paddingTop: '0.75rem', borderTop: '1px solid #e2e8f0' }}>
                  <button
                    type="button"
                    onClick={() => setShowRejectModal(true)}
                    style={{
                      backgroundColor: '#dc2626',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: 3,
                      padding: '6px 18px',
                      fontWeight: 700,
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                    }}
                  >
                    REJECT
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowQcModal(false)}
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
