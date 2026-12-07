import type { QCLabProps } from './qc/useQCLab';
import type { EmbeddedEdit } from '../../lib/useEditDeepLink';
import { ErrorBanner } from '../../components/UiPrimitives';
import { Page, PageHeader } from '../../components/PageLayout';
import { useQCLab } from './qc/useQCLab';
import { MainSection } from './qc/MainSection';
import { QcModal } from './qc/QcModal';
import { CipModal } from './qc/CipModal';
import { GatePassModal } from './qc/GatePassModal';
import { RejectModal } from './qc/RejectModal';

export * from './qc/useQCLab';

export default function QCLab({ activeView = 'qc', embedded }: QCLabProps & { embedded?: EmbeddedEdit }) {
  const s = useQCLab({ activeView, embedded });
  const { lang, error, successMsg, setSuccessMsg, qcSubTab, fetchTankers } = s;
  return (
    <Page embedded={!!embedded}>
      {/* 1. Header */}
      <PageHeader title={qcSubTab === 'gate-pass'
              ? (lang === 'ta' ? 'வாயில் அனுமதிச் சீட்டு' : 'GATE PASS')
              : qcSubTab === 'cip'
              ? (lang === 'ta' ? 'டேங்கர் சுத்தம் செய்தல்' : 'CIP - Cleaning In Place')
              : (lang === 'ta' ? 'தரக்கட்டுப்பாட்டுப் பரிசோதனை' : 'QC Sampling & Testing')} />

      {error && <ErrorBanner message={error} onRetry={fetchTankers} />}
      {successMsg && (
        <div className="success-banner" style={{ marginBottom: '1rem', display: 'flex', justifyContent: 'space-between' }}>
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#166534' }}>✕</button>
        </div>
      )}

      {/* Main Vehicle Sheet Container */}
      <MainSection s={s} />

      {/* DIALOG BOX MODAL 1: QUALITY CONTROL DETAILS (Requirement 3) */}
      <QcModal s={s} />

      {/* DIALOG BOX MODAL 2: CIP DETAILS (Requirement 5) */}
      <CipModal s={s} />

      {/* DIALOG BOX MODAL 3: GATE PASS (Authentic Yellow Voucher Slip) */}
      <GatePassModal s={s} />

      {/* REJECTION CONFIRMATION MODAL */}
      <RejectModal s={s} />
    </Page>
  );
}
