import { useState } from 'react';
import type { MouseEvent } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { printHtml } from '../lib/printHtml';
import { weighmentSlipHtml, type Slip } from '../lib/weighmentSlipPrint';
import aavinLogo from '../assets/aavin-logo.png';

const ROLES = ['admin', 'gate', 'qc', 'unloading', 'production'];

/** Prints or downloads the weighment slip of a tanker or vehicle; shown once one weight (tare or gross) is recorded. */
export function WeighmentSlipButton({ kind, id, weighed, slipNo }: { kind: 'tanker' | 'vehicle'; id: string | number; weighed: boolean; slipNo?: number | null }) {
  const { profile } = useAuth();
  const [no, setNo] = useState(slipNo ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!weighed || !ROLES.includes(String(profile?.role ?? '').toLowerCase())) return null;
  const run = async (e: MouseEvent, action: () => Promise<void>) => {
    e.stopPropagation(); // the buttons sit inside rows that open a form when clicked
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(await slipError(err));
    } finally {
      setBusy(false);
    }
  };
  const fetchSlip = async () => {
    const { data } = await api.get<Slip>(`/weighment-slips/${kind}/${id}`);
    setNo(data.slip_no);
    return data;
  };
  const print = async () => printHtml(weighmentSlipHtml(await fetchSlip(), aavinLogo));
  const download = async () => {
    const slip = await fetchSlip();
    const { data } = await api.get<Blob>(`/weighment-slips/${kind}/${id}/pdf`, { responseType: 'blob' });
    const url = URL.createObjectURL(data);
    const a = document.createElement('a');
    a.href = url;
    a.download = `weighment-slip-${slip.slip_no}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const button = (label: string, action: () => Promise<void>) => (
    <button type="button" className="btn-secondary btn-sm" style={{ marginLeft: 6, whiteSpace: 'nowrap' }} disabled={busy} onClick={(e) => void run(e, action)}>{label}</button>
  );
  return (
    <>
      {button(no ? `Print slip ${no}` : 'Print slip', print)}
      {button('Download slip', download)}
      {error && <span role="alert" style={{ marginLeft: 6, color: '#b91c1c', fontSize: 12, fontWeight: 400 }}>{error}</span>}
    </>
  );
}

/** The server's message; a failed download carries it inside the file response. */
async function slipError(err: unknown): Promise<string> {
  const body = (err as { response?: { data?: unknown } })?.response?.data;
  if (body instanceof Blob) {
    try { return String((JSON.parse(await body.text()) as { error?: string }).error || 'Could not download the weighment slip.'); } catch { return 'Could not download the weighment slip.'; }
  }
  return getApiErrorMessage(err, 'Could not open the weighment slip.');
}
