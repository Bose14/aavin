import { cellName } from '../../../lib/tankerCells';
import { Locked } from '../../../components/Locked';
import { QcTestsPanel, testsDone } from './QcTestsPanel';
import type { QCLabState } from './useQCLab';
import TripDestination from '../../../components/TripDestination';

/** One step of the QCLab screen — markup moved as it was; all state and handlers come from useQCLab. */
export function QcModal({ s }: { s: QCLabState }) {
  const { submitting, isEditingStage, editReason, setEditReason, showQcModal, setShowQcModal, qcVehicleNo, setQcVehicleNo, qcReceivedFromList, qcDcNo, setQcDcNo, qcDispatchDate, setQcDispatchDate, qcDispatchTime, setQcDispatchTime, qcDispatchAmPm, setQcDispatchAmPm, qcDate, setQcDate, qcTime, setQcTime, qcTimeAmPm, setQcTimeAmPm, dispatchQualityList, setDispatchQualityList, receivedQualityList, manualEntryReason, setManualEntryReason, qcRemarks, setQcRemarks, setShowRejectModal, cellTests, selectedTestCellTab, setSelectedTestCellTab, updateCellTest, activeTanker, updateReceivedQuality, handleUpdateQc, analyzerNote, analyzerReadings, fillFromAnalyzer } = s;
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
                        <span style={{ fontWeight: 800, width: 35, color: '#1e293b' }}>{cellName(row.cell)}</span>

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
                            {cellName(row.cell)}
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
                              <option value="Separated Skimmed Milk">Separated Skimmed Milk</option>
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

                {/* 3.5 Tests: only what has a value (from the analyzer file or typed), as text boxes */}
                {(() => {
                  const availableCells = receivedQualityList.length > 0
                    ? Array.from(new Set(receivedQualityList.map((r) => r.cell)))
                    : ['FC', 'BC'];
                  const activeCell = selectedTestCellTab && availableCells.includes(selectedTestCellTab)
                    ? selectedTestCellTab
                    : availableCells[0] || 'FC';
                  return (
                    <div style={{ marginTop: '1.5rem', marginBottom: '1.25rem' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#475569', marginBottom: '0.5rem' }}>Tests</div>
                      <QcTestsPanel
                        cells={availableCells}
                        active={activeCell}
                        onActive={setSelectedTestCellTab}
                        tests={cellTests}
                        readings={analyzerReadings}
                        onChange={(cell, field, value) => updateCellTest(cell, field, value as never)}
                      />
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
                        const n = testsDone(cellTests[cell]).length;
                        return (
                          <span
                            key={cell}
                            style={{
                              color: n > 0 ? '#15803d' : '#64748b',
                              fontWeight: 800,
                              fontSize: '0.85rem',
                              backgroundColor: n > 0 ? '#dcfce7' : '#f1f5f9',
                              padding: '2px 8px',
                              borderRadius: 4,
                            }}
                          >
                            {cellName(cell)} {n > 0 ? `✓ (${n} tests)` : 'no tests'}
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
