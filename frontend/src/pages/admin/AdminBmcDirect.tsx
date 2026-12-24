import { useState } from 'react';
import { getLocalTodayIso } from '../../lib/format';
import { Page, PageHeader } from '../../components/PageLayout';
import ReceiptEntryModal from '../../components/ReceiptEntryModal';
import DirectDispatchRecords from '../../components/DirectDispatchRecords';
import { monthRange } from '../../lib/monthRange';

/** BMC milk sent straight to another union, without coming to our dairy. */
export default function AdminBmcDirect() {
  const [month, setMonth] = useState(() => getLocalTodayIso().slice(0, 7));
  const [creating, setCreating] = useState(false);
  const [saved, setSaved] = useState(0);
  const { from, to } = monthRange(month);
  return (
    <Page>
      <PageHeader title="Transfer to Other Dairy: BMCs to Other Union Dispatch"
        subtitle="Milk that goes from the BMCs straight to another union. It leaves the BMC balances but not the dairy stock. Their acknowledgement is recorded under Acknowledgement." />
      <div className="rf-bar">
        <label className="rf-field">Month<input className="rf-input" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
        <button type="button" className="btn-primary" style={{ width: 'auto' }} onClick={() => setCreating(true)}>+ BMCs to Other Union Dispatch Form</button>
      </div>
      <DirectDispatchRecords view="dispatch" from={from} to={to} reloadKey={saved} />
      {creating && <ReceiptEntryModal mode="direct" onClose={() => setCreating(false)} onSuccess={() => setSaved((n) => n + 1)} />}
    </Page>
  );
}
