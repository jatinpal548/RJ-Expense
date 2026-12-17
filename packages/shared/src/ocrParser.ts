/**
 * Parses text recognized from payment screenshots (UPI apps, bank apps) and bills.
 * Produces suggestions only. Every field may be null; nothing is inferred as zero.
 */
import { parseRupeesToPaise, toAsciiDigits } from './money';
import { isBusinessDate, type BusinessDate } from './dates';

export interface OcrLine {
  text: string;
  /** Bounding box height in px when available; larger text is usually the paid amount. */
  height?: number;
  top?: number;
}

export type PaymentStatus = 'success' | 'failed' | 'pending' | 'unclear';
export type PaymentMethod = 'upi' | 'bank' | 'cash' | 'other';

export interface AmountCandidate {
  paise: number;
  line: string;
  score: number;
  label: 'paid' | 'balance' | 'fee' | 'cashback' | 'total' | 'unknown';
}

export interface PaymentOcrResult {
  amountPaise: number | null;
  amountCandidates: AmountCandidate[];
  /** True when more than one plausible debit amount exists. */
  amountAmbiguous: boolean;
  status: PaymentStatus;
  date: BusinessDate | null;
  reference: string | null;
  receiver: string | null;
  method: PaymentMethod | null;
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
  'जनवरी': 1, 'फरवरी': 2, 'मार्च': 3, 'अप्रैल': 4, 'मई': 5, 'जून': 6, 'जुलाई': 7, 'अगस्त': 8, 'सितंबर': 9, 'सितम्बर': 9,
  'अक्टूबर': 10, 'नवंबर': 11, 'नवम्बर': 11, 'दिसंबर': 12, 'दिसम्बर': 12,
};

const pad = (x: number) => String(x).padStart(2, '0');

function mkDate(y: number, m: number, d: number): BusinessDate | null {
  if (y < 100) y += 2000;
  const s = `${y}-${pad(m)}-${pad(d)}`;
  return isBusinessDate(s) ? s : null;
}

export function extractDate(text: string): BusinessDate | null {
  const t = toAsciiDigits(text).toLowerCase();
  let m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(t);
  if (m) return mkDate(+m[1]!, +m[2]!, +m[3]!);
  m = /\b(\d{1,2})[/.\-:](\d{1,2})[/.\-:](\d{2,4})\b/.exec(t);
  if (m) return mkDate(+m[3]!, +m[2]!, +m[1]!); // Indian D/M/Y
  m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-zऀ-ॿ]+)[,\s]+(\d{4})\b/.exec(t);
  if (m && MONTHS[m[2]!] !== undefined) return mkDate(+m[3]!, MONTHS[m[2]!]!, +m[1]!);
  m = /\b([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/.exec(t);
  if (m && MONTHS[m[1]!] !== undefined) return mkDate(+m[3]!, MONTHS[m[1]!]!, +m[2]!);
  return null;
}

const FAILED = /\b(failed|failure|declined|unsuccessful|rejected|reversed|cancelled|canceled)\b|असफल|विफल|फेल/i;
const PENDING = /\b(pending|processing|in progress|awaiting|under process|initiated)\b|लंबित|प्रक्रिया/i;
const SUCCESS = /\b(successful|success|paid|completed|sent|debited|money sent|payment done|transferred)\b|सफल|भुगतान हो गया|भेजे गए/i;

/**
 * Failure and pending words always win: a screenshot is never treated as successful if it mentions either.
 * Labels such as "Paid to", "Debited from" or "will be refunded if debited" are not success signals.
 */
export function extractStatus(lines: string[]): PaymentStatus {
  const text = lines.join('\n');
  if (FAILED.test(text)) return 'failed';
  if (PENDING.test(text)) return 'pending';
  const cleaned = text.replace(/\b(paid to|sent to|debited from|if debited|will be debited|to be debited)\b/gi, ' ');
  return SUCCESS.test(cleaned) ? 'success' : 'unclear';
}

const REF_LABEL = /(utr|upi\s*(?:transaction\s*)?(?:id|ref(?:erence)?)|transaction\s*(?:id|no|number)|txn\s*(?:id|no)|ref(?:erence)?\s*(?:no|number|id)?|rrn)\s*[:.#-]?\s*([a-z0-9]{8,30})/i;

export function extractReference(lines: string[]): string | null {
  for (let i = 0; i < lines.length; i++) {
    const line = toAsciiDigits(lines[i]!);
    const m = REF_LABEL.exec(line);
    if (m && /\d{6,}/.test(m[2]!)) return m[2]!.toUpperCase();
    // label on one line, value on the next
    if (/^(utr|upi\s*(transaction\s*)?(id|ref)|transaction\s*id|ref(erence)?\s*no\.?)\s*:?\s*$/i.test(line.trim())) {
      const next = toAsciiDigits(lines[i + 1] ?? '').replace(/\s+/g, '');
      if (/^[a-z0-9]{8,30}$/i.test(next) && /\d{6,}/.test(next)) return next.toUpperCase();
    }
  }
  const joined = toAsciiDigits(lines.join(' '));
  const twelve = /\b(\d{12})\b/.exec(joined); // UPI RRN is 12 digits
  return twelve ? twelve[1]! : null;
}

export function extractReceiver(lines: string[]): string | null {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    const m = /^(?:paid to|sent to|to|transferred to|payee|beneficiary|प्राप्तकर्ता|को भेजा)\s*[:\-]?\s*(.*)$/i.exec(line);
    if (m) {
      const val = (m[1] ?? '').trim() || (lines[i + 1] ?? '').trim();
      if (val && !/[₹\d]{4,}/.test(val)) return val.slice(0, 80);
    }
  }
  const upi = lines.find((l) => /[a-z0-9._-]+@[a-z]{3,}/i.test(l));
  if (upi) {
    const idx = lines.indexOf(upi);
    const prev = (lines[idx - 1] ?? '').trim();
    if (prev && /^[a-zऀ-ॿ .]{3,60}$/i.test(prev)) return prev;
    return (/[a-z0-9._-]+@[a-z]{3,}/i.exec(upi)?.[0] ?? null);
  }
  return null;
}

export function extractMethod(lines: string[]): PaymentMethod | null {
  const t = lines.join(' ');
  if (/\bupi\b|@[a-z]{3,}|gpay|google pay|phonepe|paytm|bhim/i.test(t)) return 'upi';
  if (/\b(imps|neft|rtgs|account no|a\/c|ifsc|bank transfer)\b/i.test(t)) return 'bank';
  return null;
}

// "₹" is often OCR'd as %, F, z or =; treat those glued to a number like a currency sign
const AMOUNT_RE = /(?:₹|rs\.?|inr|(?<![a-z0-9])[%Fz=](?=\d))\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)|([0-9]{1,3}(?:,[0-9]{2,3})+(?:\.[0-9]{1,2})?)|\b([0-9]+\.[0-9]{2})\b/gi;

function labelFor(line: string): AmountCandidate['label'] {
  const l = line.toLowerCase();
  if (/balance|bal\b|available|शेष/.test(l)) return 'balance';
  if (/fee|charge|gst|tax|convenience|surcharge|शुल्क/.test(l)) return 'fee';
  if (/cashback|reward|scratch|offer/.test(l)) return 'cashback';
  if (/grand total|net amount|total amount|total|amount paid|you paid|paid|debited|कुल|amount/.test(l)) return 'total';
  return 'unknown';
}

export function extractAmounts(lines: OcrLine[]): AmountCandidate[] {
  const out: AmountCandidate[] = [];
  const maxH = Math.max(1, ...lines.map((l) => l.height ?? 0));
  lines.forEach((ln, idx) => {
    const text = toAsciiDigits(ln.text);
    // skip lines that are obviously identifiers / phone numbers / times
    if (/(utr|ref|transaction id|txn|a\/c|account|mobile|phone|\+91)/i.test(text)) return;
    // a bare number alone on the largest-text line is the headline amount whose "₹" the OCR dropped
    const bare = /^\s*([0-9]{1,3}(?:,[0-9]{2,3})*|[0-9]{1,7})(?:\.[0-9]{1,2})?\s*$/.exec(text);
    if (bare && ln.height && ln.height >= maxH * 0.8) {
      const paise = parseRupeesToPaise(text.trim().replace(/,/g, ''));
      if (paise) out.push({ paise, line: ln.text.slice(0, 80), score: 2 + (ln.height / maxH) * 4, label: 'unknown' });
      return;
    }
    let m: RegExpExecArray | null;
    AMOUNT_RE.lastIndex = 0;
    while ((m = AMOUNT_RE.exec(text))) {
      const raw = (m[1] ?? m[2] ?? m[3] ?? '').replace(/,/g, '');
      const paise = parseRupeesToPaise(raw);
      if (paise === null || paise <= 0) continue;
      const prevLine = idx > 0 ? toAsciiDigits(lines[idx - 1]!.text) : '';
      let label = labelFor(text);
      if (label === 'unknown') label = labelFor(prevLine);
      let score = 1;
      if (m[1]) score += 3; // explicit ₹ / Rs
      if (label === 'total') score += 3;
      if (label === 'balance' || label === 'fee' || label === 'cashback') score -= 6;
      if (ln.height) score += (ln.height / maxH) * 4; // big headline amounts
      if (idx < lines.length / 2) score += 0.5;
      out.push({ paise, line: ln.text.slice(0, 80), score, label });
    }
  });
  return out.sort((a, b) => b.score - a.score);
}

export function parsePaymentScreenshot(lines: OcrLine[]): PaymentOcrResult {
  const texts = lines.map((l) => l.text);
  const candidates = extractAmounts(lines);
  const debit = candidates.filter((c) => c.label !== 'balance' && c.label !== 'fee' && c.label !== 'cashback');
  const distinct = [...new Set(debit.map((c) => c.paise))];
  const top = debit[0];
  const second = debit.find((c) => c.paise !== top?.paise);
  const ambiguous = distinct.length > 1 && !!top && !!second && top.score - second.score < 2;
  return {
    amountPaise: top && !ambiguous ? top.paise : null,
    amountCandidates: candidates.slice(0, 6),
    amountAmbiguous: ambiguous,
    status: extractStatus(texts),
    date: extractDate(texts.join('\n')),
    reference: extractReference(texts),
    receiver: extractReceiver(texts),
    method: extractMethod(texts),
  };
}

/** Bills/receipts: prefer "Total"-labelled amounts; otherwise the largest ₹ amount is only a candidate. */
export function parseReceipt(lines: OcrLine[]): { amountPaise: number | null; candidates: AmountCandidate[]; date: BusinessDate | null } {
  const candidates = extractAmounts(lines).filter((c) => c.label !== 'balance' && c.label !== 'cashback');
  const totals = candidates.filter((c) => c.label === 'total').sort((a, b) => b.paise - a.paise || b.score - a.score);
  const amount = totals[0]?.paise ?? null;
  return { amountPaise: amount, candidates: candidates.slice(0, 6), date: extractDate(lines.map((l) => l.text).join('\n')) };
}
