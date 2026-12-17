/**
 * Business dates are calendar dates in Asia/Kolkata (UTC+05:30, no DST).
 * Timestamps are stored in UTC; a record's business_date is the IST calendar date.
 */

export const IST_OFFSET_MINUTES = 330;
export const BUSINESS_TIMEZONE = 'Asia/Kolkata';

/** YYYY-MM-DD */
export type BusinessDate = string;

const pad = (n: number) => String(n).padStart(2, '0');

export function businessDateOf(instant: Date | number = Date.now()): BusinessDate {
  const ms = typeof instant === 'number' ? instant : instant.getTime();
  const d = new Date(ms + IST_OFFSET_MINUTES * 60_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function todayIST(now: number = Date.now()): BusinessDate {
  return businessDateOf(now);
}

export function isBusinessDate(s: unknown): s is BusinessDate {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function addDays(date: BusinessDate, days: number): BusinessDate {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function startOfMonth(date: BusinessDate): BusinessDate {
  return date.slice(0, 8) + '01';
}

export function endOfMonth(date: BusinessDate): BusinessDate {
  const [y, m] = date.split('-').map(Number) as [number, number];
  const dt = new Date(Date.UTC(y, m, 0));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export type RangePreset = 'today' | 'week' | 'month' | 'last_month' | 'all';

export function presetRange(preset: RangePreset, now: number = Date.now()): { from: BusinessDate | null; to: BusinessDate | null } {
  const today = todayIST(now);
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'week':
      return { from: addDays(today, -6), to: today };
    case 'month':
      return { from: startOfMonth(today), to: today };
    case 'last_month': {
      const prev = addDays(startOfMonth(today), -1);
      return { from: startOfMonth(prev), to: prev };
    }
    case 'all':
      return { from: null, to: null };
  }
}

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_HI = ['जन', 'फ़र', 'मार्च', 'अप्रै', 'मई', 'जून', 'जुला', 'अग', 'सित', 'अक्टू', 'नव', 'दिस'];

/** "16 Dec 2026" / "16 दिस 2026" */
export function formatBusinessDate(date: BusinessDate, lang: 'en' | 'hi' = 'en', withYear = true): string {
  if (!isBusinessDate(date)) return date;
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const mon = (lang === 'hi' ? MONTHS_HI : MONTHS_EN)[m - 1];
  return withYear ? `${d} ${mon} ${y}` : `${d} ${mon}`;
}

/** Formats a UTC ISO timestamp in IST: "16 Dec 2026, 14:05". */
export function formatTimestampIST(iso: string, lang: 'en' | 'hi' = 'en'): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const d = new Date(ms + IST_OFFSET_MINUTES * 60_000);
  return `${formatBusinessDate(businessDateOf(ms), lang)}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
