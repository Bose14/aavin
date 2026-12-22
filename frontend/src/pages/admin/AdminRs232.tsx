import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { Field } from '../../components/FormKit';
import { Page, PageHeader } from '../../components/PageLayout';
import { BAUD_RATES, LINE_ENDINGS, SCAN_BAUDS, SCAN_FORMATS, numbersIn, probePort, serialApi, serialPolicyReg, textShare, toHex, toText, unescapeSend } from '../../lib/serialPort';
import type { LineEnding, SerialOptions } from '../../lib/serialPort';
import { DEFAULT_SETTINGS, scale, useScale } from '../../lib/scale';
import type { ScaleSettings } from '../../lib/scale';
import { getApiErrorMessage } from '../../lib/api';

interface Line { at: string; dir: 'rx' | 'tx' | 'info'; text: string; hex: string }
const MAX_LINES = 300;
const stamp = () => new Date().toLocaleTimeString('en-GB', { hour12: false });
const bytesOf = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const fmtName = (o: SerialOptions) => `${o.baudRate} ${o.dataBits}${o.parity[0].toUpperCase()}${o.stopBits}`;
const hexId = (n: number) => n.toString(16).padStart(4, '0');
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px 24px', alignItems: 'end' } as const;

/** WeighBridge settings (RS232 indicator), set once for the dairy unit and used by every PC that does weighments: Apply saves them, and the
 *  gross / tare / vehicle weighment forms then connect by themselves and get a Get weight button. The Test section below tries a port with the form's values. */
export default function AdminRs232() {
  const api = serialApi();
  const s = useScale();
  const [f, setF] = useState<ScaleSettings>(() => scale.getSettings());
  const [enabled, setEnabled] = useState(() => scale.getState().enabled);
  const [lines, setLines] = useState<Line[]>([]);
  const [hex, setHex] = useState(false);
  const [send, setSend] = useState('');
  const [ending, setEnding] = useState<LineEnding>('crlf');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const logEnd = useRef<HTMLDivElement>(null);
  const add = useCallback((dir: Line['dir'], text: string) => setLines((cur) => [...cur, { at: stamp(), dir, text: dir === 'info' ? text : toText(bytesOf(text)), hex: dir === 'info' ? '' : toHex(bytesOf(text)) }].slice(-MAX_LINES)), []);
  useEffect(() => { logEnd.current?.scrollIntoView({ block: 'nearest' }); }, [lines]);
  useEffect(() => scale.onRaw((b) => add('rx', Array.from(b, (x) => String.fromCharCode(x)).join(''))), [add]);
  const wasConnected = useRef(s.connected);
  useEffect(() => { if (wasConnected.current && !s.connected) add('info', 'Disconnected.'); wasConnected.current = s.connected; }, [s.connected, add]);
  // The saved settings arrive after sign-in: show them (unless the form is being used to test a connection).
  const reload = useCallback(() => { setF(scale.getSettings()); setEnabled(scale.getState().enabled); setNote(''); setError(''); }, []);
  useEffect(() => { if (s.loaded && !scale.getState().connected) reload(); }, [s.loaded, reload]);

  // What is typed in the form applies to the live reading at once (not saved until Apply).
  useEffect(() => { scale.preview({ pick: f.pick, reverse: f.reverse, startChar: f.startChar, endChar: f.endChar, consistency: f.consistency, timeoutS: f.timeoutS }); }, [f.pick, f.reverse, f.startChar, f.endChar, f.consistency, f.timeoutS]);
  const [allowed, setAllowed] = useState<number | null>(null);
  useEffect(() => { void api?.getPorts().then((p) => setAllowed(p.length)); }, [api, s.connected]);
  const downloadReg = () => {
    const url = URL.createObjectURL(new Blob([serialPolicyReg(window.location.origin, scale.usbId())], { type: 'text/plain' }));
    const a = document.createElement('a'); a.href = url; a.download = 'allow-serial-port.reg'; a.click(); URL.revokeObjectURL(url);
  };
  const setO = (p: Partial<SerialOptions>) => setF((c) => ({ ...c, o: { ...c.o, ...p } }));
  const num = (v: string, min: number, max: number, dflt: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; };

  // Apply saves the form for the unit. If the scale is not connected yet, the browser's port list opens once so the port can be chosen; after that it connects by itself.
  const apply = async () => {
    setSaving(true); setError(''); setNote('');
    try {
      if (!scale.getState().connected && api) {
        try { const p = await api.requestPort(); await scale.connect(p, f); } catch (err) { if (!(err instanceof Error && err.name === 'NotFoundError')) throw err; }
      }
      const r = await scale.saveForUnit(f, enabled);
      setNote(`Saved: ${r.baud_rate} baud, ${r.data_bits}${r.parity[0].toUpperCase()}${r.stop_bits}${r.enabled ? ', connects automatically' : ', automatic connection is off'}.`);
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save the settings.')); } finally { setSaving(false); }
  };
  const connect = async (e: FormEvent) => {
    e.preventDefault(); if (!api || s.busy) return;
    setError('');
    try {
      const p = await api.requestPort();
      await scale.connect(p, f);
      if (scale.getState().connected) add('info', `Connected ${scale.getState().label} at ${fmtName(f.o)}. Check the weight, then Apply.`);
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
      if (best) { setO(best.o); add('info', `Best match: ${fmtName(best.o)} (${Math.round(best.share * 100)}% readable). Sample: ${toText(best.sample.slice(0, 60))}. Settings are filled in - click Select port & Connect.`); }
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
  const busy = s.busy || scanning;

  const statusText = s.connected ? `Connected (${s.label})` : s.needsPick ? 'Several serial ports on this PC: click Apply (or Choose port) and select the weighbridge port once.' : enabled ? 'Not connected.' : 'Automatic connection is off.';

  return (
    <Page>
      <PageHeader title="WeighBridge (RS232)" subtitle="Enter the indicator's settings once and click Apply. It is saved for this unit and connects by itself from then on. Works in Chrome or Edge on the PC the indicator is plugged into." />
      {!api && <ErrorBanner message="This browser cannot open serial ports. Use Google Chrome or Microsoft Edge on a PC (HTTPS page)." />}
      {(error || s.error) && <ErrorBanner message={error || s.error} />}

      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ fontSize: '1rem', margin: 0 }}>WeighBridge 1</h2>
          <StatusBadge tone={s.connected ? 'green' : 'grey'}>{s.connected ? 'Connected' : 'Not connected'}</StatusBadge>
          {s.connected && <strong>{s.weight ?? '-'} kg</strong>}
        </div>
        <div style={grid}>
          <Field label="COM port">
            <span style={{ display: 'flex', gap: 8, minWidth: 0 }}>
              <input className="field-input" style={{ flex: 1, minWidth: 0 }} value={s.connected ? s.label : s.usbVendorId != null ? `USB ${hexId(s.usbVendorId)}:${hexId(s.usbProductId ?? 0)} (saved)` : 'Choose when you click Apply'} readOnly />
              <button type="button" className="btn btn-secondary" style={{ flexShrink: 0, whiteSpace: 'nowrap' }} disabled={busy || !api} onClick={(e) => void connect(e)}>Choose port</button>
            </span>
          </Field>
          <Field label="Baud rate"><select className="field-input" value={f.o.baudRate} onChange={(e) => setO({ baudRate: Number(e.target.value) })}>{BAUD_RATES.map((b) => <option key={b} value={b}>{b}</option>)}</select></Field>
          <Field label="Parity"><select className="field-input" value={f.o.parity} onChange={(e) => setO({ parity: e.target.value as SerialOptions['parity'] })}><option value="none">None</option><option value="even">Even</option><option value="odd">Odd</option></select></Field>
          <Field label="Flow control mode / Handshaking"><select className="field-input" value={f.o.flowControl} onChange={(e) => setO({ flowControl: e.target.value as SerialOptions['flowControl'] })}><option value="none">None</option><option value="hardware">RTS/CTS</option></select></Field>
          <Field label="Data bits"><select className="field-input" value={f.o.dataBits} onChange={(e) => setO({ dataBits: Number(e.target.value) as 7 | 8 })}><option value={7}>7</option><option value={8}>8</option></select></Field>
          <Field label="Stop bits"><select className="field-input" value={f.o.stopBits} onChange={(e) => setO({ stopBits: Number(e.target.value) as 1 | 2 })}><option value={1}>1</option><option value={2}>2</option></select></Field>
          <Field label="Start character"><input className="field-input" value={f.startChar} onChange={(e) => setF({ ...f, startChar: e.target.value })} placeholder="none" maxLength={12} /></Field>
          <Field label="End character"><input className="field-input" value={f.endChar} onChange={(e) => setF({ ...f, endChar: e.target.value })} placeholder="\r" maxLength={12} /></Field>
          <Field label="Consistency count"><input className="field-input" inputMode="numeric" value={f.consistency} onChange={(e) => setF({ ...f, consistency: num(e.target.value, 1, 1000, 5) })} /></Field>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center', minHeight: 34 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}><input type="checkbox" checked={f.dtr} onChange={(e) => setF({ ...f, dtr: e.target.checked })} /> DTR enable</label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}><input type="checkbox" checked={f.rts} onChange={(e) => setF({ ...f, rts: e.target.checked })} /> RTS enable</label>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 16, paddingTop: 12, borderTop: '1px solid #e2e8f0' }}>
          <label><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> <strong>Enable WeighBridge 1</strong></label>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void apply()}>{saving ? 'Saving...' : 'Apply'}</button>
          <button type="button" className="btn btn-secondary" disabled={saving} onClick={reload}>Cancel</button>
          <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => setF({ ...DEFAULT_SETTINGS })}>Defaults</button>
        </div>
        <div style={{ marginTop: 8, fontSize: '0.85rem', opacity: 0.85 }}>{note || statusText}</div>
      </div>

      <details className="card" style={{ padding: 12 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Test and troubleshooting (not needed for daily use)</summary>

        <div style={{ marginTop: 12, ...grid }}>
          <Field label="Weight is number no. in the line"><select className="field-input" value={f.pick} onChange={(e) => setF({ ...f, pick: Number(e.target.value) })}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
          <Field label="Receive timeout (seconds, 0 = keep last reading)"><input className="field-input" inputMode="numeric" value={f.timeoutS} onChange={(e) => setF({ ...f, timeoutS: num(e.target.value, 0, 3600, 0) })} /></Field>
          <label style={{ paddingBottom: 6 }}><input type="checkbox" checked={f.reverse} onChange={(e) => setF({ ...f, reverse: e.target.checked })} /> Digits are reversed</label>
        </div>
        <p style={{ fontSize: '0.8rem', opacity: 0.75, margin: '4px 0 0' }}>These apply to the live reading below at once; click Apply above to keep them.</p>

        <div style={{ marginTop: 14 }}>
          <strong>Connect without any click on this PC</strong>
          <p style={{ margin: '6px 0', fontSize: '0.9rem' }}>
            {allowed === null ? '' : allowed > 0 ? `This PC has ${allowed} port(s) allowed for this site.` : 'No port is allowed for this site on this PC yet.'} Run the downloaded file once as administrator (right-click, Run as administrator, Yes), then close and reopen Chrome / Edge. It lets this site use only the indicator's adapter{scale.usbId() ? ` (USB ${hexId(scale.usbId()!.vendor)}:${hexId(scale.usbId()!.product)})` : ''}, so there is one port and it connects every time.
          </p>
          <button type="button" className="btn btn-secondary" onClick={downloadReg}>Download allow-serial-port.reg</button>
          <span style={{ fontSize: '0.8rem', opacity: 0.75, marginLeft: 10 }}>For {window.location.origin}. Check at chrome://policy.</span>
        </div>

        <div style={{ marginTop: 14, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <strong>Test</strong>
          {s.connected
            ? <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void scale.disconnect()}>Disconnect</button>
            : <>
              <button type="button" className="btn btn-primary" disabled={busy || !api} onClick={(e) => void connect(e)}>{s.busy ? 'Working...' : 'Select port & Connect'}</button>
              <button type="button" className="btn btn-secondary" disabled={busy || !api} onClick={() => void scan()}>{scanning ? 'Scanning...' : 'Find settings'}</button>
            </>}
        </div>

        <div style={{ marginTop: 12, display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: '0.8rem', opacity: 0.7 }}>Weight read from the device</div>
            <div style={{ fontSize: '2rem', fontWeight: 700, lineHeight: 1.2 }}>{s.weight ?? '-'}</div>
          </div>
          <div>
            {s.connected && <StatusBadge tone={s.weight == null ? 'amber' : s.stable ? 'green' : 'indigo'}>{s.weight == null ? 'No reading' : s.stable ? 'Stable' : 'Settling...'}</StatusBadge>}
            <div style={{ fontSize: '0.85rem', opacity: 0.75, marginTop: 4 }}>Last line: <code>{s.frame ? toText(bytesOf(s.frame)) : '-'}</code> · {s.bytes} bytes received{s.silent > 0 ? ` · nothing new for ${s.silent} s` : ''}</div>
          </div>
        </div>
        {s.frame && (
          <div style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.85rem' }}>Numbers in the last line - click the one that is the weight:</span>
            {numbersIn(s.frame, f.reverse).slice(0, 6).map((n, i) => (
              <button key={i} type="button" className={`btn ${f.pick === i + 1 ? 'btn-primary' : 'btn-secondary'}`} style={{ padding: '2px 10px' }} onClick={() => setF({ ...f, pick: i + 1 })}>{i + 1}: {n}</button>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', gap: 12, alignItems: 'center', margin: '14px 0 8px' }}>
          <strong>Response</strong>
          <label style={{ marginLeft: 'auto' }}><input type="checkbox" checked={hex} onChange={(e) => setHex(e.target.checked)} /> Show hex</label>
          <button type="button" className="btn btn-secondary" onClick={() => setLines([])}>Clear</button>
        </div>
        <pre className="serial-log" style={{ minHeight: 200, maxHeight: 340, overflow: 'auto', margin: 0, whiteSpace: 'pre-wrap' }}>
          {lines.length === 0 ? 'Nothing received yet.' : lines.map((l, i) => <div key={i}>{`${l.at} ${l.dir === 'rx' ? '<-' : l.dir === 'tx' ? '->' : '**'} ${l.dir === 'info' || !hex ? l.text : l.hex}`}</div>)}
          <div ref={logEnd} />
        </pre>
        <form onSubmit={(e) => void transmit(e)} style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          <input className="field-input" style={{ flex: '1 1 200px', minWidth: 0 }} placeholder="Command to send (use \r \n \x02 for control characters)" value={send} onChange={(e) => setSend(e.target.value)} disabled={!s.connected} />
          <select className="field-input" value={ending} onChange={(e) => setEnding(e.target.value as LineEnding)} disabled={!s.connected}><option value="none">No ending</option><option value="cr">CR</option><option value="lf">LF</option><option value="crlf">CR+LF</option></select>
          <button type="submit" className="btn btn-primary" disabled={!s.connected || !send}>Send</button>
        </form>
      </details>
    </Page>
  );
}
