/**
 * What is in a received file, and which entry it belongs to.
 *
 * Step 1 (`describeFile`) works for any file. Step 2 (`mapFile`) turns the content into entries (for QC machine reports: the tanker and its
 * fat / SNF / ... readings). It needs the machine's real report format, so until a parser for it is added a file is kept as received.
 * Received files are stored as sent: when a parser is added, "Map again" in the Plant Agent screen runs it over the files already received.
 */
export interface MapResult { status: 'received' | 'mapped' | 'unmatched' | 'error'; message: string; mapped_to?: Record<string, unknown> }

export function describeFile(name: string, bytes: Buffer): { kind: 'csv' | 'text' | 'excel' | 'pdf' | 'xml' | 'json' | 'binary'; preview: string } {
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  if (ext === 'xlsx' || ext === 'xls') return { kind: 'excel', preview: '' };
  if (ext === 'pdf' || bytes.subarray(0, 4).toString('latin1') === '%PDF') return { kind: 'pdf', preview: '' };
  const head = bytes.subarray(0, 2000);
  const printable = head.length === 0 ? 1 : head.filter((b) => b === 9 || b === 10 || b === 13 || (b >= 32 && b < 127)).length / head.length;
  if (printable < 0.9) return { kind: 'binary', preview: '' };
  const text = head.toString('utf8');
  const kind = ext === 'csv' ? 'csv' : ext === 'xml' ? 'xml' : ext === 'json' ? 'json' : 'text';
  return { kind, preview: text.slice(0, 300) };
}

export async function mapFile(_unit: string, name: string, bytes: Buffer): Promise<MapResult> {
  const d = describeFile(name, bytes);
  return { status: 'received', message: `Saved (${d.kind} file). It will be matched to its entry once the report format is set up.` };
}
