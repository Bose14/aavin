import type { EmbeddedEdit } from '../../lib/useEditDeepLink';
import { ErrorBanner } from '../../components/UiPrimitives';
import { Page, PageHeader } from '../../components/PageLayout';
import { useUnloadingBay } from './unloading/useUnloadingBay';
import { MainSection } from './unloading/MainSection';
import { UnloadModal } from './unloading/UnloadModal';
import { DcModal } from './unloading/DcModal';

export * from './unloading/useUnloadingBay';

export default function UnloadingBay({ embedded }: { embedded?: EmbeddedEdit } = {}) {
  const s = useUnloadingBay({ embedded });
  const { lang, error, successMsg, setSuccessMsg, fetchTankers, activeTanker, isQcRejected, cipUnsatisfiedTankers } = s;
  return (
    <Page embedded={!!embedded}>
      {/* 1. Header */}
      <PageHeader title={lang === 'ta' ? 'பால் இறக்குதல்' : 'Milk Unloading / Reception'} />

      {error && <ErrorBanner message={error} onRetry={fetchTankers} />}
      {successMsg && (
        <div className="success-banner" style={{ marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#166534' }}>✕</button>
        </div>
      )}

      {/* QC Rejection Warning Banner if selected or detected */}
      {isQcRejected && (
        <div
          style={{
            backgroundColor: '#fee2e2',
            border: '2px solid #ef4444',
            borderRadius: '8px',
            padding: '12px 16px',
            marginBottom: '1.25rem',
            color: '#7f1d1d',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            
            <strong style={{ fontSize: '14px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              UNLOADING STRICTLY BLOCKED (QC REJECTED)
            </strong>
          </div>
          <p style={{ margin: 0, fontSize: '12px', lineHeight: '1.5' }}>
            This tanker was rejected by QC Laboratory ({activeTanker?.stage_data?.qc_completed?.rejection_reason || 'Quality failure'}). It is prohibited from discharging milk into the dairy plant receiving silos and must proceed directly to the weighbridge for empty tare weighing.
          </p>
        </div>
      )}

      {/* CIP Unsatisfied Warning Banner */}
      {cipUnsatisfiedTankers.length > 0 && (
        <div
          style={{
            backgroundColor: '#fffbeb',
            border: '2px solid #f59e0b',
            borderRadius: '8px',
            padding: '12px 16px',
            marginBottom: '1.25rem',
            color: '#78350f',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            
            <strong style={{ fontSize: '14px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              CIP CLEANING UNSATISFIED — RE-CLEANING REQUIRED ({cipUnsatisfiedTankers.length} VEHICLE{cipUnsatisfiedTankers.length > 1 ? 'S' : ''})
            </strong>
          </div>
          <p style={{ margin: 0, fontSize: '12px', lineHeight: '1.5' }}>
            The following tanker(s) failed QC inspection after washing: <strong>{cipUnsatisfiedTankers.map((t) => t.tanker_number).join(', ')}</strong>. Bay cleaning team must thoroughly re-wash compartments with hot water / caustic rinse before QC Lab can re-inspect and clear them for exit.
          </p>
        </div>
      )}

      {/* Main Vehicle Sheet Card */}
      <MainSection s={s} />

      {/* DIALOG BOX MODAL: UNLOADING DETAILS (Requirement 4) */}
      <UnloadModal s={s} />

      {/* DC (Dialog Box) Modal */}
      <DcModal s={s} />
    </Page>
  );
}
