import { useSyncExternalStore } from 'react';
import api from './api';
import { numbersIn, portLabel, readWeight, serialApi, unescapeSend } from './serialPort';
import type { SerialOptions, SerialPortLike } from './serialPort';


/** One shared connection to the weighing indicator for the whole app (the port stays open while you move between pages). */
export interface ScaleSettings { o: SerialOptions; pick: number; reverse: boolean; startChar: string; endChar: string; consistency: number; timeoutS: number; dtr: boolean; rts: boolean }
export interface ScaleState { connected: boolean; busy: boolean; weight: number | null; stable: boolean; silent: number; frame: string; bytes: number; error: string; label: string; usbVendorId: number | null; usbProductId: number | null; enabled: boolean; loaded: boolean }
/** The unit's saved settings as the API sends them. */
export interface RemoteScale { enabled: boolean; baud_rate: number; data_bits: 7 | 8; stop_bits: 1 | 2; parity: SerialOptions['parity']; flow_control: SerialOptions['flowControl']; weight_pick: number; reverse_digits: boolean; usb_vendor_id: number | null; usb_product_id: number | null; start_char: string; end_char: string; consistency_count: number; receive_timeout_s: number; dtr: boolean; rts: boolean }

const STABLE_HOLD_MS = 5000; // unchanged this long counts as settled whatever the consistency count
const QUIET_MS = 1500;       // indicators that only send when the weight changes: unchanged and quiet this long counts as settled
export const DEFAULT_SETTINGS: ScaleSettings = { o: { baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' }, pick: 1, reverse: false, startChar: '', endChar: '\\r', consistency: 5, timeoutS: 0, dtr: true, rts: false };
const fromRemote = (r: RemoteScale): ScaleSettings => ({ o: { baudRate: r.baud_rate, dataBits: r.data_bits, stopBits: r.stop_bits, parity: r.parity, flowControl: r.flow_control }, pick: r.weight_pick, reverse: r.reverse_digits, startChar: r.start_char, endChar: r.end_char, consistency: r.consistency_count, timeoutS: r.receive_timeout_s, dtr: r.dtr, rts: r.rts });
export const toRemote = (s: ScaleSettings, enabled: boolean, usb: { vendor: number | null; product: number | null }): RemoteScale => ({ enabled, baud_rate: s.o.baudRate, data_bits: s.o.dataBits, stop_bits: s.o.stopBits, parity: s.o.parity, flow_control: s.o.flowControl, weight_pick: s.pick, reverse_digits: s.reverse, usb_vendor_id: usb.vendor, usb_product_id: usb.product, start_char: s.startChar, end_char: s.endChar, consistency_count: s.consistency, receive_timeout_s: s.timeoutS, dtr: s.dtr, rts: s.rts });

let state: ScaleState = { connected: false, busy: false, weight: null, stable: false, silent: 0, frame: '', bytes: 0, error: '', label: '', usbVendorId: null, usbProductId: null, enabled: false, loaded: false };
let settings: ScaleSettings = DEFAULT_SETTINGS; // in use now (the settings page can preview changes)
let saved: ScaleSettings = DEFAULT_SETTINGS;    // saved for the unit
let usb: { vendor: number | null; product: number | null } = { vendor: null, product: null };
let started = false;
let retry: ReturnType<typeof setInterval> | null = null;
const subs = new Set<() => void>();
const rawSubs = new Set<(b: Uint8Array) => void>();
let port: SerialPortLike | null = null;
let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
let buf = '';
let since = 0;   // when the weight last changed
let same = 0;    // how many readings in a row had this weight
let lastRx = 0;
let ticker: ReturnType<typeof setInterval> | null = null;

const set = (patch: Partial<ScaleState>) => {
  if ((Object.keys(patch) as Array<keyof ScaleState>).every((k) => state[k] === patch[k])) return;
  state = { ...state, ...patch }; subs.forEach((f) => f());
};
const accept = (weight: number | null, frame: string) => {
  if (weight === null) { set({ frame }); return; }
  if (weight === state.weight) same += 1; else { same = 1; since = Date.now(); }
  set({ weight, frame });
};
const escRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Text from the device -> complete frames (ended by the End character) -> the weight in each. Without an End character the stream is read as it comes. */
const feed = (text: string) => {
  const end = unescapeSend(settings.endChar); const start = unescapeSend(settings.startChar);
  buf += text;
  if (!end) { buf = buf.slice(-120); const r = readWeight(buf, settings.pick, settings.reverse); accept(r.weight, r.frame); return; }
  const parts = buf.split(/[\r\n]/.test(end) ? /[\r\n]+/ : new RegExp(escRe(end)));
  buf = parts.pop() ?? '';
  if (buf.length > 300) buf = ''; // the End character never comes: do not collect forever
  for (const part of parts) {
    let f = part;
    if (start) { const i = f.lastIndexOf(start); if (i >= 0) f = f.slice(i + start.length); }
    if (!f.trim()) continue;
    accept(numbersIn(f, settings.reverse)[settings.pick - 1] ?? null, f);
  }
};
const tick = () => {
  const now = Date.now();
  const silent = lastRx ? now - lastRx : 0;
  if (state.connected && settings.timeoutS > 0 && lastRx && silent > settings.timeoutS * 1000 && state.weight !== null) { set({ weight: null, stable: false, silent: Math.floor(silent / 1000) }); return; }
  const unchanged = now - since;
  const stable = state.connected && state.weight !== null && (same >= settings.consistency || unchanged >= STABLE_HOLD_MS || (silent >= QUIET_MS && unchanged >= QUIET_MS));
  set({ stable, silent: silent >= 3000 ? Math.floor(silent / 1000) : 0 });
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
        lastRx = Date.now();
        rawSubs.forEach((f) => f(value));
        set({ bytes: state.bytes + value.length });
        feed(Array.from(value, (b) => String.fromCharCode(b)).join(''));
      }
    } finally { r.releaseLock(); }
  } catch (err) { set({ error: `Connection lost: ${err instanceof Error ? err.message : String(err)}` }); }
  reader = null;
  try { await p.close(); } catch { /* already closed or device removed */ }
  port = null;
  if (ticker) { clearInterval(ticker); ticker = null; }
  set({ connected: false, weight: null, stable: false, silent: 0 });
}

export const scale = {
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
  getState: () => state,
  onRaw: (f: (b: Uint8Array) => void) => { rawSubs.add(f); return () => { rawSubs.delete(f); }; },
  /** The unit's saved settings. */
  getSettings: () => saved,
  /** Try other framing / reading values on the live connection without saving them (the settings page). */
  preview: (p: Partial<Pick<ScaleSettings, 'pick' | 'reverse' | 'startChar' | 'endChar' | 'consistency' | 'timeoutS'>>) => { settings = { ...settings, ...p }; },
  /** Open a port (chosen by the user, or already allowed) with these settings. */
  async connect(p: SerialPortLike, s: ScaleSettings) {
    if (state.busy) return;
    set({ busy: true, error: '' });
    try {
      await scale.disconnect();
      if (p.readable) { try { await p.close(); } catch { /* ignore */ } }
      await p.open(s.o);
      try { await p.setSignals?.({ dataTerminalReady: s.dtr, requestToSend: s.rts }); } catch { /* the driver does not support it */ }
      settings = s; port = p; buf = ''; since = Date.now(); same = 0; lastRx = 0;
      const info = p.getInfo(); set({ connected: true, bytes: 0, weight: null, stable: false, silent: 0, frame: '', label: portLabel(p), usbVendorId: info.usbVendorId ?? null, usbProductId: info.usbProductId ?? null });
      ticker = setInterval(tick, 300);
      void loop(p);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name !== 'NotFoundError') set({ error: name === 'NetworkError' ? 'The port could not be opened. Close any other program using it (weighbridge software, PuTTY, another browser) and check the settings and cable.' : name === 'InvalidStateError' ? 'That port is still open in this browser. Close other tabs using it and try again.' : `Could not open the port: ${err instanceof Error ? err.message : String(err)}` });
    } finally { set({ busy: false }); }
  },
  /** Ask the user to pick the port (must be called from a click), then connect with the saved settings. */
  async pickAndConnect() { const api = serialApi(); if (!api) return; try { await scale.connect(await api.requestPort(), saved); } catch (err) { if (!(err instanceof Error && err.name === 'NotFoundError')) set({ error: `Could not open the port: ${err instanceof Error ? err.message : String(err)}` }); } },
  /** Connect without asking when this PC has already allowed the port (the unit's USB id picks it when several are allowed). */
  async autoConnect() {
    const api = serialApi();
    if (!api || state.connected || state.busy || !state.enabled) return;
    const ports = await api.getPorts();
    const match = ports.filter((p) => { const i = p.getInfo(); return usb.vendor == null || (i.usbVendorId === usb.vendor && i.usbProductId === usb.product); });
    // Several allowed ports and no USB id saved: try each and keep the one that sends data.
    if (match.length > 1) {
      for (const p of match) {
        await scale.connect(p, saved);
        if (!state.connected) continue;
        await new Promise((r) => setTimeout(r, 1500));
        if (state.bytes > 0) return;
        await scale.disconnect();
      }
    }
    if (match.length >= 1) await scale.connect(match[0], saved);
  },
  /** Load the unit's saved settings and keep trying to connect (page load, plug-in of the cable, every 10 s while not connected). Call once after sign-in. */
  async start() {
    if (started) return; started = true;
    try { scale.apply((await api.get<RemoteScale>('/scale-settings')).data); } catch { /* not signed in yet or offline: try again on the next start */ started = false; return; }
    void scale.autoConnect();
    const sapi = serialApi();
    (sapi as unknown as EventTarget | null)?.addEventListener?.('connect', () => { void scale.autoConnect(); });
    retry = setInterval(() => { if (!state.connected) void scale.autoConnect(); }, 10_000);
  },
  stop() { started = false; if (retry) { clearInterval(retry); retry = null; } },
  /** Use these saved settings (after loading them, or after admin saved them). */
  apply(r: RemoteScale) { saved = fromRemote(r); settings = saved; usb = { vendor: r.usb_vendor_id, product: r.usb_product_id }; set({ enabled: r.enabled, loaded: true }); },
  /** Save these settings for the unit (admin) and use them: a connected scale reconnects with the new serial settings. */
  async saveForUnit(next: ScaleSettings, enabled: boolean) {
    const res = (await api.put<RemoteScale>('/scale-settings', toRemote(next, enabled, { vendor: state.usbVendorId ?? usb.vendor, product: state.usbProductId ?? usb.product }))).data;
    scale.apply(res);
    if (state.connected) { await scale.disconnect(); await scale.autoConnect(); }
    return res;
  },
  async disconnect() { if (reader) { try { await reader.cancel(); } catch { /* ignore */ } } await new Promise<void>((res) => { const t = setInterval(() => { if (!port) { clearInterval(t); res(); } }, 20); setTimeout(() => { clearInterval(t); res(); }, 1500); }); },
  async write(bytes: Uint8Array) { if (!port?.writable) throw new Error('Not connected'); const w = port.writable.getWriter(); try { await w.write(bytes); } finally { w.releaseLock(); } },
  /** The weight, only when it has stayed the same for a moment. */
  take: (): number | null => (state.connected && state.stable ? state.weight : null),
};
export const useScale = (): ScaleState => useSyncExternalStore(scale.subscribe, scale.getState);
