import { useState } from 'react';
import type { MouseEvent } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { slipNumber } from '../lib/format';
import { printHtml } from '../lib/printHtml';
import { weighmentSlipHtml, type Slip } from '../lib/weighmentSlipPrint';
import aavinLogo from '../assets/aavin-logo.png';

const ROLES = ['admin', 'gate', 'qc', 'unloading', 'production'];

/** Prints the weighment slip of a tanker or vehicle as it stands now; the print window can also save it as a PDF. */
export function WeighmentSlipButton({ kind, id, slipNo }: { kind: 'tanker' | 'vehicle'; id: string | number; slipNo?: number | null }) {
  const { profile } = useAuth();
  const [no, setNo] = useState(slipNo ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!ROLES.includes(String(profile?.role ?? '').toLowerCase())) return null;
  const print = async (e: MouseEvent) => {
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
      <button type="button" className="btn-secondary btn-sm" style={{ marginLeft: 6, minWidth: 56, whiteSpace: 'nowrap' }} disabled={busy} title="Print weighment slip" aria-label={no ? `Print weighment slip ${slipNumber(no)}` : 'Print weighment slip'} onClick={(e) => void print(e)}>
        {no ? slipNumber(no) : 'Slip'}
      </button>
      {error && <span role="alert" style={{ marginLeft: 6, color: '#b91c1c', fontSize: 12, fontWeight: 400 }}>{error}</span>}
    </>
  );
}
