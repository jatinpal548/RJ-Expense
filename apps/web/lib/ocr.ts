'use client';
import { parsePaymentScreenshot, parseReceipt, type OcrLine } from '@rjps/shared';

/**
 * On-device OCR with Tesseract.js (WebAssembly) and self-hosted English + Hindi models (/vendor/tesseract).
 * Images never leave the browser for OCR. Results only pre-fill an editable form.
 */
async function recognize(image: Blob): Promise<OcrLine[]> {
  const Tesseract = await import('tesseract.js');
  const origin = window.location.origin;
  const worker = await Tesseract.createWorker(['eng', 'hin'], Tesseract.OEM.LSTM_ONLY, {
    workerPath: `${origin}/vendor/tesseract/worker.min.js`,
    corePath: `${origin}/vendor/tesseract/core`,
    langPath: `${origin}/vendor/tesseract/lang`,
    workerBlobURL: false,
    gzip: true,
  });
  try {
    await worker.setParameters({ preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(image, {}, { blocks: true });
    const lines: OcrLine[] = [];
    for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
      const text = l.text.trim();
      if (text) lines.push({ text, height: l.bbox.y1 - l.bbox.y0, top: l.bbox.y0 });
    }
    return lines.sort((a, b) => (a.top ?? 0) - (b.top ?? 0));
  } finally {
    await worker.terminate();
  }
}

export const readPaymentScreenshot = async (image: Blob) => parsePaymentScreenshot(await recognize(image));
export const readReceipt = async (image: Blob) => parseReceipt(await recognize(image));
