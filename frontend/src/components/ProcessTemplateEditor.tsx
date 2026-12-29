import type { ProductRow } from './ProductDialog';

export interface ProcOutForm { product_id: string; role: 'typed' | 'balancing'; qty_uom: 'L' | 'kg'; snf_mode: 'entered' | 'formula' }
export const blankProcOutput = (): ProcOutForm => ({ product_id: '', role: 'typed', qty_uom: 'L', snf_mode: 'entered' });

/**
 * The process template of a product: what it is split into on the Separation screen (Whole Milk into Skim Milk and Cream,
 * Cream into Butter and Butter Milk, ...). One product is the "what is left" one; the others are typed on the chart.
 */
export default function ProcessTemplateEditor({ outputs, onChange, candidates }: { outputs: ProcOutForm[]; onChange: (next: ProcOutForm[]) => void; candidates: ProductRow[] }) {
  const set = (n: number, patch: Partial<ProcOutForm>) => onChange(outputs.map((o, i) => (i === n ? { ...o, ...patch } : o)));
  const makeBalancing = (n: number) => onChange(outputs.map((o, i) => ({ ...o, role: i === n ? 'balancing' : 'typed' })));
  const add = () => onChange([...outputs, { ...blankProcOutput(), role: outputs.some((o) => o.role === 'balancing') ? 'typed' : 'balancing' }]);
  return (
    <div className="card" style={{ padding: 16, marginBottom: 12 }}>
      <strong>Separation template</strong>
      <div style={{ fontSize: '0.82rem', color: '#64748b', margin: '4px 0 10px' }}>
        Optional. What this product is split into on the Separation screen, for example Whole Milk into Skim Milk and Cream. Mark the one that is what is left of the quantity used (its quantity is calculated); the others are typed on the chart. Leave the list empty if this product is never split.
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="data-grid data-grid--tight">
          <thead><tr>{['Product obtained', 'What is left', 'Measured in', 'SNF %', ''].map((h, i) => <th key={h || 'x'} className={i === 0 ? 'l' : undefined}>{h}</th>)}</tr></thead>
          <tbody>
            {outputs.map((o, n) => (
              <tr key={n}>
                <td className="l">
                  <select className="cell-input l" value={o.product_id} onChange={(e) => { const p = candidates.find((c) => String(c.id) === e.target.value); set(n, { product_id: e.target.value, ...(p ? { qty_uom: p.unit === 'Kg' ? 'kg' : 'L' } : {}) }); }} required>
                    <option value="">Select...</option>
                    {candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </td>
                <td><input type="radio" name="proc-balancing" checked={o.role === 'balancing'} onChange={() => makeBalancing(n)} aria-label="What is left" /></td>
                <td><select className="cell-input" value={o.qty_uom} onChange={(e) => set(n, { qty_uom: e.target.value as 'L' | 'kg' })}><option value="L">Litres</option><option value="kg">Kg</option></select></td>
                <td><select className="cell-input" value={o.snf_mode} onChange={(e) => set(n, { snf_mode: e.target.value as 'entered' | 'formula' })}><option value="entered">Typed</option><option value="formula">Cream formula</option></select></td>
                <td><button type="button" className="btn btn-secondary btn-sm" onClick={() => onChange(outputs.filter((_, i) => i !== n))} aria-label="Remove product">✕</button></td>
              </tr>
            ))}
            {outputs.length === 0 && <tr><td className="l" colSpan={5}>Not split into other products.</td></tr>}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn btn-secondary" style={{ marginTop: 8 }} onClick={add}>+ Add product obtained</button>
    </div>
  );
}
