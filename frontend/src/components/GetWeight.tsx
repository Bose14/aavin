import { useEffect } from 'react';
import { scale, useScale } from '../lib/scale';
import { serialApi } from '../lib/serialPort';

/** Button beside a weight field: shows the live reading from the weighing indicator and puts it into the field once it has settled. */
export function GetWeight({ onTake }: { onTake: (kg: number) => void }) {
  const s = useScale();
  useEffect(() => { void scale.autoConnect(); }, []);
  if (!serialApi()) return null;
  if (!s.connected) {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        <button type="button" className="btn btn-secondary" style={{ padding: '4px 12px' }} disabled={s.busy} onClick={() => void scale.pickAndConnect()}>{s.busy ? 'Connecting...' : 'Connect scale'}</button>
        {s.error && <span style={{ color: '#b91c1c', fontSize: '0.8rem' }}>{s.error}</span>}
      </span>
    );
  }
  const ready = s.stable && s.weight != null;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <button type="button" className="btn btn-primary" style={{ padding: '4px 12px' }} disabled={!ready} onClick={() => { const w = scale.take(); if (w != null) onTake(w); }}>Get weight</button>
      <span title={s.frame ? `Last line from the indicator: ${s.frame}` : ''} style={{ fontSize: '0.85rem', fontWeight: 600, color: ready ? '#166534' : '#64748b' }}>{s.weight == null ? 'No reading' : `${s.weight} kg ${s.stable ? '· stable' : '· settling...'}`}</span>
    </span>
  );
}
