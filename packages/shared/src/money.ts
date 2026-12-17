/**
 * Money helpers. All amounts are integer paise (1 rupee = 100 paise).
 * Never do arithmetic on rupee floats; convert user input with parseRupeesToPaise.
 */

export type Paise = number;

export const MAX_PAISE = 1_000_000_000_00; // ₹1,00,00,00,000 (100 crore) hard ceiling per record

export function isValidPaise(v: unknown): v is Paise {
  return typeof v === 'number' && Number.isSafeInteger(v);
}

export function assertPositivePaise(v: unknown): Paise {
  if (!isValidPaise(v) || v <= 0 || v > MAX_PAISE) {
    throw new RangeError('invalid_amount');
  }
  return v;
}

/**
 * Parses a user-entered rupee string ("1,250", "1250.5", "₹ 99.99") into paise.
 * Returns null when the text is not a valid amount with at most two decimals.
 * Does not use floating point.
 */
export function parseRupeesToPaise(input: string): Paise | null {
  if (typeof input !== 'string') return null;
  const cleaned = toAsciiDigits(input)
    .replace(/[₹,\s]/g, '')
    .replace(/^rs\.?/i, '')
    .replace(/^inr/i, '');
  if (!/^\d{1,12}(\.\d{0,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const paise = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(paise)) return null;
  return paise;
}

/** Converts Devanagari digits (०-९) to ASCII digits. */
export function toAsciiDigits(s: string): string {
  return s.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
}

/** Indian digit grouping: 1234567 -> "12,34,567". */
export function groupIndian(whole: number): string {
  const s = String(Math.abs(Math.trunc(whole)));
  if (s.length <= 3) return s;
  const last3 = s.slice(-3);
  let rest = s.slice(0, -3);
  const parts: string[] = [];
  while (rest.length > 2) {
    parts.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  if (rest) parts.unshift(rest);
  return parts.join(',') + ',' + last3;
}

export interface FormatOptions {
  /** Show paise even when zero, e.g. ₹250.00. Default: only when non-zero. */
  alwaysPaise?: boolean;
  /** Omit the ₹ symbol. */
  noSymbol?: boolean;
  /** Prefix "+" for positive values. */
  signed?: boolean;
}

/** Formats paise as Indian Rupees, e.g. 125000050 -> "₹12,50,000.50". */
export function formatINR(paise: Paise, opts: FormatOptions = {}): string {
  if (!isValidPaise(paise)) return '—';
  const neg = paise < 0;
  const abs = Math.abs(paise);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  let out = groupIndian(whole);
  if (frac !== 0 || opts.alwaysPaise) out += '.' + String(frac).padStart(2, '0');
  if (!opts.noSymbol) out = '₹' + out;
  if (neg) out = '−' + out;
  else if (opts.signed && paise > 0) out = '+' + out;
  return out;
}

/** Plain rupee string for form fields: 25050 -> "250.50", 25000 -> "250". */
export function paiseToInput(paise: Paise): string {
  const whole = Math.floor(Math.abs(paise) / 100);
  const frac = Math.abs(paise) % 100;
  return (paise < 0 ? '-' : '') + whole + (frac ? '.' + String(frac).padStart(2, '0') : '');
}

export function sumPaise(values: Iterable<Paise>): Paise {
  let t = 0;
  for (const v of values) {
    if (!isValidPaise(v)) throw new RangeError('invalid_amount');
    t += v;
    if (!Number.isSafeInteger(t)) throw new RangeError('overflow');
  }
  return t;
}

/** Converts a value returned by PostgREST (bigint may arrive as number or string) to paise. */
export function fromDb(v: unknown): Paise {
  if (typeof v === 'number' && Number.isSafeInteger(v)) return v;
  if (typeof v === 'string' && /^-?\d+$/.test(v)) {
    const n = Number(v);
    if (Number.isSafeInteger(n)) return n;
  }
  if (v === null || v === undefined) return 0;
  throw new RangeError('invalid_amount_from_db');
}
