import { cellName } from '../../../lib/tankerCells';
import { useState } from 'react';
import { DataTable } from '../../../components/DataTable';
import type { DataColumn } from '../../../components/DataTable';
import { formatDateTimeDDMMYYYY } from '../../../lib/format';
import type { AnalyzerReading, CellReadings, QcCellTests } from './useQCLab';

type ValueKey = Exclude<keyof QcCellTests, 'freshnessChemist' | 'snfChemist' | 'specialChemist' | 'fatChemist'>;

/** Every test the lab can record. Each is one text box; nothing is shown until it has a value or the lab adds it. */
export const QC_TEST_FIELDS: { key: ValueKey; label: string }[] = [
  { key: 'freshnessTemp', label: 'Temperature (°C)' },
  { key: 'freshnessOrganoleptic', label: 'Organoleptic' },
  { key: 'sugarTest', label: 'Sugar' },
  { key: 'starchTest', label: 'Starch' },
  { key: 'maltoseTest', label: 'Maltose' },
  { key: 'saltTest', label: 'Salt' },
  { key: 'ureaTest', label: 'Urea' },
  { key: 'neutralizersTest', label: 'Neutralizers' },
  { key: 'waterTest', label: 'Water' },
  { key: 'ammoniumSulphateTest', label: 'Ammonium Sulphate' },
  { key: 'abnormalTest', label: 'Abnormal' },
  { key: 'antibioticTest', label: 'Antibiotic' },
  { key: 'aflatoxinTest', label: 'Aflatoxin' },
  { key: 'freeFattyAcid', label: 'Free Fatty Acid' },
  { key: 'brReading', label: 'B.R.' },
  { key: 'motTest', label: 'MOT' },
  { key: 'rmValue', label: 'R.M.' },
];

const CHEMIST_KEYS = ['freshnessChemist', 'snfChemist', 'specialChemist', 'fatChemist'] as const;

/** The tests of a cell that have a value. */
export function testsDone(t: Partial<QcCellTests> | undefined): ValueKey[] {
  return QC_TEST_FIELDS.filter((f) => String(t?.[f.key] ?? '').trim() !== '').map((f) => f.key);
}

/**
 * Tests of one cell: only what has a value (from the analyzer file or typed) is shown, as text boxes.
 * "Add test" opens one more box for a test that was done by hand. One chemist per cell.
 */
const readingCols: DataColumn<AnalyzerReading>[] = [
  { key: 'name', header: 'Parameter', render: (r) => r.name, sortValue: (r) => r.name, searchValue: (r) => r.name },
  { key: 'shown', header: 'Value', align: 'right', render: (r) => r.shown },
  { key: 'unit', header: 'Unit', render: (r) => r.unit },
  { key: 'warning', header: 'Machine flag', render: (r) => r.warning },
];

export function QcTestsPanel({ cells, active, onActive, tests, readings, onChange }: {
  cells: string[];
  active: string;
  onActive: (cell: string) => void;
  tests: Record<string, QcCellTests>;
  /** Everything the analyzer file held, per cell (kept with the QC entry). */
  readings: Record<string, CellReadings>;
  onChange: (cell: string, field: keyof QcCellTests, value: string) => void;
}) {
  // boxes the lab opened itself; they stay while it types (a cleared box must not vanish under the cursor)
  const [opened, setOpened] = useState<Record<string, ValueKey[]>>({});
  const current = tests[active];
  const shown = new Set<ValueKey>([...testsDone(current), ...(opened[active] ?? [])]);
  const visible = QC_TEST_FIELDS.filter((f) => shown.has(f.key));
  const hidden = QC_TEST_FIELDS.filter((f) => !shown.has(f.key));
  const open = (key: ValueKey) => setOpened((o) => ({ ...o, [active]: [...(o[active] ?? []), key] }));
  const chemist = current?.snfChemist || current?.freshnessChemist || current?.specialChemist || current?.fatChemist || '';

  return (
    <div className="qc-tests">
      <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
        {cells.map((cell) => (
          <button
            key={cell}
            type="button"
            onClick={() => onActive(cell)}
            style={{
              padding: '3px 12px', borderRadius: 3, fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer',
              border: active === cell ? '2px solid var(--primary)' : '1px solid #cbd5e1',
              backgroundColor: active === cell ? 'var(--primary-light)' : '#f8fafc',
              color: active === cell ? 'var(--primary-dark)' : '#475569',
            }}
          >
            {cellName(cell)} {cell === 'FC' ? '(Front Cell)' : cell === 'BC' ? '(Rear Cell)' : cell === 'MC' ? '(Middle Cell)' : ''}
            <span style={{ marginLeft: 6, fontWeight: 600, opacity: 0.8 }}>{testsDone(tests[cell]).length} tests</span>
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div style={{ padding: '1rem', color: '#64748b', fontSize: '0.85rem', border: '1px dashed #cbd5e1', borderRadius: 6, backgroundColor: '#f8fafc' }}>
          No test results for {active}. Results from the QC analyzer file appear here by themselves; use <strong>Add test</strong> for a test done by hand.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
          {visible.map((f) => (
            <label key={f.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: '0.84rem', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: 4, padding: '3px 8px' }}>
              <span style={{ color: '#334155' }}>{f.label}</span>
              <input
                type="text"
                aria-label={`${f.label} ${active}`}
                value={String(current?.[f.key] ?? '')}
                onChange={(e) => onChange(active, f.key, e.target.value)}
                style={{ width: 96, height: 24, padding: '1px 6px', border: '1px solid #94a3b8', borderRadius: 2, textAlign: 'right' }}
              />
            </label>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginTop: 10, fontSize: '0.84rem' }}>
        {hidden.length > 0 && (
          <select
            aria-label={`Add test ${active}`}
            value=""
            onChange={(e) => { if (e.target.value) open(e.target.value as ValueKey); }}
            style={{ padding: '3px 8px', border: '1px solid #94a3b8', borderRadius: 2, backgroundColor: '#ffffff' }}
          >
            <option value="">+ Add test</option>
            {hidden.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
        )}
        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontWeight: 600, color: '#334155' }}>Chemist Name</span>
          <input
            type="text"
            value={chemist}
            onChange={(e) => CHEMIST_KEYS.forEach((k) => onChange(active, k, e.target.value))}
            style={{ width: 200, height: 24, padding: '1px 6px', border: '1px solid #94a3b8', borderRadius: 2 }}
          />
        </label>
      </div>

      {readings[active] && (
        <details style={{ marginTop: 12 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem', color: '#334155' }}>
            All analyzer values: sample {readings[active].sample_number}{readings[active].analysed_at ? `, ${formatDateTimeDDMMYYYY(readings[active].analysed_at)}` : ''} ({readings[active].readings.length} values)
          </summary>
          <DataTable rows={readings[active].readings} columns={readingCols} getRowKey={(r) => r.name} paginate={false} dense searchable={false} emptyMessage="No values." />
        </details>
      )}
    </div>
  );
}
