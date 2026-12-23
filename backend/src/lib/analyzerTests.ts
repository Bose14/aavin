import type { AnalyzerValue } from './analyzerXml';

/**
 * The QC form's test fields, filled with what the analyzer measured (the value as the file shows it, also when it is 0),
 * not with Negative/Positive. A field that has two or more parameters shows them in this order, joined with " / ".
 * Tests the analyzer does not measure (temperature, organoleptic, antibiotic, aflatoxin, BR, MOT, RM) keep their defaults.
 */
const FIELDS: Array<[field: string, params: string[]]> = [
  ['sugarTest', ['Sucrose adulteration', 'Glucose adulteration']],
  ['starchTest', ['Starch adulteration']],
  ['maltoseTest', ['Maltose adulteration']],
  ['saltTest', ['Salt adulteration']],
  ['ureaTest', ['Urea adulteration']],
  ['neutralizersTest', ['Carbonate adulteration']],
  ['waterTest', ['Freezing point depression']],
  ['ammoniumSulphateTest', ['Ammonium adulteration', 'Sulphate adulteration']],
  ['abnormalTest', ['Detergent adulteration', 'Formaldehyde adulteration', 'Melamine adulteration', 'Vegetable oil adulteration']],
];

export function testsFromValues(values: Array<Pick<AnalyzerValue, 'name' | 'shown' | 'value' | 'warning'>>): Record<string, string> {
  const by = new Map(values.map((v) => [v.name.toLowerCase(), v]));
  const out: Record<string, string> = {};
  for (const [field, params] of FIELDS) {
    const shown = params.map((p) => by.get(p.toLowerCase())).filter((v): v is NonNullable<typeof v> => !!v && v.value !== null).map((v) => v.shown || String(v.value));
    if (shown.length > 0) out[field] = shown.join(' / ');
  }
  const ffa = by.get('ffa');
  if (ffa && ffa.value !== null && !ffa.warning) out.freeFattyAcid = ffa.shown || String(ffa.value); // an "Out of range" FFA is not a reading
  return out;
}

/** The form's defaults for one cell (the same as the QC screen starts with). */
export function defaultCellTests(chemist: string): Record<string, string> {
  return {
    freshnessTemp: '4.0', freshnessOrganoleptic: 'Satisfied', freshnessChemist: chemist,
    sugarTest: 'Negative', starchTest: 'Negative', maltoseTest: 'Negative', saltTest: 'Negative', ureaTest: 'Negative', neutralizersTest: 'Negative', waterTest: 'Negative', ammoniumSulphateTest: 'Negative', abnormalTest: 'Negative', snfChemist: chemist,
    antibioticTest: 'Negative', aflatoxinTest: 'Negative', specialChemist: chemist,
    freeFattyAcid: '', brReading: '', motTest: 'Negative', rmValue: '', fatChemist: chemist,
  };
}
