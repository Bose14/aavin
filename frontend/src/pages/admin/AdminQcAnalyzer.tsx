import { useState } from 'react';
import type { FormEvent } from 'react';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { Field } from '../../components/FormKit';
import { Page, PageHeader } from '../../components/PageLayout';
import { BAUD_RATES, LINE_ENDINGS, serialApi, unescapeSend } from '../../lib/serialPort';
import type { LineEnding, SerialOptions } from '../../lib/serialPort';
import { DEFAULT_ANALYZER, analyzer, useAnalyzer } from '../../lib/analyzer';
import type { AnalyzerSettings } from '../../lib/analyzer';

const bytesOf = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px 24px', alignItems: 'end' } as const;

/** QC analyzer (COM port behind the serial splitter). Set the port once; it connects by itself on this PC. A sample sends several values together,
 *  so each printout is kept as one record. The records show exactly what the machine sends (used to map the values to the QC entry). */
export default function AdminQcAnalyzer() {
  const api = serialApi();
  const a = useAnalyzer();
  const [f, setF] = useState<AnalyzerSettings>(() => analyzer.getSettings());
  const [hex, setHex] = useState(false);
  const [send, setSend] = useState('');
  const [ending, setEnding] = useState<LineEnding>('crlf');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const setO = (p: Partial<SerialOptions>) => setF((c) => ({ ...c, o: { ...c.o, ...p } }));
  const last = a.records[a.records.length - 1];

  const apply = async () => {
    setError(''); analyzer.saveSettings(f); setNote('Saved on this PC.');
    if (a.connected) await analyzer.disconnect();
    if (api) { await analyzer.autoConnect(); if (!analyzer.getState().connected && f.enabled) await analyzer.pickAndConnect(f); }
  };
  const connect = async (e: FormEvent) => { e.preventDefault(); setError(''); analyzer.saveSettings(f); await analyzer.pickAndConnect(f); };
  const transmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!a.connected || !send) return;
    try { await analyzer.write(bytesOf(unescapeSend(send) + LINE_ENDINGS[ending])); setSend(''); } catch (err) { setError(`Could not send: ${err instanceof Error ? err.message : String(err)}`); }
  };
  const logText = () => a.records.map((r) => `[${r.at}] ${hex ? r.hex : r.text}`).join('\n');
  const download = () => {
    const url = URL.createObjectURL(new Blob([a.records.map((r) => `[${r.at}] ${r.bytes} bytes\n${r.text}\n${r.hex}\n`).join('\n')], { type: 'text/plain' }));
    const el = document.createElement('a'); el.href = url; el.download = 'qc-analyzer-log.txt'; el.click(); URL.revokeObjectURL(url);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(logText()); setNote('Copied.'); } catch { setError('Could not copy.'); } };

  return (
    <Page>
      <PageHeader title="QC Analyzer (COM port)" subtitle="Connect the milk analyzer's COM port once on the QC PC. Each sample's printout is kept as a record. Works in Chrome or Edge on the PC the analyzer is connected to." />
      {!api && <ErrorBanner message="This browser cannot open serial ports. Use Google Chrome or Microsoft Edge on a PC (HTTPS page)." />}
      {(error || a.error) && <ErrorBanner message={error || a.error} />}

      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ fontSize: '1rem', margin: 0 }}>Milk analyzer</h2>
          <StatusBadge tone={a.connected ? 'green' : 'grey'}>{a.connected ? `Connected (${a.label})` : 'Not connected'}</StatusBadge>
          <span style={{ fontSize: '0.85rem', opacity: 0.75 }}>{a.bytes} bytes · {a.records.length} records</span>
        </div>
        <div style={grid}>
          <Field label="Baud rate"><select className="field-input" value={f.o.baudRate} onChange={(e) => setO({ baudRate: Number(e.target.value) })}>{BAUD_RATES.map((b) => <option key={b} value={b}>{b}</option>)}</select></Field>
          <Field label="Parity"><select className="field-input" value={f.o.parity} onChange={(e) => setO({ parity: e.target.value as SerialOptions['parity'] })}><option value="none">None</option><option value="even">Even</option><option value="odd">Odd</option></select></Field>
          <Field label="Data bits"><select className="field-input" value={f.o.dataBits} onChange={(e) => setO({ dataBits: Number(e.target.value) as 7 | 8 })}><option value={7}>7</option><option value={8}>8</option></select></Field>
          <Field label="Stop bits"><select className="field-input" value={f.o.stopBits} onChange={(e) => setO({ stopBits: Number(e.target.value) as 1 | 2 })}><option value={1}>1</option><option value={2}>2</option></select></Field>
          <Field label="Flow control"><select className="field-input" value={f.o.flowControl} onChange={(e) => setO({ flowControl: e.target.value as SerialOptions['flowControl'] })}><option value="none">None</option><option value="hardware">RTS/CTS</option></select></Field>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center', minHeight: 34 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}><input type="checkbox" checked={f.dtr} onChange={(e) => setF({ ...f, dtr: e.target.checked })} /> DTR enable</label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}><input type="checkbox" checked={f.rts} onChange={(e) => setF({ ...f, rts: e.target.checked })} /> RTS enable</label>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 16, paddingTop: 12, borderTop: '1px solid #e2e8f0' }}>
          <label><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> <strong>Connect automatically on this PC</strong></label>
          <button type="button" className="btn btn-primary" disabled={a.busy || !api} onClick={() => void apply()}>Apply</button>
          {a.connected
            ? <button type="button" className="btn btn-danger" disabled={a.busy} onClick={() => void analyzer.disconnect()}>Disconnect</button>
            : <button type="button" className="btn btn-secondary" disabled={a.busy || !api} onClick={(e) => void connect(e)}>{a.busy ? 'Working...' : 'Select port & Connect'}</button>}
          <button type="button" className="btn btn-secondary" onClick={() => setF({ ...DEFAULT_ANALYZER })}>Defaults</button>
        </div>
        <div style={{ marginTop: 8, fontSize: '0.85rem', opacity: 0.85 }}>{note || (a.connected ? 'Run a sample on the analyzer: its printout appears below.' : 'Choose the analyzer port (COM3) once. This PC remembers it and connects by itself.')}</div>
      </div>

      <div className="card" style={{ padding: 12 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
          <strong>Received from the analyzer</strong>
          <label style={{ marginLeft: 'auto' }}><input type="checkbox" checked={hex} onChange={(e) => setHex(e.target.checked)} /> Show hex</label>
          <button type="button" className="btn btn-secondary" disabled={!a.records.length} onClick={() => void copy()}>Copy</button>
          <button type="button" className="btn btn-secondary" disabled={!a.records.length} onClick={download}>Download log</button>
          <button type="button" className="btn btn-secondary" onClick={() => analyzer.clear()}>Clear</button>
        </div>
        {last && <div style={{ fontSize: '0.85rem', marginBottom: 8 }}>Last record at {last.at}: {last.bytes} bytes</div>}
        <pre className="serial-log" style={{ minHeight: 200, maxHeight: 380, overflow: 'auto', margin: 0, whiteSpace: 'pre-wrap' }}>
          {a.records.length === 0 ? 'Nothing received yet.' : a.records.map((r) => <div key={r.id} style={{ marginBottom: 8 }}>{`[${r.at}] ${r.bytes} bytes\n${hex ? r.hex : r.text}`}</div>)}
        </pre>
        <form onSubmit={(e) => void transmit(e)} style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          <input className="field-input" style={{ flex: '1 1 200px', minWidth: 0 }} placeholder="Command to send (use \r \n \x02 for control characters)" value={send} onChange={(e) => setSend(e.target.value)} disabled={!a.connected} />
          <select className="field-input" value={ending} onChange={(e) => setEnding(e.target.value as LineEnding)} disabled={!a.connected}><option value="none">No ending</option><option value="cr">CR</option><option value="lf">LF</option><option value="crlf">CR+LF</option></select>
          <button type="submit" className="btn btn-primary" disabled={!a.connected || !send}>Send</button>
        </form>
      </div>
    </Page>
  );
}
