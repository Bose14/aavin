import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { Field, FormBar } from '../../components/FormKit';
import { Page, PageHeader } from '../../components/PageLayout';
import { BAUD_RATES, LINE_ENDINGS, portLabel, serialApi, toHex, toText, unescapeSend } from '../../lib/serialPort';
import type { LineEnding, SerialOptions, SerialPortLike } from '../../lib/serialPort';

interface Line { at: string; dir: 'rx' | 'tx' | 'info'; text: string; hex: string }
const MAX_LINES = 500;
const stamp = () => new Date().toLocaleTimeString('en-GB', { hour12: false });

/** RS232 / serial test console (weighbridge, indicators, scales). Runs in the browser through the Web Serial API: the port is on the PC the browser is on. */
export default function AdminRs232() {
  const api = serialApi();
  const [o, setO] = useState<SerialOptions>({ baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' });
  const [port, setPort] = useState<SerialPortLike | null>(null);
  const [label, setLabel] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [hex, setHex] = useState(false);
  const [send, setSend] = useState('');
  const [ending, setEnding] = useState<LineEnding>('crlf');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const reader = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const logEnd = useRef<HTMLDivElement>(null);
  const log = useCallback((dir: Line['dir'], bytes: Uint8Array | string) => {
    const b = typeof bytes === 'string' ? null : bytes;
    setLines((cur) => [...cur, { at: stamp(), dir, text: b ? toText(b) : String(bytes), hex: b ? toHex(b) : '' }].slice(-MAX_LINES));
  }, []);
  useEffect(() => { logEnd.current?.scrollIntoView({ block: 'nearest' }); }, [lines]);

  const readLoop = useCallback(async (p: SerialPortLike) => {
    try {
      while (p.readable) {
        const r = p.readable.getReader(); reader.current = r;
        try { for (;;) { const { value, done } = await r.read(); if (done) break; if (value?.length) log('rx', value); } } finally { r.releaseLock(); }
        break;
      }
    } catch (err) { setError(`Connection lost: ${err instanceof Error ? err.message : String(err)}`); }
    reader.current = null; setPort(null); log('info', 'Disconnected.');
  }, [log]);

  const connect = async (e: FormEvent) => {
    e.preventDefault(); if (!api || busy) return;
    setBusy(true); setError('');
    try {
      const p = await api.requestPort();
      await p.open(o);
      setPort(p); setLabel(portLabel(p));
      log('info', `Connected ${portLabel(p)} at ${o.baudRate} baud, ${o.dataBits}${o.parity[0].toUpperCase()}${o.stopBits}, flow ${o.flowControl}. Waiting for data...`);
      void readLoop(p);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name !== 'NotFoundError') setError(name === 'InvalidStateError' ? 'That port is already open (another tab or program is using it).' : `Could not open the port: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setBusy(false); }
  };
  const disconnect = async () => {
    if (!port) return;
    setBusy(true);
    try { await reader.current?.cancel(); await port.close(); } catch (err) { setError(`Could not close the port: ${err instanceof Error ? err.message : String(err)}`); } finally { setBusy(false); }
  };
  useEffect(() => () => { void reader.current?.cancel(); }, []);

  const transmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!port?.writable || !send) return;
    const bytes = Uint8Array.from(unescapeSend(send) + LINE_ENDINGS[ending], (c) => c.charCodeAt(0) & 0xff);
    const w = port.writable.getWriter();
    try { await w.write(bytes); log('tx', bytes); setSend(''); } catch (err) { setError(`Could not send: ${err instanceof Error ? err.message : String(err)}`); } finally { w.releaseLock(); }
  };
  const num = <K extends 'baudRate' | 'dataBits' | 'stopBits'>(k: K) => (e: { target: { value: string } }) => setO({ ...o, [k]: Number(e.target.value) } as SerialOptions);

  return (
    <Page>
      <PageHeader title="RS232 Connect" subtitle="Test a serial device (weighbridge, indicator, scale): set the port settings, connect, and watch what it sends. Runs in this browser, so the device must be plugged into the PC you are using." />
      {!api && <ErrorBanner message="This browser cannot open serial ports. Use Google Chrome or Microsoft Edge on a PC (HTTPS page)." />}
      {error && <ErrorBanner message={error} />}
      <FormBar onSubmit={(e) => void connect(e)}>
        <Field label="Port" size="grow"><input className="field-input" value={port ? label : 'Chosen when you click Connect (COM3, /dev/ttyUSB0 ...)'} readOnly /></Field>
        <Field label="Baud rate" size="sm"><select className="field-input" value={o.baudRate} onChange={num('baudRate')} disabled={!!port}>{BAUD_RATES.map((b) => <option key={b} value={b}>{b}</option>)}</select></Field>
        <Field label="Data bits" size="sm"><select className="field-input" value={o.dataBits} onChange={num('dataBits')} disabled={!!port}><option value={7}>7</option><option value={8}>8</option></select></Field>
        <Field label="Stop bits" size="sm"><select className="field-input" value={o.stopBits} onChange={num('stopBits')} disabled={!!port}><option value={1}>1</option><option value={2}>2</option></select></Field>
        <Field label="Parity" size="sm"><select className="field-input" value={o.parity} onChange={(e) => setO({ ...o, parity: e.target.value as SerialOptions['parity'] })} disabled={!!port}><option value="none">None</option><option value="even">Even</option><option value="odd">Odd</option></select></Field>
        <Field label="Flow control" size="sm"><select className="field-input" value={o.flowControl} onChange={(e) => setO({ ...o, flowControl: e.target.value as SerialOptions['flowControl'] })} disabled={!!port}><option value="none">None</option><option value="hardware">RTS/CTS</option></select></Field>
        {port
          ? <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void disconnect()}>Disconnect</button>
          : <button type="submit" className="btn btn-primary" disabled={busy || !api}>{busy ? 'Connecting...' : 'Connect'}</button>}
      </FormBar>

      <div className="card" style={{ padding: 12 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 8 }}>
          <strong>Response</strong>
          <StatusBadge tone={port ? 'green' : 'grey'}>{port ? 'Connected' : 'Not connected'}</StatusBadge>
          <label style={{ marginLeft: 'auto' }}><input type="checkbox" checked={hex} onChange={(e) => setHex(e.target.checked)} /> Show hex</label>
          <button type="button" className="btn btn-secondary" onClick={() => setLines([])}>Clear</button>
        </div>
        <pre className="serial-log" style={{ minHeight: 260, maxHeight: 420, overflow: 'auto', margin: 0, whiteSpace: 'pre-wrap' }}>
          {lines.length === 0 ? 'Nothing received yet.' : lines.map((l, i) => <div key={i}>{`${l.at} ${l.dir === 'rx' ? '<-' : l.dir === 'tx' ? '->' : '**'} ${l.dir === 'info' || !hex ? l.text : l.hex}`}</div>)}
          <div ref={logEnd} />
        </pre>
        <form onSubmit={(e) => void transmit(e)} style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input className="field-input" style={{ flex: 1 }} placeholder="Command to send (use \r \n \x02 for control characters)" value={send} onChange={(e) => setSend(e.target.value)} disabled={!port} />
          <select className="field-input" value={ending} onChange={(e) => setEnding(e.target.value as LineEnding)} disabled={!port}><option value="none">No ending</option><option value="cr">CR</option><option value="lf">LF</option><option value="crlf">CR+LF</option></select>
          <button type="submit" className="btn btn-primary" disabled={!port || !send}>Send</button>
        </form>
      </div>
    </Page>
  );
}
