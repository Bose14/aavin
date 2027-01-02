import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const ts = createRequire(import.meta.url)('../../backend/node_modules/typescript');
const src = fs.readFileSync(new URL('../src/lib/weighCheck.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } });
const { checkNetWeight } = await import(`data:text/javascript,${encodeURIComponent(outputText)}`);

test('net weight typed as the litres is flagged', () => {
  assert.deepEqual([checkNetWeight(9700, 9700).kind, checkNetWeight(9700, 9700).expectedKg], ['litres_as_kg', 9991]);
});

test('a net weight far from the litres loaded is flagged either way', () => {
  assert.equal(checkNetWeight(5000, 4500).kind, 'excess');
  assert.equal(checkNetWeight(1942, 2864).kind, 'short');
});

test('ordinary weighbridge differences and missing figures are not flagged', () => {
  assert.equal(checkNetWeight(15070, 14802), null);
  assert.equal(checkNetWeight(8210.88, 8013), null);
  assert.equal(checkNetWeight(0, 8013), null);
  assert.equal(checkNetWeight(8210, 0), null);
});
