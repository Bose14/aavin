import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { Field, FormBar } from '../../components/FormKit';
import { Page, PageHeader } from '../../components/PageLayout';
import { BAUD_RATES, LINE_ENDINGS, SCAN_BAUDS, SCAN_FORMATS, numbersIn, portLabel, probePort, serialApi, splitFrames, textShare, toHex, toText, unescapeSend } from '../../lib/serialPort';
import type { LineEnding, SerialOptions, SerialPortLike } from '../../lib/serialPort';

interface Line { at: string; dir: 'rx' | 'tx' | 'info'; text: string; hex: string }
const MAX_LINES = 300;
const STABLE_AFTER = 5;
const stamp = () => new Date().toLocaleTimeString('en-GB', { hour12: false });
const bytesOf = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

/** RS232 / serial test console (weighbridge, indicators, scales). Runs in the browser through the Web Serial API: the port is on the PC the browser is on. */
export default function AdminRs232() {
  const api = serialApi();
  const [o, setO] = useState<SerialOptions>({ baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' });
  const [port, setPort] = useState<SerialPortLike | null>(null);
  const [label, setLabel] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [hex, setHex] = useState(false);
  const [onlyChanges, setOnlyChanges] = useState(true);
  const [raw, setRaw] = useState(true);
  const [bytesIn, setBytesIn] = useState(0);
  const [pick, setPick] = useState(1);
  const [reverse, setReverse] = useState(false);
  const [send, setSend] = useState('');
  const [ending, setEnding] = useState<LineEnding>('crlf');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [frameCount, setFrameCount] = useState(0);
  const [live, setLive] = useState<{ frame: string; weight: number | null; same: number } | null>(null);
  const reader = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const logEnd = useRef<HTMLDivElement>(null);
  const pending = useRef('');
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef({ frame: '', weight: null as number | null, same: 0 });
  const opts = useRef({ onlyChanges, pick, reverse, raw });
  opts.current = { onlyChanges, pick, reverse, raw };
  const log = useCallback((dir: Line['dir'], text: string) => {
    setLines((cur) => [...cur, { at: stamp(), dir, text: toText(bytesOf(text)), hex: toHex(bytesOf(text)) }].slice(-MAX_LINES));
  }, []);
  const info = useCallback((text: string) => setLines((cur) => [...cur, { at: stamp(), dir: 'info' as const, text, hex: '' }].slice(-MAX_LINES)), []);
  useEffect(() => { logEnd.current?.scrollIntoView({ block: 'nearest' }); }, [lines]);

  // One complete frame from the device: read the weight from it, and log it (only when it changed, if asked).
  const onFrame = useCallback((frame: string) => {
    const nums = numbersIn(frame, opts.current.reverse);
    const weight = nums[opts.current.pick - 1] ?? null;
    const l = last.current;
    const same = frame === l.frame || (weight !== null && weight === l.weight) ? l.same + 1 : 1;
    const changed = same === 1;
    last.current = { frame, weight, same };
    setFrameCount((c) => c + 1);
    setLive({ frame, weight, same });
    if (opts.current.raw || changed || !opts.current.onlyChanges) log('rx', frame);
  }, [log]);
  const onChunk = useCallback((value: Uint8Array) => {
    setBytesIn((n) => n + value.length);
    const text = Array.from(value, (b) => String.fromCharCode(b)).join('');
    if (opts.current.raw) { onFrame(text); return; } // every chunk exactly as it arrived
    pending.current += text;
    const { frames, rest } = splitFrames(pending.current);
    pending.current = rest;
    if (rest.length > 80) { frames.push(rest); pending.current = ''; } // no line ending in a long stretch: do not wait forever
    frames.forEach(onFrame);
    if (idle.current) clearTimeout(idle.current);
    // Some indicators send no line ending: treat a pause as the end of a frame.
    if (rest.trim()) idle.current = setTimeout(() => { const f = pending.current; pending.current = ''; if (f.trim()) onFrame(f); }, 250);
  }, [onFrame]);

  const readLoop = useCallback(async (p: SerialPortLike) => {
    try {
      if (!p.readable) return;
      const r = p.readable.getReader(); reader.current = r;
      try { for (;;) { const { value, done } = await r.read(); if (done) break; if (value?.length) onChunk(value); } } finally { r.releaseLock(); }
    } catch (err) { setError(`Connection lost: ${err instanceof Error ? err.message : String(err)}`); }
    reader.current = null;
    try { await p.close(); } catch { /* already closed or device removed */ }
    setPort(null); info('Disconnected.');
  }, [onChunk, info]);

  // A port left open by an earlier visit to this page would give "port already open": close any such port.
  useEffect(() => {
    void (async () => { for (const p of (await api?.getPorts()) ?? []) { if (p.readable) { try { await p.close(); } catch { /* locked by a running reader */ } } } })();
    return () => { void reader.current?.cancel(); if (idle.current) clearTimeout(idle.current); };
  }, [api]);

  const connect = async (e: FormEvent) => {
    e.preventDefault(); if (!api || busy) return;
    setBusy(true); setError('');
    try {
      const p = await api.requestPort();
      if (p.readable) { try { await p.close(); } catch { /* ignore */ } }
      await p.open(o);
      pending.current = ''; last.current = { frame: '', weight: null, same: 0 }; setLive(null); setFrameCount(0); setBytesIn(0);
      setPort(p); setLabel(portLabel(p));
      info(`Connected ${portLabel(p)} at ${o.baudRate} baud, ${o.dataBits}${o.parity[0].toUpperCase()}${o.stopBits}, flow ${o.flowControl}. Waiting for data... (the byte counter below shows whether anything arrives)`);
      void readLoop(p);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotFoundError') return; // the picker was closed without choosing
      setError(name === 'InvalidStateError'
        ? 'That port is still open in this browser. Close other tabs showing this page, then try again.'
        : name === 'NetworkError'
          ? 'The port could not be opened. Close any other program using it (weighbridge software, PuTTY, another browser) and check the baud rate and cable.'
          : `Could not open the port: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setBusy(false); }
  };
  // Tries the common baud rates and formats and reports which of them gets readable data from the device.
  const scan = async () => {
    if (!api || busy || port) return;
    setBusy(true); setError('');
    try {
      const p = await api.requestPort();
      if (p.readable) { try { await p.close(); } catch { /* ignore */ } }
      info('Finding settings: listening 1.2 s on each combination. Keep the indicator showing a weight. This takes about a minute...');
      let best: { o: SerialOptions; n: number; share: number; sample: Uint8Array } | null = null;
      for (const baudRate of SCAN_BAUDS) for (const fmt of SCAN_FORMATS) {
        const trial: SerialOptions = { baudRate, ...fmt, flowControl: 'none' };
        const name = `${baudRate} ${fmt.dataBits}${fmt.parity[0].toUpperCase()}${fmt.stopBits}`;
        try {
          const got = await probePort(p, trial, 1200);
          const share = textShare(got);
          if (got.length) info(`${name}: ${got.length} bytes, ${Math.round(share * 100)}% readable`);
          if (got.length && (!best || share > best.share || (share === best.share && got.length > best.n))) best = { o: trial, n: got.length, share, sample: got };
        } catch (err) { info(`${name}: could not open (${err instanceof Error ? err.message : String(err)})`); if (err instanceof Error && err.name === 'NetworkError') return; }
      }
      if (best) { setO(best.o); info(`Best match: ${best.o.baudRate} baud, ${best.o.dataBits}${best.o.parity[0].toUpperCase()}${best.o.stopBits} (${Math.round(best.share * 100)}% readable). Sample: ${toText(best.sample.slice(0, 60))}. Settings are filled in - click Connect.`); }
      else info('No data on any setting. Check the cable (a crossed / null-modem cable may be needed), that the indicator is set to send (continuous / print output) and that no other program holds the port.');
    } catch (err) {
      if (!(err instanceof Error && err.name === 'NotFoundError')) setError(`Scan failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setBusy(false); }
  };
  const disconnect = async () => { try { await reader.current?.cancel(); } catch (err) { setError(`Could not close the port: ${err instanceof Error ? err.message : String(err)}`); } };

  const transmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!port?.writable || !send) return;
    const bytes = bytesOf(unescapeSend(send) + LINE_ENDINGS[ending]);
    const w = port.writable.getWriter();
    try { await w.write(bytes); log('tx', unescapeSend(send) + LINE_ENDINGS[ending]); setSend(''); } catch (err) { setError(`Could not send: ${err instanceof Error ? err.message : String(err)}`); } finally { w.releaseLock(); }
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
          : <>
            <button type="button" className="btn btn-secondary" disabled={busy || !api} onClick={() => void scan()}>Find settings</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !api}>{busy ? 'Working...' : 'Connect'}</button>
          </>}
      </FormBar>

      <div className="card" style={{ padding: 12 }}>
        <div style={{ display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: '0.8rem', opacity: 0.7 }}>Weight read from the device</div>
            <div style={{ fontSize: '2.2rem', fontWeight: 700, lineHeight: 1.2 }}>{live?.weight != null ? live.weight : '-'}</div>
          </div>
          <div>
            {live && <StatusBadge tone={live.weight == null ? 'amber' : live.same >= STABLE_AFTER ? 'green' : 'indigo'}>{live.weight == null ? 'No number in frame' : live.same >= STABLE_AFTER ? 'Stable' : 'Changing'}</StatusBadge>}
            <div style={{ fontSize: '0.8rem', opacity: 0.7, marginTop: 4 }}>Last frame: <code>{live ? toText(bytesOf(live.frame)) : '-'}</code> · {frameCount} frames · {bytesIn} bytes received</div>
          </div>
          <Field label="Weight is number no." size="sm"><select className="field-input" value={pick} onChange={(e) => setPick(Number(e.target.value))}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
          <label><input type="checkbox" checked={reverse} onChange={(e) => setReverse(e.target.checked)} /> Digits are reversed</label>
        </div>
      </div>

      <div className="card" style={{ padding: 12 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 8 }}>
          <strong>Response</strong>
          <StatusBadge tone={port ? 'green' : 'grey'}>{port ? 'Connected' : 'Not connected'}</StatusBadge>
          <label style={{ marginLeft: 'auto' }}><input type="checkbox" checked={raw} onChange={(e) => setRaw(e.target.checked)} /> Raw (every chunk)</label>
          <label><input type="checkbox" checked={onlyChanges} disabled={raw} onChange={(e) => setOnlyChanges(e.target.checked)} /> Log only changes</label>
          <label><input type="checkbox" checked={hex} onChange={(e) => setHex(e.target.checked)} /> Show hex</label>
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
