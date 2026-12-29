import { useState } from 'react';
import type { MouseEvent } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { printHtml } from '../lib/printHtml';
import { weighmentSlipHtml, type Slip } from '../lib/weighmentSlipPrint';
import aavinLogo from '../assets/aavin-logo.png';

const ROLES = ['admin', 'gate', 'qc', 'unloading', 'production'];

/** Opens the weighment slip of a tanker or vehicle; shown once one weight (tare or gross) is recorded. */
export function WeighmentSlipButton({ kind, id, weighed, slipNo }: { kind: 'tanker' | 'vehicle'; id: string | number; weighed: boolean; slipNo?: number | null }) {
  const { profile } = useAuth();
  const [no, setNo] = useState(slipNo ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!weighed || !ROLES.includes(String(profile?.role ?? '').toLowerCase())) return null;
  const open = async (e: MouseEvent) => {
    e.stopPropagation(); // the button sits inside rows that open a form when clicked
    setBusy(true);
    setError('');
    try {
      const { data } = await api.get<Slip>(`/weighment-slips/${kind}/${id}`);
      setNo(data.slip_no);
      printHtml(weighmentSlipHtml(data, aavinLogo));
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not open the weighment slip.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="btn-secondary btn-sm" style={{ marginLeft: 6, whiteSpace: 'nowrap' }} disabled={busy} onClick={(e) => void open(e)}>
        {no ? `Slip ${no}` : 'Weighment slip'}
      </button>
      {error && <span role="alert" style={{ marginLeft: 6, color: '#b91c1c', fontSize: 12, fontWeight: 400 }}>{error}</span>}
    </>
  );
}
