// Copies the self-hosted OCR engine and Hindi/English language data into public/vendor
// so OCR works without any third-party CDN (and offline once cached). Runs before dev/build.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'package.json'));
const pkgDir = (name) => dirname(require.resolve(`${name}/package.json`));
const out = join(root, 'public', 'vendor', 'tesseract');
const files = [
  ['tesseract.js', 'dist/worker.min.js', 'worker.min.js'],
  ['tesseract.js-core', 'tesseract-core-lstm.wasm.js', 'core/tesseract-core-lstm.wasm.js'],
  ['tesseract.js-core', 'tesseract-core-simd-lstm.wasm.js', 'core/tesseract-core-simd-lstm.wasm.js'],
  ['tesseract.js-core', 'tesseract-core-relaxedsimd-lstm.wasm.js', 'core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['@tesseract.js-data/eng', '4.0.0_best_int/eng.traineddata.gz', 'lang/eng.traineddata.gz'],
  ['@tesseract.js-data/hin', '4.0.0_best_int/hin.traineddata.gz', 'lang/hin.traineddata.gz'],
];
let ok = 0;
for (const [pkg, src, dest] of files) {
  let from;
  try { from = join(pkgDir(pkg), src); } catch { from = ''; }
  if (!from || !existsSync(from)) { console.warn(`[copy-assets] missing ${pkg}/${src} — OCR will fall back to manual entry`); continue; }
  const to = join(out, dest);
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to);
  ok++;
}
console.log(`[copy-assets] ${ok}/${files.length} OCR assets ready in public/vendor`);
