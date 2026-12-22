import { useEffect, useState } from 'react';
import { scale, useScale } from '../lib/scale';
import { serialApi } from '../lib/serialPort';

/** Button beside a weight field: shows the live reading from the weighing indicator and puts it into the field once it has settled. */
export function GetWeight({ onTake }: { onTake: (kg: number) => void }) {
  const s = useScale();
  const [reading, setReading] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { void scale.autoConnect(); }, []);
  if (!serialApi()) return null;
  if (!s.connected) {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        <button type="button" className="btn btn-secondary" style={{ padding: '4px 12px' }} disabled={s.busy} onClick={() => void scale.pickAndConnect()}>{s.busy ? 'Connecting...' : 'Connect scale'}</button>
        {s.needsPick && <span style={{ fontSize: '0.8rem', opacity: 0.8 }}>This PC has several serial ports: choose the weighbridge port once.</span>}
        {s.error && <span style={{ color: '#b91c1c', fontSize: '0.8rem' }}>{s.error}</span>}
      </span>
    );
  }
  // Reads the weight at the moment of the click (waits a moment for it to settle), so every click gives what is on the bridge now.
  const take = async () => {
    setReading(true); setMsg('');
    const w = await scale.capture();
    setReading(false);
    if (w == null) setMsg(s.weight == null ? 'No reading from the indicator.' : 'The weight is still changing. Try again when it is steady.'); else onTake(w);
  };
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <button type="button" className="btn btn-primary" style={{ padding: '4px 12px' }} disabled={reading || s.weight == null} onClick={() => void take()}>{reading ? 'Reading...' : 'Get weight'}</button>
      <span title={s.frame ? `Last line from the indicator: ${s.frame}` : ''} style={{ fontSize: '0.85rem', fontWeight: 600, color: s.stable ? '#166534' : '#64748b' }}>{s.weight == null ? 'No reading' : `${s.weight} kg ${s.stable ? '· stable' : '· settling...'}`}</span>
      {msg && <span style={{ color: '#b91c1c', fontSize: '0.8rem' }}>{msg}</span>}
    </span>
  );
}
