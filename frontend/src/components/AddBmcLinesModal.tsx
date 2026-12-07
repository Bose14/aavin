import { useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { useTranslation } from '../context/LanguageContext';

interface BmcOption { id: string; name: string; bmc_code: string; is_active?: boolean }
interface CellForm { qty: string; fat: string; snf: string; temp: string; cob: '' | 'Negative' | 'Positive'; manhole: string; valve: string }
interface CellRow extends CellForm { cell: string }
interface LineForm { bmc_id: string; advice_no: string; rows: CellRow[] }

const CELL_LABEL: Record<string, string> = { FC: 'Front (FC)', MC: 'Middle (MC)', BC: 'Rear (RC)' };
const ALL_CELLS = ['FC', 'MC', 'BC'];
const blankCell = (): CellForm => ({ qty: '', fat: '', snf: '', temp: '', cob: 'Negative', manhole: '', valve: '' });
const blankRow = (cell: string): CellRow => ({ cell, ...blankCell() });
const blankLine = (): LineForm => ({ bmc_id: '', advice_no: '', rows: [blankRow('FC')] });

const labelStyle: React.CSSProperties = { display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#1e293b', marginBottom: 3 };
const inputStyle: React.CSSProperties = { width: '100%', padding: '6px 8px', border: '1px solid #cbd5e1', borderRadius: 4, fontSize: '0.88rem' };

interface Props {
  trip: any;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

/** Modal to append remaining BMCs to an existing tanker receipt before Gross Weighment is completed. */
export default function AddBmcLinesModal({ trip, onClose, onSuccess }: Props) {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const [bmcs, setBmcs] = useState<BmcOption[]>([]);
  const [capacity, setCapacity] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [lines, setLines] = useState<LineForm[]>([blankLine()]);

  const existingComps: Array<{ bmc_id?: string | number; bmc_name?: string; litres?: number; quantity_litres?: number }> = useMemo(() => {
    return (
      (trip?.compartments as any[]) ||
      trip?.journey?.compartments ||
      trip?.stage_data?.compartments ||
      []
    );
  }, [trip]);

  const existingBmcIds = useMemo(
    () => new Set(existingComps.map((c) => String(c.bmc_id ?? '')).filter(Boolean)),
    [existingComps],
  );
  const existingBmcNames = useMemo(
    () => [...new Set(existingComps.map((c) => c.bmc_name).filter(Boolean))],
    [existingComps],
  );
  const existingLitres = useMemo(
    () => Number(trip?.quantity_dispatched || 0),
    [trip],
  );
  const maxNewLines = Math.max(0, 6 - existingBmcIds.size);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [bRes, tRes] = await Promise.all([api.get('/bmcs'), api.get<any[]>('/tanker/registered')]);
        if (!alive) return;
        const bList = Array.isArray(bRes.data) ? bRes.data : (bRes.data?.bmcs ?? []);
        setBmcs((bList as BmcOption[]).filter((x) => x.is_active !== false));
        const tankers = Array.isArray(tRes.data) ? tRes.data : [];
        const key = String(trip?.tanker_number ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
        const match = tankers.find((x) => String(x.vehicle_number ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '') === key);
        setCapacity(Number(match?.total_capacity || 0));
      } catch (err) {
        if (alive) setError(getApiErrorMessage(err, 'Could not load BMCs.'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [trip?.tanker_number]);

  const setLine = (i: number, patch: Partial<LineForm>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const setRow = (i: number, r: number, patch: Partial<CellRow>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, rows: l.rows.map((x, k) => (k === r ? { ...x, ...patch } : x)) } : l)));
  const addRow = (i: number) =>
    setLines((ls) => ls.map((l, j) => {
      if (j !== i) return l;
      const next = ALL_CELLS.find((c) => !l.rows.some((x) => x.cell === c));
      return next ? { ...l, rows: [...l.rows, blankRow(next)] } : l;
    }));
  const removeRow = (i: number, r: number) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, rows: l.rows.filter((_, k) => k !== r) } : l)));

  const addedLitres = useMemo(() => {
    let total = 0;
    for (const l of lines) {
      for (const c of l.rows) {
        const q = Number(c.qty);
        if (Number.isFinite(q) && q > 0) total += q;
      }
    }
    return total;
  }, [lines]);

  const overCapacity = capacity > 0 && existingLitres + addedLitres > capacity;
  const dc = trip?.dc_number || trip?.stage_data?.dc_number || '—';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (overCapacity) {
      setError(`Total ${(existingLitres + addedLitres).toLocaleString('en-IN')} L exceeds tanker capacity of ${capacity.toLocaleString('en-IN')} L.`);
      return;
    }
    setSubmitting(true);
    try {
      await api.post(`/tanker/${trip.id}/lines`, {
        lines: lines.map((l) => ({
          bmc_id: l.bmc_id,
          advice_no: l.advice_no,
          cells: l.rows
            .filter((c) => Number(c.qty) > 0)
            .map((c) => ({
              cell_key: c.cell,
              quantity_litres: c.qty,
              fat_pct: c.fat,
              snf_pct: c.snf,
              temperature: c.temp,
              cob: c.cob,
              manhole_seal_no: c.manhole,
              valve_seal_no: c.valve,
            })),
        })),
      });
      onSuccess(`Added ${lines.length} remaining BMC${lines.length > 1 ? 's' : ''} (${addedLitres.toLocaleString('en-IN')} L) to ${trip.tanker_number}.`);
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not add remaining BMCs.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', display: 'flex', zIndex: 10000, padding: '1rem', overflowY: 'auto' }}>
      <div style={{ width: '100%', maxWidth: 940, margin: 'auto', background: '#fff', borderRadius: 8, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)', overflow: 'hidden' }}>
        <div style={{ backgroundColor: '#52525b', color: '#fff', padding: '0.55rem 1rem', fontSize: '0.88rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{ta ? `மீதமுள்ள பி.எம்.சி-களைச் சேர் — ${trip?.tanker_number}` : `Add Remaining BMCs — ${trip?.tanker_number}`}</span>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', color: '#fff', fontSize: '1.1rem', cursor: 'pointer' }}>✕</button>
        </div>

        <form
          onSubmit={submit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.target as HTMLElement)?.tagName !== 'BUTTON') {
              e.preventDefault();
            }
          }}
          style={{ padding: '1rem 1.5rem 1.25rem' }}
        >
          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, padding: '0.6rem 0.85rem', marginBottom: '0.85rem', fontSize: '0.84rem', display: 'flex', gap: 18, flexWrap: 'wrap' }}>
            <span><strong>{ta ? 'டேங்கர்:' : 'Tanker:'}</strong> {trip?.tanker_number}</span>
            <span><strong>DC:</strong> #{dc}</span>
            <span><strong>{ta ? 'ஏற்கனவே உள்ள அளவு:' : 'Existing:'}</strong> {existingLitres.toLocaleString('en-IN')} L</span>
            {existingBmcNames.length > 0 && (
              <span><strong>{ta ? 'பதிவு செய்யப்பட்ட பி.எம்.சி-கள்:' : 'Recorded BMCs:'}</strong> {existingBmcNames.join(', ')}</span>
            )}
          </div>

          {error && <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', padding: '8px 12px', borderRadius: 4, marginBottom: '0.75rem', fontSize: '0.85rem' }}>{error}</div>}
          {loading ? (
            <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>{ta ? 'ஏற்றுகிறது…' : 'Loading…'}</div>
          ) : maxNewLines <= 0 ? (
            <div style={{ padding: '1rem', color: '#92400e', background: '#fef3c7', borderRadius: 6, fontSize: '0.88rem' }}>
              {ta ? 'இந்தப் பதிவில் ஏற்கனவே அதிகபட்சமாக 6 பி.எம்.சி-கள் உள்ளன.' : 'This receipt already has the maximum of 6 BMCs.'}
            </div>
          ) : (
            <>
              {lines.map((line, i) => (
                <div key={i} style={{ border: '1px solid #e2e8f0', borderRadius: 6, padding: '0.6rem 0.75rem', marginBottom: 10 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 2fr) minmax(140px, 1fr) auto', gap: 12, alignItems: 'end' }}>
                    <div>
                      <label style={labelStyle}>{ta ? `${existingBmcIds.size + i + 1}. பி.எம்.சி *` : `${existingBmcIds.size + i + 1}. BMC *`}</label>
                      <select style={inputStyle} value={line.bmc_id} onChange={(e) => setLine(i, { bmc_id: e.target.value })} required>
                        <option value="">{ta ? 'பி.எம்.சி தேர்வு…' : 'Select BMC…'}</option>
                        {bmcs.map((b) => (
                          <option
                            key={b.id}
                            value={b.id}
                            disabled={existingBmcIds.has(String(b.id)) || lines.some((x, j) => j !== i && x.bmc_id === b.id)}
                          >
                            {b.name} ({b.bmc_code})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={labelStyle}>{ta ? 'அறிவுப்பு எண்' : 'Advice no'}</label>
                      <input style={inputStyle} value={line.advice_no} onChange={(e) => setLine(i, { advice_no: e.target.value })} />
                    </div>
                    {lines.length > 1 && (
                      <button type="button" className="btn-secondary btn-sm" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                        {ta ? 'நீக்கு' : 'Remove'}
                      </button>
                    )}
                  </div>
                  <div style={{ overflowX: 'auto', marginTop: 8 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', color: '#475569', textAlign: 'left' }}>
                          {['Cell', 'Milk (Litres)', 'Fat %', 'SNF %', 'Temp °C', 'COB', 'Manhole seal', 'Valve seal', ''].map((h) => (
                            <th key={h} style={{ padding: '4px 6px', whiteSpace: 'nowrap' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {line.rows.map((c, r) => (
                          <tr key={r} style={{ borderTop: '1px solid #f1f5f9' }}>
                            <td style={{ padding: 3 }}>
                              <select style={{ ...inputStyle, minWidth: 120, fontWeight: 700 }} value={c.cell} onChange={(e) => setRow(i, r, { cell: e.target.value })}>
                                {ALL_CELLS.map((k) => <option key={k} value={k} disabled={k !== c.cell && line.rows.some((x) => x.cell === k)}>{CELL_LABEL[k]}</option>)}
                              </select>
                            </td>
                            <td style={{ padding: 3 }}><input style={{ ...inputStyle, minWidth: 90 }} type="number" min="0" step="0.01" value={c.qty} onChange={(e) => setRow(i, r, { qty: e.target.value })} placeholder="—" /></td>
                            <td style={{ padding: 3 }}><input style={{ ...inputStyle, width: 70 }} type="number" min="0" max="15" step="0.01" value={c.fat} onChange={(e) => setRow(i, r, { fat: e.target.value })} /></td>
                            <td style={{ padding: 3 }}><input style={{ ...inputStyle, width: 70 }} type="number" min="0" max="15" step="0.01" value={c.snf} onChange={(e) => setRow(i, r, { snf: e.target.value })} /></td>
                            <td style={{ padding: 3 }}><input style={{ ...inputStyle, width: 70 }} type="number" min="0" max="100" step="0.1" value={c.temp} onChange={(e) => setRow(i, r, { temp: e.target.value })} /></td>
                            <td style={{ padding: 3 }}><select style={{ ...inputStyle, width: 100 }} value={c.cob} onChange={(e) => setRow(i, r, { cob: e.target.value as CellForm['cob'] })}><option value="">—</option><option>Negative</option><option>Positive</option></select></td>
                            <td style={{ padding: 3 }}><input style={{ ...inputStyle, minWidth: 90 }} value={c.manhole} onChange={(e) => setRow(i, r, { manhole: e.target.value })} /></td>
                            <td style={{ padding: 3 }}><input style={{ ...inputStyle, minWidth: 90 }} value={c.valve} onChange={(e) => setRow(i, r, { valve: e.target.value })} /></td>
                            <td style={{ padding: 3 }}>{line.rows.length > 1 && <button type="button" className="btn-secondary btn-sm" onClick={() => removeRow(i, r)} aria-label="Remove cell">✕</button>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {line.rows.length < ALL_CELLS.length && (
                      <button type="button" className="btn-secondary btn-sm" style={{ marginTop: 6 }} onClick={() => addRow(i)}>
                        + {ta ? 'அறை சேர்' : 'Add cell'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {lines.length < maxNewLines && (
                <button type="button" className="btn-secondary btn-sm" onClick={() => setLines((ls) => [...ls, blankLine()])}>
                  + {ta ? 'பி.எம்.சி சேர்' : 'Add BMC'}
                </button>
              )}

              <div style={{ marginTop: 14, padding: '8px 12px', background: overCapacity ? '#fee2e2' : '#f0fdf4', border: `1px solid ${overCapacity ? '#fecaca' : '#bbf7d0'}`, borderRadius: 6, fontSize: '0.88rem', display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                <span><strong>{ta ? 'புதிய அளவு:' : 'Added:'}</strong> {addedLitres.toLocaleString('en-IN')} L</span>
                <span><strong>{ta ? 'புதிய மொத்தம்:' : 'New Total:'}</strong> {(existingLitres + addedLitres).toLocaleString('en-IN')} L{capacity ? ` of ${capacity.toLocaleString('en-IN')}` : ''}</span>
                {overCapacity && <span style={{ color: '#991b1b', fontWeight: 700 }}>{ta ? 'டேங்கர் கொள்ளளவை விட அதிகம்' : 'More than the tanker can carry'}</span>}
              </div>

              <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                <button type="submit" className="btn-primary" disabled={submitting || overCapacity || addedLitres <= 0} style={{ width: 'auto', padding: '6px 22px' }}>
                  {submitting ? (ta ? 'சேமிக்கிறது…' : 'Saving…') : (ta ? 'பி.எம்.சி-களைச் சேமி' : 'Save Remaining BMCs')}
                </button>
                <button type="button" className="btn-secondary" onClick={onClose} style={{ width: 'auto' }}>
                  {ta ? 'ரத்து' : 'Cancel'}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
