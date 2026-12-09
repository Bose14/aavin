import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const plantDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/pages/plant');
const DIRS = { QCLab: 'qc', GateOperations: 'gate', UnloadingBay: 'unloading' };

/** The page file plus the files it was split into (state hook and step components), as one text. */
export function readPlant(name) {
  const parts = [fs.readFileSync(path.join(plantDir, `${name}.tsx`), 'utf8')];
  const dir = path.join(plantDir, DIRS[name]);
  for (const f of fs.readdirSync(dir).sort()) parts.push(fs.readFileSync(path.join(dir, f), 'utf8'));
  return parts.join('\n');
}
