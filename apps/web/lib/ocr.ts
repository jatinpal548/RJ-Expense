'use client';
import { parsePaymentScreenshot, parseReceipt, type OcrLine, type PaymentOcrResult } from '@rjps/shared';
import { enhance, rotate90, targetScale, type Pixels } from './ocrImage';

/**
 * On-device OCR: Tesseract.js (WebAssembly) with self-hosted English + Hindi models (/vendor/tesseract).
 * Pipeline (measured on synthetic samples, see scripts/ocr-eval.ts): EXIF-aware decode → resize to a
 * readable size → grayscale + dark-mode inversion + contrast stretch → recognise; retry 90°/270° for
 * sideways photos; one sparse-text pass when no amount was found. The original file is never altered —
 * it is attached as proof separately. Results only pre-fill an editable form.
 */
type Progress = (pct: number) => void;
type TWorker = import('tesseract.js').Worker;

let workerPromise: Promise<TWorker> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let progressCb: Progress | null = null;

function getWorker(): Promise<TWorker> {
  if (idleTimer) clearTimeout(idleTimer);
  if (!workerPromise) {
    workerPromise = (async () => {
      const Tesseract = await import('tesseract.js');
      const origin = window.location.origin;
      const w = await Tesseract.createWorker(['eng', 'hin'], Tesseract.OEM.LSTM_ONLY, {
        workerPath: `${origin}/vendor/tesseract/worker.min.js`,
        corePath: `${origin}/vendor/tesseract/core`,
        langPath: `${origin}/vendor/tesseract/lang`,
        workerBlobURL: false,
        gzip: true,
        logger: (m: { status: string; progress: number }) => {
          if (m.status === 'recognizing text') progressCb?.(m.progress);
        },
      });
      await w.setParameters({ preserve_interword_spaces: '1' });
      return w;
    })();
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

function releaseSoon() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { void workerPromise?.then((w) => w.terminate()); workerPromise = null; }, 60_000);
}

async function toPixels(image: Blob): Promise<Pixels> {
  const bmp = await createImageBitmap(image, { imageOrientation: 'from-image' });
  const scale = targetScale(bmp.width, bmp.height);
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const d = ctx.getImageData(0, 0, w, h);
  return { data: d.data, width: w, height: h };
}

function toCanvas(p: Pixels): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = p.width; c.height = p.height;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0);
  return c;
}

async function recognise(w: TWorker, p: Pixels): Promise<{ lines: OcrLine[]; conf: number }> {
  const { data } = await w.recognize(toCanvas(p), {}, { blocks: true });
  const lines: OcrLine[] = [];
  for (const b of data.blocks ?? []) for (const para of b.paragraphs) for (const l of para.lines) {
    const text = l.text.trim();
    if (text) lines.push({ text, height: l.bbox.y1 - l.bbox.y0, top: l.bbox.y0 });
  }
  return { lines: lines.sort((a, b) => (a.top ?? 0) - (b.top ?? 0)), conf: data.confidence };
}

async function readLines(image: Blob, hasAmount: (lines: OcrLine[]) => boolean, onProgress?: Progress): Promise<OcrLine[]> {
  const steps = { done: 0, total: 1 };
  const report = (frac: number) => onProgress?.(Math.min(99, Math.round(((steps.done + frac) / steps.total) * 100)));
  progressCb = report;
  try {
    report(0);
    const [w, base] = await Promise.all([getWorker(), toPixels(image).then(enhance)]);
    let best = await recognise(w, base);
    steps.done = 1;
    if (best.conf < 70) {
      steps.total = 3;
      for (const t of [1, 3] as const) {
        const r = await recognise(w, rotate90(base, t));
        steps.done++;
        if (r.conf > best.conf + 10) best = r;
      }
    }
    let lines = best.lines;
    if (!hasAmount(lines)) {
      steps.total = steps.done + 1;
      await w.setParameters({ tessedit_pageseg_mode: '11' as never });
      try {
        const sparse = await recognise(w, base);
        const seen = new Set(lines.map((l) => l.text));
        lines = [...lines, ...sparse.lines.filter((l) => !seen.has(l.text))].sort((a, b) => (a.top ?? 0) - (b.top ?? 0));
      } finally {
        await w.setParameters({ tessedit_pageseg_mode: '3' as never });
      }
    }
    onProgress?.(100);
    return lines;
  } finally {
    progressCb = null;
    releaseSoon();
  }
}

export async function readPaymentScreenshot(image: Blob, onProgress?: Progress): Promise<PaymentOcrResult> {
  return parsePaymentScreenshot(await readLines(image, (l) => parsePaymentScreenshot(l).amountPaise !== null, onProgress));
}

export async function readReceipt(image: Blob, onProgress?: Progress) {
  return parseReceipt(await readLines(image, (l) => parseReceipt(l).amountPaise !== null, onProgress));
}
