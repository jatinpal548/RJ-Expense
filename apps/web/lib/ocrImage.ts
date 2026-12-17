/**
 * Pure image preparation for OCR (no DOM), shared by the browser pipeline and the evaluation script.
 * Works on RGBA pixels. The original file is never modified — this only feeds Tesseract.
 */
export interface Pixels { data: Uint8ClampedArray; width: number; height: number }

/** Target long side for Tesseract: small screenshots/photos are upscaled, huge photos downscaled. */
export function targetScale(width: number, height: number): number {
  const long = Math.max(width, height);
  if (long < 1400) return Math.min(3, 1400 / long);
  if (long > 2600) return 2600 / long;
  return 1;
}

/**
 * Grayscale → invert dark-mode screenshots (white text on dark) → robust contrast stretch.
 * Tesseract's LSTM models are trained on dark text on light backgrounds; dark mode and low contrast
 * are the main causes of missed amounts in UPI screenshots.
 */
export function enhance(p: Pixels): Pixels {
  const { data, width, height } = p;
  const n = width * height;
  const gray = new Uint8ClampedArray(n);
  let sum = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const g = (data[j]! * 299 + data[j + 1]! * 587 + data[j + 2]! * 114) / 1000;
    gray[i] = g;
    sum += g;
  }
  const invert = sum / n < 110; // mostly dark background
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) hist[invert ? 255 - gray[i]! : gray[i]!]!++;
  // 1% / 99% percentiles for the stretch (ignores a few outlier pixels)
  let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]!; if (acc > n * 0.01) { lo = v; break; } }
  acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]!; if (acc > n * 0.01) { hi = v; break; } }
  const range = Math.max(1, hi - lo);
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    let g = invert ? 255 - gray[i]! : gray[i]!;
    g = Math.max(0, Math.min(255, ((g - lo) * 255) / range));
    out[j] = out[j + 1] = out[j + 2] = g;
    out[j + 3] = 255;
  }
  return { data: out, width, height };
}

/** Nearest-neighbour-free bilinear resize (used in Node; the browser resizes with canvas). */
export function resize(p: Pixels, scale: number): Pixels {
  if (Math.abs(scale - 1) < 0.01) return p;
  const w = Math.max(1, Math.round(p.width * scale)), h = Math.max(1, Math.round(p.height * scale));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(p.height - 1, y / scale), y0 = Math.floor(sy), y1 = Math.min(p.height - 1, y0 + 1), fy = sy - y0;
    for (let x = 0; x < w; x++) {
      const sx = Math.min(p.width - 1, x / scale), x0 = Math.floor(sx), x1 = Math.min(p.width - 1, x0 + 1), fx = sx - x0;
      for (let c = 0; c < 4; c++) {
        const a = p.data[(y0 * p.width + x0) * 4 + c]!, b = p.data[(y0 * p.width + x1) * 4 + c]!;
        const cc = p.data[(y1 * p.width + x0) * 4 + c]!, d = p.data[(y1 * p.width + x1) * 4 + c]!;
        out[(y * w + x) * 4 + c] = (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy;
      }
    }
  }
  return { data: out, width: w, height: h };
}

/** Rotate by 90° steps (for photos taken sideways). */
export function rotate90(p: Pixels, times: 1 | 2 | 3): Pixels {
  let cur = p;
  for (let k = 0; k < times; k++) {
    const { width: w, height: h, data } = cur;
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const src = (y * w + x) * 4, dst = (x * h + (h - 1 - y)) * 4;
      out[dst] = data[src]!; out[dst + 1] = data[src + 1]!; out[dst + 2] = data[src + 2]!; out[dst + 3] = data[src + 3]!;
    }
    cur = { data: out, width: h, height: w };
  }
  return cur;
}
