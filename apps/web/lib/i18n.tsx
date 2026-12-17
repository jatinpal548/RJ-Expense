'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { en, hi, type Lang } from '@rjps/translations';

type Dict = Record<string, unknown>;
const DICTS: Record<Lang, Dict> = { en: en as unknown as Dict, hi: hi as unknown as Dict };
const KEY = 'rjps-lang';

let current: Lang = 'hi';
export const currentLang = (): Lang => current;

function lookup(dict: Dict, key: string): string | undefined {
  let v: unknown = dict;
  for (const part of key.split('.')) {
    if (v && typeof v === 'object') v = (v as Dict)[part];
    else return undefined;
  }
  return typeof v === 'string' ? v : undefined;
}

/** Translate outside React (reports, speech text). */
export function translate(key: string, vars?: Record<string, string | number>, lang: Lang = current): string {
  const raw = lookup(DICTS[lang], key) ?? lookup(DICTS.en, key) ?? key;
  return vars ? raw.replace(/{{(\w+)}}/g, (_, k: string) => String(vars[k] ?? '')) : raw;
}

interface I18n { lang: Lang; chosen: boolean | null; setLang(l: Lang): void; t: typeof translate }
const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('hi');
  const [chosen, setChosen] = useState<boolean | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem(KEY);
    const l: Lang = saved === 'en' ? 'en' : 'hi';
    current = l;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading a browser-only preference after hydration
    setLangState(l);
    setChosen(saved === 'en' || saved === 'hi');
  }, []);

  useEffect(() => { document.documentElement.lang = lang === 'hi' ? 'hi-IN' : 'en-IN'; }, [lang]);

  const setLang = useCallback((l: Lang) => {
    localStorage.setItem(KEY, l);
    current = l;
    setLangState(l);
    setChosen(true);
  }, []);

  const t = useCallback((key: string, vars?: Record<string, string | number>) => translate(key, vars, lang), [lang]);
  const value = useMemo(() => ({ lang, chosen, setLang, t }), [lang, chosen, setLang, t]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('I18nProvider missing');
  return v;
}
