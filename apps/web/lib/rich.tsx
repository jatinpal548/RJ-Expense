import { Fragment, type ReactNode } from 'react';

// "Roman words (देवनागरी)" — the bracket is a transliteration aid for Hinglish mode
const PAIR = /\s*\(([^()]*[ऀ-ॿ][^()]*)\)/g;

/** Renders bracketed Devanagari as smaller, muted secondary text. Non-strings pass through. */
export function rich(text: ReactNode): ReactNode {
  if (typeof text !== 'string' || !/[ऀ-ॿ]/.test(text) || !text.includes('(')) return text;
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(PAIR)) {
    out.push(text.slice(last, m.index));
    out.push(<span key={m.index} className="hi-sub"> ({m[1]})</span>);
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out.map((p, i) => <Fragment key={i}>{p}</Fragment>)}</>;
}

/** Roman part only — for tight spaces (tabs, status pills). */
export const roman = (text: string) => text.replace(PAIR, '').trim();

/** Devanagari part of "Roman (देवनागरी)", if present. */
export const devanagari = (text: string) => [...text.matchAll(PAIR)].map((m) => m[1]).join(' ') || null;

/** Speech text: every "Roman (देवनागरी)" pair becomes just the Devanagari, so it is spoken once. */
export const speakable = (text: string) => text.replace(/([^()।.,:?!]*?)\s*\(([^()]*[ऀ-ॿ][^()]*)\)/g, ' $2').replace(/\s+/g, ' ').trim();
