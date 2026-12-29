import { useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { ErrorBanner } from './UiPrimitives';
import { Field } from './FormKit';
import { PageLoader } from './LoadingSpinner';

export interface ProductRow {
  id: number; code: string; name: string; unit: string; kind: string | null; is_active: boolean; sort_order: number; has_template: boolean; in_use: boolean;
}
interface IngredientForm { product_id: string; role: 'balancing' | 'free'; qty_uom: 'L' | 'kg'; sg_mode: 'formula' | 'fixed'; fixed_sg: string; snf_mode: 'entered' | 'cream_formula'; default_fat_pct: string; default_snf_pct: string }
interface TemplateData {
  batch_sg: number; target_fat_pct: number; target_snf_pct: number; allowance_factor: number;
  ingredients: Array<{ product_id: number; role: string; qty_uom: string; sg_mode: string; fixed_sg: number | null; snf_mode: string; default_fat_pct: number | null; default_snf_pct: number | null }>;
}

export const KIND_LABEL: Record<string, string> = { milk_variant: 'Milk product', ingredient: 'Ingredient / bulk product', finished: 'Packed product', consumable: 'Consumable' };
/** The units a kind can be counted in (the server checks the same rule). */
const UNITS_FOR: Record<string, string[]> = { milk_variant: ['L', 'Kg'], ingredient: ['L', 'Kg'], finished: ['Nos', 'L'], consumable: ['Nos', 'Kg'] };
export const UNIT_LABEL: Record<string, string> = { L: 'Lit', Kg: 'KG', Nos: 'Nos' };
const KIND_HINT: Record<string, string> = {
  milk_variant: 'Made in a batch from a preparation chart (needs a template below).',
  ingredient: 'Kept in bulk: whole milk, skim, cream, SMP, butter, ghee, khoa, paneer.',
  finished: 'What packing produces and dispatch sends (pouches, cups).',
  consumable: 'Used up by packing: film, crates, cup boards.',
};

const blankIngredient = (): IngredientForm => ({ product_id: '', role: 'free', qty_uom: 'L', sg_mode: 'formula', fixed_sg: '', snf_mode: 'entered', default_fat_pct: '', default_snf_pct: '' });

/** Made on the Preparation and Separation screens, so Process Entry does not make them (the server refuses too). */
const OWN_SCREEN = ['WHOLE_MILK', 'MILK_2', 'MILK_3', 'DELITE', 'FCM', 'STD', 'CREAM', 'SACHET_CURD', 'TONED_MILK'];
interface ProcessForm { input_ids: number[]; norm_fat_loss_pct: string; norm_snf_loss_pct: string; per_day: string }
const blankProcess: ProcessForm = { input_ids: [], norm_fat_loss_pct: '', norm_snf_loss_pct: '', per_day: '' };
interface SavedProcess { input_ids: number[]; norm_fat_loss_pct: number | null; norm_snf_loss_pct: number | null; per_day: number | null; can_edit: boolean }

/** Add a product to this production unit, or change one of its own: name, on/off, and for a milk product its preparation template. */
export default function ProductDialog({ product, products, onClose, onSaved }: { product: ProductRow | null; products: ProductRow[]; onClose: () => void; onSaved: () => void }) {
  const isNew = product == null;
  const [name, setName] = useState(product?.name ?? '');
  const [code, setCode] = useState(product?.code ?? '');
  const [kind, setKind] = useState(product ? product.kind ?? '' : 'milk_variant');
  const [unit, setUnit] = useState(product?.unit ?? 'L');
  const [active, setActive] = useState(product?.is_active ?? true);
  const [tpl, setTpl] = useState({ batch_sg: '', target_fat_pct: '', target_snf_pct: '', allowance_factor: '' });
  const [ings, setIngs] = useState<IngredientForm[]>([]);
  const [loading, setLoading] = useState(!isNew && product?.kind === 'milk_variant');
  const [busy, setBusy] = useState(false);
  const [proc, setProc] = useState<ProcessForm>(blankProcess);
  const [procEdit, setProcEdit] = useState(true); // only the admin or the production head may change it
  const [savedId, setSavedId] = useState<number | null>(null); // a new product already added, when a later part failed
  const [error, setError] = useState('');
  const locked = !isNew && product!.in_use; // stock has been posted: kind and unit stay as they are
  const units = UNITS_FOR[kind] ?? ['L', 'Kg', 'Nos'];
  const candidates = products.filter((p) => p.id !== product?.id && p.is_active && p.kind !== 'consumable' && p.kind !== 'finished');

  useEffect(() => {
    if (isNew) {
      const whole = products.find((p) => p.code === 'WHOLE_MILK' && p.is_active);
      if (whole) setIngs([{ ...blankIngredient(), product_id: String(whole.id), role: 'balancing' }]);
      return;
    }
    if (product!.kind !== 'milk_variant') return;
    (async () => {
      try {
        const t = (await api.get<TemplateData | null>(`/mfg/products/${product!.id}/template`)).data;
        if (t) {
          setTpl({ batch_sg: String(t.batch_sg), target_fat_pct: String(t.target_fat_pct), target_snf_pct: String(t.target_snf_pct), allowance_factor: String(t.allowance_factor) });
          setIngs(t.ingredients.map((i) => ({
            product_id: String(i.product_id), role: i.role === 'balancing' ? 'balancing' : 'free', qty_uom: i.qty_uom === 'kg' ? 'kg' : 'L', sg_mode: i.sg_mode === 'fixed' ? 'fixed' : 'formula', fixed_sg: i.fixed_sg != null ? String(i.fixed_sg) : '',
            snf_mode: i.snf_mode === 'cream_formula' ? 'cream_formula' : 'entered', default_fat_pct: i.default_fat_pct != null ? String(i.default_fat_pct) : '', default_snf_pct: i.default_snf_pct != null ? String(i.default_snf_pct) : '',
          })));
        }
      } catch (err) { setError(getApiErrorMessage(err, 'Could not load the template.')); } finally { setLoading(false); }
    })();
  }, [isNew, product, products]);

  useEffect(() => {
    if (isNew) return;
    (async () => {
      try {
        const s = (await api.get<SavedProcess>(`/mfg/products/${product!.id}/process`)).data;
        const text = (v: number | null) => (v == null ? '' : String(v));
        setProc({ input_ids: s.input_ids, norm_fat_loss_pct: text(s.norm_fat_loss_pct), norm_snf_loss_pct: text(s.norm_snf_loss_pct), per_day: text(s.per_day) });
        setProcEdit(s.can_edit);
      } catch (err) { setProcEdit(false); setError(getApiErrorMessage(err, 'Could not load how this product is made.')); }
    })();
  }, [isNew, product]);

  const madeByProcess = (kind === 'ingredient' || kind === 'finished') && !OWN_SCREEN.includes(product?.code ?? '');
  const inputChoices = products.filter((p) => p.id !== product?.id && p.is_active && p.kind);
  const toggleInput = (id: number) => setProc((x) => ({ ...x, input_ids: x.input_ids.includes(id) ? x.input_ids.filter((i) => i !== id) : [...x.input_ids, id] }));

  const setIng = (n: number, patch: Partial<IngredientForm>) => setIngs((l) => l.map((x, i) => (i === n ? { ...x, ...patch } : x)));
  const makeBalancing = (n: number) => setIngs((l) => l.map((x, i) => ({ ...x, role: i === n ? 'balancing' : 'free' })));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      let id = product?.id ?? savedId ?? undefined;
      if (id == null) {
        id = (await api.post<{ id: number }>('/mfg/products', { name, code, kind, unit })).data.id;
        setSavedId(id);
      }
      else if (!isNew) await api.put(`/mfg/products/${product!.id}`, { name, is_active: active, ...(locked || kind === '' ? {} : { kind, unit }) });
      if (kind === 'milk_variant' && ings.length > 0 && id != null) {
        await api.put(`/mfg/products/${id}/template`, {
          batch_sg: Number(tpl.batch_sg), target_fat_pct: Number(tpl.target_fat_pct), target_snf_pct: Number(tpl.target_snf_pct), allowance_factor: Number(tpl.allowance_factor),
          ingredients: ings.map((i) => ({ ...i, product_id: Number(i.product_id), fixed_sg: i.sg_mode === 'fixed' ? Number(i.fixed_sg) : null, default_fat_pct: i.default_fat_pct === '' ? null : Number(i.default_fat_pct), default_snf_pct: i.default_snf_pct === '' ? null : Number(i.default_snf_pct) })),
        });
      }
      const hasSetup = madeByProcess ? proc.input_ids.length > 0 || proc.per_day !== '' : proc.per_day !== '';
      if (procEdit && kind !== 'consumable' && kind !== '' && id != null && (!isNew || hasSetup)) {
        await api.put(`/mfg/products/${id}/process`, madeByProcess ? proc : { ...proc, input_ids: [] });
      }
      onSaved();
      onClose();
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save the product.')); } finally { setBusy(false); }
  };

  return (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', display: 'flex', zIndex: 9999, padding: '1rem', overflowY: 'auto' }} onClick={onClose}>
      <form onSubmit={save} style={{ width: '100%', maxWidth: 1000, margin: 'auto', background: '#f8fafc', borderRadius: 10, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)', padding: '1.25rem', maxHeight: '94dvh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem' }}>{isNew ? 'Add product' : `${product!.name} (${product!.code})`}</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {error && <ErrorBanner message={error} />}
        <div className="card" style={{ padding: 16, marginBottom: 12, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <Field label="Product name" size="grow"><input className="field-input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} /></Field>
          {isNew && <Field label="Code (optional)"><input className="field-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Made from the name" maxLength={30} /></Field>}
          <Field label="Kind">
            <select className="field-input" value={kind} disabled={locked} onChange={(e) => { const k = e.target.value; setKind(k); if (!(UNITS_FOR[k] ?? []).includes(unit)) setUnit((UNITS_FOR[k] ?? ['L'])[0]); }}>
              {product && !product.kind && <option value="">Statement only (not in stock)</option>}
              {Object.entries(KIND_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </Field>
          <Field label="Counted in" size="sm">
            <select className="field-input" value={unit} disabled={locked} onChange={(e) => setUnit(e.target.value)}>{units.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</select>
          </Field>
          {!isNew && <label style={{ display: 'flex', alignItems: 'center', gap: 6, paddingBottom: 8 }}><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active</label>}
        </div>
        <div style={{ fontSize: '0.82rem', color: '#64748b', marginBottom: 12 }}>
          {KIND_HINT[kind]}{locked ? ' Stock has been posted for this product, so its kind and unit cannot change.' : ''} Products belong to your dairy unit only.
        </div>

        {kind === 'milk_variant' && (loading ? <PageLoader /> : (
          <div className="card" style={{ padding: 16, marginBottom: 12 }}>
            <strong>Preparation template</strong>
            <div style={{ fontSize: '0.82rem', color: '#64748b', margin: '4px 0 10px' }}>Used by the preparation chart. The balancing line (whole milk) is worked out by the chart; the others are typed in each chart. Leave the ingredients empty to add the template later (the product cannot be requested until it has one).</div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
              <Field label="Target fat %" size="sm"><input type="number" step="0.01" className="field-input" value={tpl.target_fat_pct} onChange={(e) => setTpl({ ...tpl, target_fat_pct: e.target.value })} required={ings.length > 0} /></Field>
              <Field label="Target SNF %" size="sm"><input type="number" step="0.01" className="field-input" value={tpl.target_snf_pct} onChange={(e) => setTpl({ ...tpl, target_snf_pct: e.target.value })} required={ings.length > 0} /></Field>
              <Field label="Batch SG" size="sm"><input type="number" step="0.0001" className="field-input" value={tpl.batch_sg} onChange={(e) => setTpl({ ...tpl, batch_sg: e.target.value })} required={ings.length > 0} /></Field>
              <Field label="Allowance %" size="sm"><input type="number" step="0.1" className="field-input" value={tpl.allowance_factor} onChange={(e) => setTpl({ ...tpl, allowance_factor: e.target.value })} required={ings.length > 0} /></Field>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="data-grid data-grid--tight">
                <thead><tr>{['Ingredient', 'Balancing', 'Measured in', 'SG', 'SNF', 'Default fat %', 'Default SNF %', ''].map((h, i) => <th key={h || 'x'} className={i === 0 ? 'l' : undefined}>{h}</th>)}</tr></thead>
                <tbody>
                  {ings.map((i, n) => (
                    <tr key={n}>
                      <td className="l">
                        <select className="cell-input l" style={{ width: 190 }} value={i.product_id} onChange={(e) => setIng(n, { product_id: e.target.value })} required>
                          <option value="">Choose</option>
                          {candidates.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                      </td>
                      <td><input type="radio" name="balancing" checked={i.role === 'balancing'} onChange={() => makeBalancing(n)} aria-label="Balancing ingredient" /></td>
                      <td><select className="cell-input" value={i.qty_uom} onChange={(e) => setIng(n, { qty_uom: e.target.value as 'L' | 'kg' })}><option value="L">Lit</option><option value="kg">KG</option></select></td>
                      <td>
                        <select className="cell-input" value={i.sg_mode} onChange={(e) => setIng(n, { sg_mode: e.target.value as 'formula' | 'fixed' })}><option value="formula">From fat/SNF</option><option value="fixed">Fixed</option></select>
                        {i.sg_mode === 'fixed' && <input type="number" step="0.0001" className="cell-input" style={{ width: 80 }} value={i.fixed_sg} onChange={(e) => setIng(n, { fixed_sg: e.target.value })} placeholder="SG" required />}
                      </td>
                      <td><select className="cell-input" value={i.snf_mode} onChange={(e) => setIng(n, { snf_mode: e.target.value as 'entered' | 'cream_formula' })}><option value="entered">Typed</option><option value="cream_formula">Cream formula</option></select></td>
                      <td><input type="number" step="0.01" className="cell-input" value={i.default_fat_pct} onChange={(e) => setIng(n, { default_fat_pct: e.target.value })} /></td>
                      <td><input type="number" step="0.01" className="cell-input" value={i.default_snf_pct} onChange={(e) => setIng(n, { default_snf_pct: e.target.value })} /></td>
                      <td><button type="button" className="btn btn-secondary btn-sm" onClick={() => setIngs((l) => l.filter((_, k) => k !== n))} aria-label="Remove ingredient">✕</button></td>
                    </tr>
                  ))}
                  {ings.length === 0 && <tr><td className="l" colSpan={8}>No ingredients yet.</td></tr>}
                </tbody>
              </table>
            </div>
            <button type="button" className="btn btn-secondary" style={{ marginTop: 8 }} onClick={() => setIngs((l) => [...l, blankIngredient()])}>+ Add ingredient</button>
          </div>
        ))}

        {kind !== 'consumable' && kind !== '' && (
          <fieldset className="card" disabled={!procEdit} style={{ padding: 16, marginBottom: 12, border: '1px solid var(--border)' }}>
            {madeByProcess && (
              <>
                <strong>How it is made (Process Entry)</strong>
                <div style={{ fontSize: '0.82rem', color: '#64748b', margin: '4px 0 10px' }}>Tick what goes into it. The product then appears in Process Entry with these lines ready. Leave all empty if it is not made in the dairy.</div>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
                  {inputChoices.map((p) => (
                    <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input type="checkbox" checked={proc.input_ids.includes(p.id)} onChange={() => toggleInput(p.id)} /> {p.name}
                    </label>
                  ))}
                </div>
              </>
            )}
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {madeByProcess && proc.input_ids.length > 0 && (
                <>
                  <Field label="Fat loss norm %" size="sm"><input className="field-input" inputMode="decimal" value={proc.norm_fat_loss_pct} onChange={(e) => setProc({ ...proc, norm_fat_loss_pct: e.target.value })} /></Field>
                  <Field label="SNF loss norm %" size="sm"><input className="field-input" inputMode="decimal" value={proc.norm_snf_loss_pct} onChange={(e) => setProc({ ...proc, norm_snf_loss_pct: e.target.value })} /></Field>
                </>
              )}
              <Field label="Plant capacity per day" size="sm"><input className="field-input" inputMode="decimal" value={proc.per_day} onChange={(e) => setProc({ ...proc, per_day: e.target.value })} /></Field>
            </div>
          </fieldset>
        )}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{isNew ? 'Add product' : 'Save'}</button>
        </div>
      </form>
    </div>
  );
}
