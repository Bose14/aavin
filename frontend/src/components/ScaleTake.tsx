import { useEffect, useState } from 'react';
import { scale, useScale } from '../lib/scale';
import { serialApi } from '../lib/serialPort';
import { StatusBadge } from './UiPrimitives';

/** Live reading from the weighing indicator with a "Take weight" button; the weight can be taken once it has settled. */
export function ScaleTake({ onTake }: { onTake: (kg: number) => void }) {
  const s = useScale();
  const [reading, setReading] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { void scale.autoConnect(); }, []);
  if (!serialApi()) return null;
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: 8, background: '#fff', margin: '6px 0' }}>
      {s.connected ? (
        <>
          <span style={{ fontSize: '1.5rem', fontWeight: 700, minWidth: 90 }}>{s.weight ?? '-'} <span style={{ fontSize: '0.8rem', fontWeight: 400 }}>KG</span></span>
          <StatusBadge tone={s.weight == null ? 'amber' : s.stable ? 'green' : 'indigo'}>{s.weight == null ? 'No reading' : s.stable ? 'Stable' : 'Settling...'}</StatusBadge>
          <button type="button" className="btn btn-primary" disabled={reading || s.weight == null} onClick={() => { setReading(true); setMsg(''); void scale.capture().then((w) => { setReading(false); if (w == null) setMsg('The weight is still changing. Try again when it is steady.'); else onTake(w); }); }}>{reading ? 'Reading...' : 'Take weight'}</button>
          {msg && <span style={{ color: '#b91c1c', fontSize: '0.8rem' }}>{msg}</span>}
        </>
      ) : (
        <>
          <span style={{ opacity: 0.75 }}>Weighing indicator not connected.</span>
          <button type="button" className="btn btn-secondary" disabled={s.busy} onClick={() => void scale.pickAndConnect()}>{s.busy ? 'Connecting...' : 'Connect scale'}</button>
          {s.needsPick && <span style={{ fontSize: '0.8rem', opacity: 0.8 }}>Several serial ports on this PC: choose the weighbridge port once.</span>}
        </>
      )}
      {s.error && <span style={{ color: '#b91c1c', fontSize: '0.85rem' }}>{s.error}</span>}
    </div>
  );
}
