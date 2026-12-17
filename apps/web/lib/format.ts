import { formatBusinessDate, formatINR, type Paise } from '@rjps/shared';
import { currentLang, translate } from './i18n';
import type { Category, Kind, RecordRow } from './api';

export const inr = (p: Paise, opts?: Parameters<typeof formatINR>[1]) => formatINR(p, opts);
export const dateLabel = (d: string, withYear = false) => formatBusinessDate(d, currentLang(), withYear);

const SYSTEM = ['food', 'accommodation', 'travel', 'fuel', 'materials', 'tools', 'utilities', 'labour', 'other'];

export function categoryName(id: string | null | undefined, cat?: Pick<Category, 'name_en' | 'name_hi'> | null, fb?: { en?: string | null; hi?: string | null }): string {
  if (!id) return '—';
  if (SYSTEM.includes(id)) return translate(`categories.${id}`);
  const en = cat?.name_en ?? fb?.en ?? id;
  const hi = cat?.name_hi ?? fb?.hi;
  return currentLang() === 'hi' && hi ? hi : en;
}
export const recordCategory = (r: RecordRow) => categoryName(r.category_id, null, { en: r.category_name_en, hi: r.category_name_hi });
export const kindLabel = (k: Kind) => translate(`kinds.${k}`);
