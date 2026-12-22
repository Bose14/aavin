import { useSyncExternalStore } from 'react';
import { readWeight, serialApi } from './serialPort';
import type { SerialOptions, SerialPortLike } from './serialPort';
import { portLabel } from './serialPort';

/** One shared connection to the weighing indicator for the whole app (the port stays open while you move between pages). */
export interface ScaleSettings { o: SerialOptions; pick: number; reverse: boolean }
export interface ScaleState { connected: boolean; busy: boolean; weight: number | null; stable: boolean; frame: string; bytes: number; error: string; label: string }

export const STABLE_MS = 1500;
const NO_DATA_MS = 3000;
const KEY = 'scale.settings';
export const DEFAULT_SETTINGS: ScaleSettings = { o: { baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' }, pick: 1, reverse: false };

export const loadSettings = (): ScaleSettings => {
  try { const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ScaleSettings | null; if (s?.o?.baudRate) return s; } catch { /* no saved settings */ }
  return DEFAULT_SETTINGS;
};
const saveSettings = (s: ScaleSettings) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage blocked */ } };

let state: ScaleState = { connected: false, busy: false, weight: null, stable: false, frame: '', bytes: 0, error: '', label: '' };
let settings: ScaleSettings = loadSettings();
const subs = new Set<() => void>();
const rawSubs = new Set<(b: Uint8Array) => void>();
let port: SerialPortLike | null = null;
let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
let buf = '';
let since = 0;
let lastRx = 0;
let ticker: ReturnType<typeof setInterval> | null = null;

const set = (patch: Partial<ScaleState>) => {
  if ((Object.keys(patch) as Array<keyof ScaleState>).every((k) => state[k] === patch[k])) return;
  state = { ...state, ...patch }; subs.forEach((f) => f());
};
const reread = () => {
  const r = readWeight(buf, settings.pick, settings.reverse);
  if (r.weight !== state.weight) since = Date.now();
  set({ weight: r.weight, frame: r.frame });
};
const tick = () => {
  const now = Date.now();
  if (state.connected && lastRx && now - lastRx > NO_DATA_MS && state.weight !== null) { buf = ''; set({ weight: null, stable: false }); return; }
  set({ stable: state.connected && state.weight !== null && now - since >= STABLE_MS });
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
        buf = (buf + Array.from(value, (b) => String.fromCharCode(b)).join('')).slice(-120);
        rawSubs.forEach((f) => f(value));
        set({ bytes: state.bytes + value.length }); reread();
      }
    } finally { r.releaseLock(); }
  } catch (err) { set({ error: `Connection lost: ${err instanceof Error ? err.message : String(err)}` }); }
  reader = null;
  try { await p.close(); } catch { /* already closed or device removed */ }
  port = null;
  if (ticker) { clearInterval(ticker); ticker = null; }
  set({ connected: false, weight: null, stable: false });
}

export const scale = {
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
  getState: () => state,
  onRaw: (f: (b: Uint8Array) => void) => { rawSubs.add(f); return () => { rawSubs.delete(f); }; },
  getSettings: () => settings,
  /** Changing which number is the weight / reversed digits applies at once and is remembered. */
  setReading: (pick: number, reverse: boolean) => { settings = { ...settings, pick, reverse }; saveSettings(settings); if (state.connected) reread(); },
  /** Open a port (chosen by the user, or already allowed) with these settings. */
  async connect(p: SerialPortLike, s: ScaleSettings) {
    if (state.busy) return;
    set({ busy: true, error: '' });
    try {
      await scale.disconnect();
      if (p.readable) { try { await p.close(); } catch { /* ignore */ } }
      await p.open(s.o);
      settings = s; saveSettings(s); port = p; buf = ''; since = Date.now(); lastRx = 0;
      set({ connected: true, bytes: 0, weight: null, stable: false, frame: '', label: portLabel(p) });
      ticker = setInterval(tick, 300);
      void loop(p);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name !== 'NotFoundError') set({ error: name === 'NetworkError' ? 'The port could not be opened. Close any other program using it (weighbridge software, PuTTY, another browser) and check the settings and cable.' : name === 'InvalidStateError' ? 'That port is still open in this browser. Close other tabs using it and try again.' : `Could not open the port: ${err instanceof Error ? err.message : String(err)}` });
    } finally { set({ busy: false }); }
  },
  /** Ask the user to pick the port (must be called from a click), then connect with the saved settings. */
  async pickAndConnect() { const api = serialApi(); if (!api) return; try { await scale.connect(await api.requestPort(), settings); } catch (err) { if (!(err instanceof Error && err.name === 'NotFoundError')) set({ error: `Could not open the port: ${err instanceof Error ? err.message : String(err)}` }); } },
  /** Reconnect without asking, when exactly one port has already been allowed on this PC. */
  async autoConnect() { const api = serialApi(); if (!api || state.connected || state.busy) return; const ports = await api.getPorts(); if (ports.length === 1) await scale.connect(ports[0], settings); },
  async disconnect() { if (reader) { try { await reader.cancel(); } catch { /* ignore */ } } await new Promise<void>((res) => { const t = setInterval(() => { if (!port) { clearInterval(t); res(); } }, 20); setTimeout(() => { clearInterval(t); res(); }, 1500); }); },
  async write(bytes: Uint8Array) { if (!port?.writable) throw new Error('Not connected'); const w = port.writable.getWriter(); try { await w.write(bytes); } finally { w.releaseLock(); } },
  /** The weight, only when it has stayed the same for a moment. */
  take: (): number | null => (state.connected && state.stable ? state.weight : null),
};
export const useScale = (): ScaleState => useSyncExternalStore(scale.subscribe, scale.getState);
