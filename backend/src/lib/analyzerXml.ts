/** Reads the sample files ResultsPlus (the QC analyzer software) writes: one XML file (UTF-16) per analysed sample. */
export interface AnalyzerValue { name: string; unit: string; value: number | null; shown: string; warning: string }
export interface AnalyzerSample {
  guid: string; sample_number: string; analysed_at: string | null; instrument_model: string | null; instrument_serial: string | null; profile_name: string | null;
  is_ignored: boolean; is_rejected: boolean; is_control: boolean; values: AnalyzerValue[];
}

/** The file text: UTF-16 with a byte order mark (what ResultsPlus writes), or UTF-8. */
export function decodeXml(bytes: Buffer): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.subarray(2).toString('utf16le');
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) { const b = Buffer.from(bytes.subarray(2)); b.swap16(); return b.toString('utf16le'); }
  const head = bytes.subarray(0, 200).toString('latin1');
  if (/^\s*<\u0000/.test(head) || head.includes('<\u0000?')) return bytes.toString('utf16le');
  return bytes.toString('utf8').replace(/^\uFEFF/, '');
}
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (xml: string, name: string): string | null => { const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml); return m ? unesc(m[1].trim()) : null; };
const flag = (xml: string, name: string) => tag(xml, name)?.toLowerCase() === 'true';

/** The sample in a ResultsPlus file, or null when the text is not one. */
export function parseAnalyzerSample(text: string): AnalyzerSample | null {
  const start = text.indexOf('<Sample>');
  if (start < 0 || !/<SampleNumber>/.test(text)) return null;
  const params = text.indexOf('<SampleParameters>');
  const head = text.slice(start, params > 0 ? params : undefined); // the sample's own fields, before its parameters
  const sampleNumber = tag(head, 'SampleNumber');
  if (!sampleNumber) return null;
  const values: AnalyzerValue[] = [];
  for (const block of text.split(/<SampleParameter[\s>]/).slice(1)) {
    const name = tag(block, 'ParameterName');
    if (!name) continue;
    // the first DisplayedResult in a parameter is the parameter's own (the replicates come after it), also when it is nil
    const shownRaw = /<DisplayedResult(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/DisplayedResult>)/.exec(block)?.[1]?.trim() ?? ''; // empty when it is nil
    const n = shownRaw === '' ? NaN : Number(shownRaw);
    values.push({ name, unit: tag(block, 'ParameterUnit') ?? '', value: Number.isFinite(n) ? n : null, shown: shownRaw, warning: /<WarningMessage>([^<]*)<\/WarningMessage>/.exec(block)?.[1]?.trim() ?? '' });
  }
  const when = tag(head, 'AnalysisEnd') ?? tag(head, 'LongDate');
  return {
    guid: tag(head, 'Id') ?? `${sampleNumber}@${when ?? ''}`, sample_number: sampleNumber, analysed_at: when && !Number.isNaN(Date.parse(when)) ? new Date(when).toISOString() : null,
    instrument_model: tag(head, 'InstrumentModel'), instrument_serial: tag(head, 'InstrumentSerialNumber'), profile_name: tag(head, 'AnalysisProfileName'),
    is_ignored: flag(head, 'IsIgnored'), is_rejected: flag(head, 'IsRejected'), is_control: flag(head, 'IsControlSample'), values,
  };
}

const find = (s: AnalyzerSample, name: string) => {
  const v = s.values.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!v || v.value === null) return null;
  // "Out of range" on a real reading (for example fat 5.9 above the calibration) is kept and flagged; a flagged 0 is the machine's floor for a negative prediction, not a reading.
  return v.warning && v.value <= 0 ? null : v.value;
};
/** The values the QC entry uses, by the names ResultsPlus gives them. The machine's flags stay in the stored values (`results`). */
export const keyValues = (s: AnalyzerSample) => ({
  fat_pct: find(s, 'Fat'), snf_pct: find(s, 'Solid non fat'), protein_pct: find(s, 'Protein'), lactose_pct: find(s, 'Lactose'), solids_pct: find(s, 'Solids'),
  acidity_pct: find(s, 'Acidity'), ph: find(s, 'pH'), density: find(s, 'Density'), freezing_point: find(s, 'Freezing point depression'),
});
