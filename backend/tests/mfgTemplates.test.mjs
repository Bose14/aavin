import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'sb_secret_dummy';

test('templates load when the database returns ids as text (bigint), so a chart finds its template', async () => {
  const req = createRequire(import.meta.url);
  const sp = fileURLToPath(new URL('../dist/supabase.js', import.meta.url));
  const q = (data) => { const o = { select: () => o, eq: () => o, in: () => o, order: () => o, maybeSingle: async () => ({ data: null, error: null }), then: (r) => r({ data, error: null }) }; return o; };
  const data = {
    product_templates: [{ id: '8', product_id: '162', batch_sg: '1.02976', target_fat_pct: '3.5', target_snf_pct: '8.5', allowance_factor: '100.2', balancing_product_id: '161' }],
    product_template_ingredients: [
      { template_id: '8', product_id: '161', role: 'balancing', qty_uom: 'L', sg_mode: 'formula', fixed_sg: null, snf_mode: 'entered', default_fat_pct: null, default_snf_pct: null, sort_order: 1 },
      { template_id: '8', product_id: '165', role: 'free', qty_uom: 'L', sg_mode: 'formula', fixed_sg: null, snf_mode: 'entered', default_fat_pct: null, default_snf_pct: null, sort_order: 2 },
    ],
    production_products: [{ id: '162', code: 'DELITE', name: 'Delite Milk' }, { id: '161', code: 'WHOLE_MILK', name: 'Whole Milk' }, { id: '165', code: 'SKIM_MILK', name: 'Skim' }],
    mfg_settings: null,
  };
  req.cache[sp] = { id: sp, filename: sp, loaded: true, exports: { supabase: { from: (t) => q(data[t] ?? null) } } };
  const store = req('../dist/lib/mfgStore.js');
  const [t] = await store.listTemplates('6');
  assert.equal(t.product_id, 162);
  assert.equal(typeof t.ingredients[0].product_id, 'number');
  const r = await store.previewChart('6', 162, { batch_litres: 1000, lines: [{ product_id: 161, fat_pct: 4.1, snf_pct: 8.18 }, { product_id: '165', qty_entered: 100, fat_pct: 0.03, snf_pct: 8.2 }] });
  assert.ok(r.balancing_litres > 0);
});
