import { useSyncExternalStore } from 'react';
import { portLabel, serialApi, toHex, toText } from './serialPort';
import type { SerialOptions, SerialPortLike } from './serialPort';

/**
 * One shared connection to the QC milk analyzer (COM port through the serial splitter) for the whole app.
 * Unlike the weighbridge, a sample sends several values together, so what arrives is kept as records: bytes that come close together
 * form one record (one sample's printout). Settings and the chosen port are kept on this PC only (the analyzer is plugged into one PC).
 */
export interface AnalyzerSettings { o: SerialOptions; enabled: boolean; dtr: boolean; rts: boolean }
export interface AnalyzerRecord { id: number; at: string; bytes: number; text: string; hex: string }
export interface AnalyzerState { connected: boolean; busy: boolean; error: string; label: string; bytes: number; records: AnalyzerRecord[]; needsPick: boolean }

export const DEFAULT_ANALYZER: AnalyzerSettings = { o: { baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' }, enabled: true, dtr: true, rts: false };
const SETTINGS_KEY = 'analyzer.settings';
const PORT_KEY = 'analyzer.port';
const GAP_MS = 600;      // quiet this long ends a record
const MAX_RECORDS = 200;

let state: AnalyzerState = { connected: false, busy: false, error: '', label: '', bytes: 0, records: [], needsPick: false };
let port: SerialPortLike | null = null;
let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
let pending: number[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let seq = 0;
let started = false;
let retry: ReturnType<typeof setInterval> | null = null;
let autoBusy = false;
const subs = new Set<() => void>();
const set = (patch: Partial<AnalyzerState>) => { state = { ...state, ...patch }; subs.forEach((f) => f()); };

const load = (): AnalyzerSettings => { try { const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as AnalyzerSettings | null; return s?.o ? { ...DEFAULT_ANALYZER, ...s } : DEFAULT_ANALYZER; } catch { return DEFAULT_ANALYZER; } };
const idsOf = (p: SerialPortLike) => { const i = p.getInfo(); return { vendor: i.usbVendorId ?? null, product: i.usbProductId ?? null }; };
interface PortMark { vendor: number | null; product: number | null; index: number }
const loadMark = (): PortMark | null => { try { const m = JSON.parse(localStorage.getItem(PORT_KEY) ?? 'null') as PortMark | null; return m && typeof m.index === 'number' ? m : null; } catch { return null; } };
async function rememberPort(p: SerialPortLike) {
  try {
    const all = (await serialApi()?.getPorts()) ?? [];
    const me = idsOf(p);
    const same = all.filter((q) => { const i = idsOf(q); return i.vendor === me.vendor && i.product === me.product; });
    localStorage.setItem(PORT_KEY, JSON.stringify({ ...me, index: Math.max(0, same.indexOf(p)) }));
  } catch { /* storage blocked: the port is asked for again next time */ }
}

const flush = () => {
  flushTimer = null;
  if (!pending.length) return;
  const b = Uint8Array.from(pending); pending = [];
  const rec: AnalyzerRecord = { id: ++seq, at: new Date().toLocaleTimeString('en-GB', { hour12: false }), bytes: b.length, text: toText(b), hex: toHex(b) };
  set({ records: [...state.records, rec].slice(-MAX_RECORDS) });
};

async function loop(p: SerialPortLike) {
  try {
    if (!p.readable) return;
    const r = p.readable.getReader(); reader = r;
    try {
      for (;;) {
        const { value, done } = await r.read();
        if (done) break;
        if (!value?.length) continue;
        pending.push(...value);
        set({ bytes: state.bytes + value.length });
        if (flushTimer) clearTimeout(flushTimer);
        flushTimer = setTimeout(flush, GAP_MS);
      }
    } finally { r.releaseLock(); }
  } catch (err) { set({ error: `Connection lost: ${err instanceof Error ? err.message : String(err)}` }); }
  reader = null;
  if (flushTimer) { clearTimeout(flushTimer); flush(); }
  try { await p.close(); } catch { /* already closed or device removed */ }
  port = null;
  set({ connected: false });
}

export const analyzer = {
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
  getState: () => state,
  getSettings: load,
  saveSettings: (s: AnalyzerSettings) => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* storage blocked */ } },
  clear: () => set({ records: [], bytes: 0 }),
  async connect(p: SerialPortLike, s: AnalyzerSettings) {
    if (state.busy) return;
    set({ busy: true, error: '' });
    try {
      await analyzer.disconnect();
      if (p.readable) { try { await p.close(); } catch { /* ignore */ } }
      await p.open(s.o);
      try { await p.setSignals?.({ dataTerminalReady: s.dtr, requestToSend: s.rts }); } catch { /* the driver does not support it */ }
      port = p; pending = [];
      set({ connected: true, label: portLabel(p), needsPick: false });
      void rememberPort(p);
      void loop(p);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name !== 'NotFoundError') set({ error: name === 'NetworkError' ? 'The port could not be opened. Close any other program using it and check the settings and cable.' : name === 'InvalidStateError' ? 'That port is already open in this browser (is it the weighbridge port?).' : `Could not open the port: ${err instanceof Error ? err.message : String(err)}` });
    } finally { set({ busy: false }); }
  },
  async pickAndConnect(s: AnalyzerSettings) { const api = serialApi(); if (!api) return; try { await analyzer.connect(await api.requestPort(), s); } catch (err) { if (!(err instanceof Error && err.name === 'NotFoundError')) set({ error: `Could not open the port: ${err instanceof Error ? err.message : String(err)}` }); } },
  /** Only the port chosen before on this PC is opened: it never guesses among several ports (the weighbridge may be one of them). */
  async autoConnect() {
    const api = serialApi(); const s = load();
    if (!api || state.connected || state.busy || !s.enabled || autoBusy) return;
    autoBusy = true;
    try {
      const mark = loadMark(); if (!mark) return;
      const mine = (await api.getPorts()).filter((p) => { const i = idsOf(p); return i.vendor === mark.vendor && i.product === mark.product; })[mark.index];
      if (mine) await analyzer.connect(mine, s);
    } finally { autoBusy = false; }
  },
  start() {
    if (started) return; started = true;
    void analyzer.autoConnect();
    (serialApi() as unknown as EventTarget | null)?.addEventListener?.('connect', () => { void analyzer.autoConnect(); });
    retry = setInterval(() => { if (!state.connected) void analyzer.autoConnect(); }, 10_000);
  },
  stop() { started = false; if (retry) { clearInterval(retry); retry = null; } },
  async disconnect() { if (reader) { try { await reader.cancel(); } catch { /* ignore */ } } await new Promise<void>((res) => { const t = setInterval(() => { if (!port) { clearInterval(t); res(); } }, 20); setTimeout(() => { clearInterval(t); res(); }, 1500); }); },
  async write(bytes: Uint8Array) { if (!port?.writable) throw new Error('Not connected'); const w = port.writable.getWriter(); try { await w.write(bytes); } finally { w.releaseLock(); } },
};
export const useAnalyzer = (): AnalyzerState => useSyncExternalStore(analyzer.subscribe, analyzer.getState);
