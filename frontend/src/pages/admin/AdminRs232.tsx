import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { Field, FormBar } from '../../components/FormKit';
import { Page, PageHeader } from '../../components/PageLayout';
import { BAUD_RATES, LINE_ENDINGS, SCAN_BAUDS, SCAN_FORMATS, probePort, serialApi, textShare, toHex, toText, unescapeSend } from '../../lib/serialPort';
import type { LineEnding, SerialOptions } from '../../lib/serialPort';
import { scale, useScale } from '../../lib/scale';
import { getApiErrorMessage } from '../../lib/api';

interface Line { at: string; dir: 'rx' | 'tx' | 'info'; text: string; hex: string }
const MAX_LINES = 300;
const stamp = () => new Date().toLocaleTimeString('en-GB', { hour12: false });
const bytesOf = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const fmtName = (o: SerialOptions) => `${o.baudRate} ${o.dataBits}${o.parity[0].toUpperCase()}${o.stopBits}`;

/** RS232 / serial test console (weighbridge, indicators, scales). Runs in the browser through the Web Serial API: the port is on the PC the browser is on.
 *  The connection is shared (lib/scale.ts), so what is set up here is what the weighment steps use ("Take weight"). */
export default function AdminRs232() {
  const api = serialApi();
  const s = useScale();
  const [o, setO] = useState<SerialOptions>(() => scale.getSettings().o);
  const [pick, setPick] = useState(() => scale.getSettings().pick);
  const [reverse, setReverse] = useState(() => scale.getSettings().reverse);
  const [lines, setLines] = useState<Line[]>([]);
  const [hex, setHex] = useState(false);
  const [send, setSend] = useState('');
  const [ending, setEnding] = useState<LineEnding>('crlf');
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [auto, setAuto] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState('');
  const logEnd = useRef<HTMLDivElement>(null);
  const add = useCallback((dir: Line['dir'], text: string) => setLines((cur) => [...cur, { at: stamp(), dir, text: dir === 'info' ? text : toText(bytesOf(text)), hex: dir === 'info' ? '' : toHex(bytesOf(text)) }].slice(-MAX_LINES)), []);
  useEffect(() => { logEnd.current?.scrollIntoView({ block: 'nearest' }); }, [lines]);
  useEffect(() => scale.onRaw((b) => add('rx', Array.from(b, (x) => String.fromCharCode(x)).join(''))), [add]);
  // Show the unit's saved settings once they have loaded (unless a connection is being tested).
  useEffect(() => { if (s.loaded && !scale.getState().connected) { const c = scale.getSettings(); setO(c.o); setPick(c.pick); setReverse(c.reverse); setAuto(s.enabled); } }, [s.loaded, s.enabled]);
  const save = async () => {
    setSaving(true); setError(''); setSavedNote('');
    try { const r = await scale.saveForUnit(auto); setSavedNote(`Saved for this unit: ${r.baud_rate} baud, ${r.data_bits}${r.parity[0].toUpperCase()}${r.stop_bits}, ${r.enabled ? 'connects automatically' : 'automatic connection off'}.`); } catch (err) { setError(getApiErrorMessage(err, 'Could not save the settings.')); } finally { setSaving(false); }
  };
  const wasConnected = useRef(s.connected);
  useEffect(() => { if (wasConnected.current && !s.connected) add('info', 'Disconnected.'); wasConnected.current = s.connected; }, [s.connected, add]);

  const connect = async (e: FormEvent) => {
    e.preventDefault(); if (!api || s.busy) return;
    setError('');
    try {
      const p = await api.requestPort();
      await scale.connect(p, { o, pick, reverse });
      if (scale.getState().connected) add('info', `Connected ${scale.getState().label} at ${fmtName(o)}, flow ${o.flowControl}. Check the weight below, then Save for this unit.`);
    } catch (err) { if (!(err instanceof Error && err.name === 'NotFoundError')) setError(`Could not open the port: ${err instanceof Error ? err.message : String(err)}`); }
  };

  // Tries the common baud rates and formats and reports which of them gets readable data from the device.
  const scan = async () => {
    if (!api || scanning || s.connected) return;
    setScanning(true); setError('');
    try {
      const p = await api.requestPort();
      if (p.readable) { try { await p.close(); } catch { /* ignore */ } }
      add('info', 'Finding settings: listening 1.2 s on each combination. Keep the indicator showing a weight. This takes about a minute...');
      let best: { o: SerialOptions; n: number; share: number; sample: Uint8Array } | null = null;
      for (const baudRate of SCAN_BAUDS) for (const fmt of SCAN_FORMATS) {
        const trial: SerialOptions = { baudRate, ...fmt, flowControl: 'none' };
        try {
          const got = await probePort(p, trial, 1200);
          const share = textShare(got);
          if (got.length) add('info', `${fmtName(trial)}: ${got.length} bytes, ${Math.round(share * 100)}% readable`);
          if (got.length && (!best || share > best.share || (share === best.share && got.length > best.n))) best = { o: trial, n: got.length, share, sample: got };
        } catch (err) { add('info', `${fmtName(trial)}: could not open (${err instanceof Error ? err.message : String(err)})`); if (err instanceof Error && err.name === 'NetworkError') return; }
      }
      if (best) { setO(best.o); add('info', `Best match: ${fmtName(best.o)} (${Math.round(best.share * 100)}% readable). Sample: ${toText(best.sample.slice(0, 60))}. Settings are filled in - click Connect.`); }
      else add('info', 'No data on any setting. Check the cable (a crossed / null-modem cable may be needed), that the indicator is set to send (continuous / print output) and that no other program holds the port.');
    } catch (err) {
      if (!(err instanceof Error && err.name === 'NotFoundError')) setError(`Scan failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setScanning(false); }
  };

  const transmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!s.connected || !send) return;
    const text = unescapeSend(send) + LINE_ENDINGS[ending];
    try { await scale.write(bytesOf(text)); add('tx', text); setSend(''); } catch (err) { setError(`Could not send: ${err instanceof Error ? err.message : String(err)}`); }
  };
  const num = <K extends 'baudRate' | 'dataBits' | 'stopBits'>(k: K) => (e: { target: { value: string } }) => setO({ ...o, [k]: Number(e.target.value) } as SerialOptions);
  const busy = s.busy || scanning;

  return (
    <Page>
      <PageHeader title="RS232 Connect" subtitle="Test a serial device (weighbridge, indicator, scale): set the port settings, connect, and watch what it sends. Runs in this browser, so the device must be plugged into the PC you are using. Save the settings once: the weighment forms then get a Get weight button and connect by themselves." />
      {!api && <ErrorBanner message="This browser cannot open serial ports. Use Google Chrome or Microsoft Edge on a PC (HTTPS page)." />}
      {(error || s.error) && <ErrorBanner message={error || s.error} />}
      <FormBar onSubmit={(e) => void connect(e)}>
        <Field label="Port" size="grow"><input className="field-input" value={s.connected ? s.label : 'Chosen when you click Connect (COM3, /dev/ttyUSB0 ...)'} readOnly /></Field>
        <Field label="Baud rate" size="sm"><select className="field-input" value={o.baudRate} onChange={num('baudRate')} disabled={s.connected}>{BAUD_RATES.map((b) => <option key={b} value={b}>{b}</option>)}</select></Field>
        <Field label="Data bits" size="sm"><select className="field-input" value={o.dataBits} onChange={num('dataBits')} disabled={s.connected}><option value={7}>7</option><option value={8}>8</option></select></Field>
        <Field label="Stop bits" size="sm"><select className="field-input" value={o.stopBits} onChange={num('stopBits')} disabled={s.connected}><option value={1}>1</option><option value={2}>2</option></select></Field>
        <Field label="Parity" size="sm"><select className="field-input" value={o.parity} onChange={(e) => setO({ ...o, parity: e.target.value as SerialOptions['parity'] })} disabled={s.connected}><option value="none">None</option><option value="even">Even</option><option value="odd">Odd</option></select></Field>
        <Field label="Flow control" size="sm"><select className="field-input" value={o.flowControl} onChange={(e) => setO({ ...o, flowControl: e.target.value as SerialOptions['flowControl'] })} disabled={s.connected}><option value="none">None</option><option value="hardware">RTS/CTS</option></select></Field>
        {s.connected
          ? <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void scale.disconnect()}>Disconnect</button>
          : <>
            <button type="button" className="btn btn-secondary" disabled={busy || !api} onClick={() => void scan()}>{scanning ? 'Scanning...' : 'Find settings'}</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !api}>{s.busy ? 'Working...' : 'Connect'}</button>
          </>}
      </FormBar>

      <div className="card" style={{ padding: 12, display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong>Unit setting</strong>
        <label><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Connect automatically on every PC that has allowed the port</label>
        <button type="button" className="btn btn-primary" disabled={!s.connected || saving} onClick={() => void save()} title={s.connected ? '' : 'Connect first and check the weight shown below, then save'}>{saving ? 'Saving...' : 'Save for this unit'}</button>
        <span style={{ fontSize: '0.85rem', opacity: 0.8 }}>{savedNote || (s.loaded && s.enabled ? 'Saved settings are in use.' : 'Not saved yet. Connect, check the weight below, then Save.')}</span>
      </div>

      <div className="card" style={{ padding: 12 }}>
        <div style={{ display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: '0.8rem', opacity: 0.7 }}>Weight read from the device</div>
            <div style={{ fontSize: '2.2rem', fontWeight: 700, lineHeight: 1.2 }}>{s.weight ?? '-'}</div>
          </div>
          <div>
            {s.connected && <StatusBadge tone={s.weight == null ? 'amber' : s.stable ? 'green' : 'indigo'}>{s.weight == null ? 'No reading' : s.stable ? 'Stable' : 'Settling...'}</StatusBadge>}
            <div style={{ fontSize: '0.8rem', opacity: 0.7, marginTop: 4 }}>Last line: <code>{s.frame ? toText(bytesOf(s.frame)) : '-'}</code> · {s.bytes} bytes received</div>
          </div>
          <Field label="Weight is number no." size="sm"><select className="field-input" value={pick} onChange={(e) => { setPick(Number(e.target.value)); scale.setReading(Number(e.target.value), reverse); }}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
          <label><input type="checkbox" checked={reverse} onChange={(e) => { setReverse(e.target.checked); scale.setReading(pick, e.target.checked); }} /> Digits are reversed</label>
        </div>
      </div>

      <div className="card" style={{ padding: 12 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 8 }}>
          <strong>Response</strong>
          <StatusBadge tone={s.connected ? 'green' : 'grey'}>{s.connected ? 'Connected' : 'Not connected'}</StatusBadge>
          <label style={{ marginLeft: 'auto' }}><input type="checkbox" checked={hex} onChange={(e) => setHex(e.target.checked)} /> Show hex</label>
          <button type="button" className="btn btn-secondary" onClick={() => setLines([])}>Clear</button>
        </div>
        <pre className="serial-log" style={{ minHeight: 260, maxHeight: 420, overflow: 'auto', margin: 0, whiteSpace: 'pre-wrap' }}>
          {lines.length === 0 ? 'Nothing received yet.' : lines.map((l, i) => <div key={i}>{`${l.at} ${l.dir === 'rx' ? '<-' : l.dir === 'tx' ? '->' : '**'} ${l.dir === 'info' || !hex ? l.text : l.hex}`}</div>)}
          <div ref={logEnd} />
        </pre>
        <form onSubmit={(e) => void transmit(e)} style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input className="field-input" style={{ flex: 1 }} placeholder="Command to send (use \r \n \x02 for control characters)" value={send} onChange={(e) => setSend(e.target.value)} disabled={!s.connected} />
          <select className="field-input" value={ending} onChange={(e) => setEnding(e.target.value as LineEnding)} disabled={!s.connected}><option value="none">No ending</option><option value="cr">CR</option><option value="lf">LF</option><option value="crlf">CR+LF</option></select>
          <button type="submit" className="btn btn-primary" disabled={!s.connected || !send}>Send</button>
        </form>
      </div>
    </Page>
  );
}
