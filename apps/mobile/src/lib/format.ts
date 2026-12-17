import { formatBusinessDate, formatINR, type Paise } from '@rjps/shared';
import i18n, { currentLang } from './i18n';
import type { Category, Kind, RecordRow } from './api';

export const inr = (p: Paise, opts?: Parameters<typeof formatINR>[1]) => formatINR(p, opts);
export const dateLabel = (d: string, withYear = false) => formatBusinessDate(d, currentLang(), withYear);

const SYSTEM = ['food', 'accommodation', 'travel', 'fuel', 'materials', 'tools', 'utilities', 'labour', 'other'];

export function categoryName(id: string | null | undefined, cat?: Pick<Category, 'name_en' | 'name_hi'> | null, fallback?: { en?: string | null; hi?: string | null }): string {
  if (!id) return '—';
  if (SYSTEM.includes(id)) return i18n.t(`categories.${id}`);
  const en = cat?.name_en ?? fallback?.en ?? id;
  const hi = cat?.name_hi ?? fallback?.hi;
  return currentLang() === 'hi' && hi ? hi : en;
}

export const recordCategory = (r: RecordRow) => categoryName(r.category_id, null, { en: r.category_name_en, hi: r.category_name_hi });

export const kindLabel = (k: Kind) => i18n.t(`kinds.${k}`);

/** Sign as seen from the company's books: money out to workers and expenses are outflows. */
export function recordTone(r: RecordRow): 'out' | 'in' | 'neutral' {
  if (r.kind === 'advance_return') return 'in';
  if (r.kind === 'reversal') return 'neutral';
  return 'out';
}
