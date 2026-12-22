/** Minimal Web Serial API (Chrome / Edge) typing and helpers; the DOM lib does not ship them. */
export interface SerialOptions { baudRate: number; dataBits: 7 | 8; stopBits: 1 | 2; parity: 'none' | 'even' | 'odd'; flowControl: 'none' | 'hardware' }
export interface SerialPortLike {
  open(o: SerialOptions): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo(): { usbVendorId?: number; usbProductId?: number };
  setSignals?(o: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
}
export interface SerialApi { requestPort(): Promise<SerialPortLike>; getPorts(): Promise<SerialPortLike[]> }

export const BAUD_RATES = [300, 600, 1200, 2400, 4800, 9600, 14400, 19200, 38400, 57600, 115200] as const;
export const LINE_ENDINGS = { none: '', cr: '\r', lf: '\n', crlf: '\r\n' } as const;
export type LineEnding = keyof typeof LINE_ENDINGS;

export const serialApi = (): SerialApi | null => (typeof navigator !== 'undefined' && 'serial' in navigator ? (navigator as unknown as { serial: SerialApi }).serial : null);

/** Bytes as "48 65 6C 6C 6F". */
export const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0').toUpperCase()).join(' ');
/** Bytes as readable text; control characters are shown as <CR>, <LF> ... so nothing is hidden. */
export const toText = (b: Uint8Array) => {
  const names: Record<number, string> = { 0: '<NUL>', 2: '<STX>', 3: '<ETX>', 4: '<EOT>', 5: '<ENQ>', 6: '<ACK>', 10: '<LF>\n', 13: '<CR>', 21: '<NAK>' };
  return Array.from(b, (x) => names[x] ?? (x >= 32 && x < 127 ? String.fromCharCode(x) : `<${x.toString(16).padStart(2, '0').toUpperCase()}>`)).join('');
};
/** Turns "\\r\\n", "\\x02" typed in the send box into real characters. */
export const unescapeSend = (s: string) => s.replace(/\\(r|n|t|\\|x[0-9a-fA-F]{2})/g, (_m, c: string) => (c === 'r' ? '\r' : c === 'n' ? '\n' : c === 't' ? '\t' : c === '\\' ? '\\' : String.fromCharCode(parseInt(c.slice(1), 16))));
export const portLabel = (p: SerialPortLike) => { const i = p.getInfo(); return i.usbVendorId != null ? `USB ${i.usbVendorId.toString(16).padStart(4, '0')}:${(i.usbProductId ?? 0).toString(16).padStart(4, '0')}` : 'Serial port (COM / tty)'; };

/** Splits the received text into complete frames (ended by CR, LF or ETX); `rest` is the unfinished part. STX is dropped. */
export const splitFrames = (buf: string): { frames: string[]; rest: string } => {
  const parts = buf.replace(/\x02/g, '').split(/[\r\n\x03]+/);
  const rest = parts.pop() ?? '';
  return { frames: parts.filter((p) => p.trim() !== ''), rest };
};
/** Numbers in a frame, in order: "ST,GS,  12.50kg" gives [12.5]. `reverse` first reverses the text, for indicators that send digits backwards ("005.21" = 12.500). */
export const numbersIn = (frame: string, reverse = false): number[] => {
  const t = reverse ? Array.from(frame).reverse().join('') : frame;
  return (t.match(/[-+]?\d+(?:\.\d+)?/g) ?? []).map(Number).filter((n) => Number.isFinite(n));
};

/** Common settings of weighbridge indicators, most likely first. */
export const SCAN_BAUDS = [9600, 4800, 2400, 1200, 19200, 38400, 57600, 115200] as const;
export const SCAN_FORMATS: Array<Pick<SerialOptions, 'dataBits' | 'parity' | 'stopBits'>> = [
  { dataBits: 8, parity: 'none', stopBits: 1 }, { dataBits: 7, parity: 'even', stopBits: 1 }, { dataBits: 8, parity: 'even', stopBits: 1 }, { dataBits: 7, parity: 'odd', stopBits: 1 }, { dataBits: 8, parity: 'none', stopBits: 2 },
];
/** Opens the port with these settings, listens for `ms`, closes it again and returns the bytes heard. */
export async function probePort(p: SerialPortLike, o: SerialOptions, ms: number): Promise<Uint8Array> {
  await p.open(o);
  try { await p.setSignals?.({ dataTerminalReady: true, requestToSend: false }); } catch { /* not supported */ }
  const got: number[] = [];
  try {
    const r = p.readable!.getReader();
    const timer = setTimeout(() => { void r.cancel(); }, ms);
    try { for (;;) { const { value, done } = await r.read(); if (done) break; if (value) got.push(...value); } } finally { clearTimeout(timer); r.releaseLock(); }
  } finally { await p.close().catch(() => undefined); }
  return Uint8Array.from(got);
}
/** 0..1: share of bytes that look like text (digits, letters, signs, spaces, CR/LF). Wrong settings give mostly other bytes. */
export const textShare = (b: Uint8Array) => (b.length ? Array.from(b).filter((x) => x === 10 || x === 13 || x === 2 || x === 3 || (x >= 32 && x < 127)).length / b.length : 0);

const NUM = /[-+]?\d+(?:\.\d+)?/g;
/**
 * The weight in the stream received so far (`buf`, the last ~120 characters). Only whole numbers count: a number
 * touching the end of the buffer may be cut in half by the chunk boundary, so it is skipped until more arrives.
 * With line endings, the last complete line is used and `pick` chooses the number in it (1 = first).
 * Without line endings, the last complete number is used.
 */
export function readWeight(buf: string, pick = 1, reverse = false): { weight: number | null; frame: string } {
  const clean = buf.replace(/\x02/g, '');
  const parts = clean.split(/[\r\n\x03]+/);
  const framed = parts.length > 1;
  let frame = clean;
  if (framed) { frame = ''; for (let i = parts.length - 2; i >= 0; i--) if (parts[i].trim()) { frame = parts[i]; break; } }
  const text = reverse ? Array.from(frame).reverse().join('') : frame;
  const found = Array.from(text.matchAll(NUM)).filter((m) => framed || (m.index ?? 0) + m[0].length < text.length);
  if (!found.length) return { weight: null, frame };
  const m = framed ? found[pick - 1] : found[found.length - 1];
  return { weight: m ? Number(m[0]) : null, frame };
}

/**
 * Windows registry file that lets this site use the PC's serial port without the browser asking (Chrome and Edge policy), run once per PC as administrator.
 * With the adapter's USB id only that adapter is allowed (so there is exactly one port to connect to); without it, all ports. It also removes the older all-ports rule.
 */
export const serialPolicyReg = (origin: string, usb?: { vendor: number; product: number }) => {
  const keys = ['Google\\Chrome', 'Microsoft\\Edge'];
  const out = ['Windows Registry Editor Version 5.00', ''];
  for (const k of keys) out.push(`[-HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\${k}\\SerialAllowAllPortsForUrls]`, '');
  for (const k of keys) {
    if (usb) out.push(`[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\${k}]`, `"SerialAllowUsbDevicesForUrls"="[{\\"devices\\":[{\\"vendor_id\\":${usb.vendor},\\"product_id\\":${usb.product}}],\\"urls\\":[\\"${origin}\\"]}]"`, '');
    else out.push(`[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\${k}\\SerialAllowAllPortsForUrls]`, `"1"="${origin}"`, '');
  }
  return out.join('\r\n');
};
