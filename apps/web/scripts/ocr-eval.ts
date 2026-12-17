/**
 * OCR evaluation on synthetic, anonymized fixtures (tests/fixtures/ocr). Runs the same Tesseract settings
 * and parsers as the app. Usage:  npx tsx scripts/ocr-eval.ts [--baseline]
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { createWorker, OEM } from 'tesseract.js';
import { parsePaymentScreenshot, parseReceipt, type OcrLine } from '@rjps/shared';
import { enhance, resize, rotate90, targetScale, type Pixels } from '../lib/ocrImage';

const dir = join(__dirname, '../tests/fixtures/ocr');
const expected: Record<string, { amount: number; status?: string; ref?: string; date?: string; receipt?: boolean }> = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8'));
const baseline = process.argv.includes('--baseline');

const toPng = (p: Pixels) => { const png = new PNG({ width: p.width, height: p.height }); png.data = Buffer.from(p.data); return PNG.sync.write(png); };

async function main() {
  const worker = await createWorker(['eng', 'hin'], OEM.LSTM_ONLY, { langPath: join(__dirname, '../public/vendor/tesseract/lang'), gzip: true, cachePath: join(__dirname, '../.ocr-cache') });
  await worker.setParameters({ preserve_interword_spaces: '1' });
  const recognise = async (buf: Buffer) => {
    const { data } = await worker.recognize(buf, {}, { blocks: true });
    const lines: OcrLine[] = [];
    for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) if (l.text.trim()) lines.push({ text: l.text.trim(), height: l.bbox.y1 - l.bbox.y0, top: l.bbox.y0 });
    return { lines: lines.sort((a, b) => (a.top ?? 0) - (b.top ?? 0)), conf: data.confidence };
  };
  let ok = 0, total = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.png')).sort()) {
    const exp = expected[file]!;
    const raw = readFileSync(join(dir, file));
    let lines: OcrLine[];
    if (baseline) lines = (await recognise(raw)).lines;
    else {
      const png = PNG.sync.read(raw);
      const base = enhance(resize({ data: new Uint8ClampedArray(png.data), width: png.width, height: png.height }, targetScale(png.width, png.height)));
      let best = await recognise(toPng(base));
      // sideways photo: try 90° / 270° only when the upright read is poor
      if (best.conf < 70) for (const t of [1, 3] as const) { const r = await recognise(toPng(rotate90(base, t))); if (r.conf > best.conf + 10) best = r; }
      lines = best.lines;
      // large isolated headline amounts can be dropped by block segmentation: one sparse-text pass
      const quick = exp.receipt ? parseReceipt(lines).amountPaise : parsePaymentScreenshot(lines).amountPaise;
      if (quick === null) {
        await worker.setParameters({ tessedit_pageseg_mode: '11' as never });
        const sparse = await recognise(toPng(base));
        await worker.setParameters({ tessedit_pageseg_mode: '3' as never });
        const seen = new Set(lines.map((l) => l.text));
        lines = [...lines, ...sparse.lines.filter((l) => !seen.has(l.text))].sort((x, y) => (x.top ?? 0) - (y.top ?? 0));
      }
    }
    const res = exp.receipt ? { ...parseReceipt(lines), status: undefined, reference: undefined } : parsePaymentScreenshot(lines);
    const checks: [string, boolean][] = [['amount', res.amountPaise === exp.amount]];
    if (exp.status) checks.push(['status', (res as { status?: string }).status === exp.status]);
    if (exp.ref) checks.push(['ref', (res as { reference?: string | null }).reference === exp.ref]);
    if (exp.date) checks.push(['date', res.date === exp.date]);
    for (const [, v] of checks) { total++; if (v) ok++; }
    const bad = checks.filter(([, v]) => !v).map(([k]) => k);
    console.log(`${bad.length ? '✗' : '✓'} ${file.padEnd(20)} amount=${res.amountPaise} ${bad.length ? 'WRONG: ' + bad.join(',') : ''}`);
    if (bad.length && process.argv.includes('--verbose')) console.log('   ', lines.map((l) => l.text).join(' | '));
  }
  console.log(`\n${baseline ? 'BASELINE' : 'IMPROVED'}: ${ok}/${total} fields correct`);
  await worker.terminate();
}
main();
