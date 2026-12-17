import { en } from './en';
import { hi } from './hi';

export { en, hi };
export type { Dictionary } from './en';
export const resources = { en: { translation: en }, hi: { translation: hi } } as const;
export type Lang = 'hi' | 'en';
export const LANGS: Lang[] = ['hi', 'en'];
