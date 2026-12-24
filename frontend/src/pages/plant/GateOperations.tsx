import { useState } from 'react';
import CcToCcRecords from '../../components/CcToCcRecords';
import type { GateOperationsProps } from './gate/useGateOperations';
import type { EmbeddedEdit } from '../../lib/useEditDeepLink';
import { ErrorBanner } from '../../components/UiPrimitives';
import ReceiptEntryModal from '../../components/ReceiptEntryModal';
import { Page, PageHeader } from '../../components/PageLayout';
import { useGateOperations } from './gate/useGateOperations';
import { MainSection } from './gate/MainSection';
import { EntryModal } from './gate/EntryModal';
import { GrossModal } from './gate/GrossModal';
import { TareModal } from './gate/TareModal';
import { ExitModal } from './gate/ExitModal';
import { TareReportModal } from './gate/TareReportModal';
import { GrossReportModal } from './gate/GrossReportModal';

export * from './gate/useGateOperations';

export default function GateOperations({ activeView = 'receipt', embedded }: GateOperationsProps & { embedded?: EmbeddedEdit }) {
  const s = useGateOperations({ activeView, embedded });
  // bumped after a dispatch is saved, so the dairy dispatch list is read again
  const [saved, setSaved] = useState(0);
  const { lang, error, successMsg, setSuccessMsg, gateSubTab, setGateViewMode, receiptForm, setReceiptForm, fetchTankers } = s;
  return (
    <Page embedded={!!embedded}>
      {/* 1. Header */}
      <PageHeader title={gateSubTab === 'receipt'
              ? (lang === 'ta' ? 'டேங்கர் லோடிங் & சீல் பதிவு' : 'BMC Tanker Loading & Seal Entry')
              : gateSubTab === 'gross'
              ? (lang === 'ta' ? 'எடை மேடை - முழு எடை' : 'Gross Weighment')
              : gateSubTab === 'tare'
              ? (lang === 'ta' ? 'காலி எடை & நிகர எடை கணக்கீடு' : 'Tare Weighment & Net Weight Calculation')
              : (lang === 'ta' ? 'வெளியேறுதல்' : 'Security Gate Outward')} />

      {error && <ErrorBanner message={error} onRetry={fetchTankers} />}
      {successMsg && (
        <div className="success-banner" style={{ marginBottom: '1rem', display: 'flex', justifyContent: 'space-between' }}>
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#166534' }}>✕</button>
        </div>
      )}

      {/* Main Vehicle Sheet Container */}
      <MainSection s={s} />

      {gateSubTab === 'receipt' && s.isAdmin && !embedded && (
        <div className="card card-body" style={{ marginTop: '1rem' }}>
          <h3 style={{ margin: '0 0 0.75rem', fontSize: 15 }}>{lang === 'ta' ? 'பண்ணை முதல் மெட்ரோ / யூனியன் அனுப்புதல்கள்' : 'Dairy to Metro / Union Dispatches'}</h3>
          <CcToCcRecords reloadKey={saved} />
        </div>
      )}

      {/* DIALOG BOX MODAL 1: VEHICLE ENTRY DETAILS */}
      <EntryModal s={s} />

      {/* DIALOG BOX MODAL 2: VEHICLE GROSS WEIGHT DETAILS */}
      <GrossModal s={s} />

      {/* DIALOG BOX MODAL 3: VEHICLE TARE WEIGHT DETAILS */}
      <TareModal s={s} />

      {/* DIALOG BOX MODAL 4: TANKER OUT DETAILS */}
      <ExitModal s={s} />

      {/* TARE WEIGHT REPORT MODAL */}
      <TareReportModal s={s} />

      {/* GROSS WEIGHT REPORT MODAL */}
      <GrossReportModal s={s} />
      {receiptForm && (
        <ReceiptEntryModal
          mode={receiptForm === 'cc' ? 'cc' : 'gate'}
          onClose={() => setReceiptForm(null)}
          onSuccess={(msg) => { setSuccessMsg(msg); setSaved((n) => n + 1); setGateViewMode('completed'); void fetchTankers(true); }}
        />
      )}
    </Page>
  );
}
