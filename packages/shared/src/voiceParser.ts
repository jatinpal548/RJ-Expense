/**
 * Deterministic parser for spoken expense sentences in Hindi, English and Hinglish.
 *
 * Design rules:
 *  - Never guess. Ranges ("दो-तीन सौ"), alternatives ("दो सौ या तीन सौ") and approximations
 *    ("लगभग 500") are reported as ambiguous with no amount filled in.
 *  - Output is only a suggestion for an editable form; it never creates a transaction.
 */
import { CATEGORY_SYNONYMS, type SystemCategoryId } from './categories';
import { toAsciiDigits } from './money';

export type VoiceIssue =
  | 'ambiguous_amount'
  | 'approximate_amount'
  | 'multiple_categories'
  | 'missing_category'
  | 'missing_amount'
  | 'too_many_items';

export interface VoiceDraft {
  amountPaise: number | null;
  categoryId: SystemCategoryId | null;
  issues: VoiceIssue[];
}

export interface VoiceParseResult {
  transcript: string;
  status: 'ok' | 'needs_review' | 'no_amount' | 'empty';
  drafts: VoiceDraft[];
  /** Relative day offset spoken (0 = today, -1 = yesterday) or null if not mentioned. */
  dayOffset: number | null;
  issues: VoiceIssue[];
}

export const MAX_VOICE_ITEMS = 5;

/* ------------------------------------------------------------------ normalization */

export function normalizeSpeech(s: string): string {
  return toAsciiDigits(s.normalize('NFC'))
    .toLowerCase()
    .replace(/़/g, '') // nukta
    .replace(/ँ/g, 'ं') // chandrabindu -> anusvara
    .replace(/(\d),(?=\d{2,3}\b)/g, '$1') // 2,500 -> 2500 ; 1,00,000 -> 100000
    .replace(/(\d),(?=\d{2,3}\b)/g, '$1')
    .replace(/₹/g, ' ₹ ')
    .replace(/\brs\.?(?=\s|\d|$)/g, ' rs ')
    .replace(/(\d)(रुपये|रुपए|रु)/g, '$1 $2')
    .replace(/[।!?;:|]+/g, ' , ')
    .replace(/,(?!\d)/g, ' , ')
    .replace(/\s+/g, ' ')
    .trim();
}

const n = (s: string) => normalizeSpeech(s);

/* ------------------------------------------------------------------ vocabulary */

const HINDI_1_99: string[][] = [
  [],
  ['एक'], ['दो'], ['तीन'], ['चार'], ['पांच', 'पाँच'], ['छह', 'छः', 'छे', 'छै', 'छ'], ['सात'], ['आठ'], ['नौ'], ['दस'],
  ['ग्यारह'], ['बारह'], ['तेरह'], ['चौदह'], ['पंद्रह', 'पन्द्रह'], ['सोलह'], ['सत्रह'], ['अठारह', 'अट्ठारह'], ['उन्नीस'], ['बीस'],
  ['इक्कीस'], ['बाईस'], ['तेईस'], ['चौबीस'], ['पच्चीस'], ['छब्बीस'], ['सत्ताईस'], ['अट्ठाईस', 'अठाईस'], ['उनतीस', 'उन्तीस'], ['तीस'],
  ['इकतीस', 'इकत्तीस'], ['बत्तीस'], ['तैंतीस', 'तेंतीस'], ['चौंतीस'], ['पैंतीस'], ['छत्तीस'], ['सैंतीस'], ['अड़तीस'], ['उनतालीस', 'उन्तालीस'], ['चालीस'],
  ['इकतालीस'], ['बयालीस'], ['तैंतालीस'], ['चवालीस', 'चौवालीस'], ['पैंतालीस'], ['छियालीस'], ['सैंतालीस'], ['अड़तालीस'], ['उनचास'], ['पचास'],
  ['इक्यावन'], ['बावन'], ['तिरेपन', 'तिरपन'], ['चौवन', 'चौव्वन'], ['पचपन'], ['छप्पन'], ['सत्तावन'], ['अट्ठावन', 'अठावन'], ['उनसठ'], ['साठ'],
  ['इकसठ'], ['बासठ'], ['तिरेसठ', 'तिरसठ'], ['चौंसठ'], ['पैंसठ'], ['छियासठ'], ['सड़सठ', 'सरसठ'], ['अड़सठ'], ['उनहत्तर'], ['सत्तर'],
  ['इकहत्तर'], ['बहत्तर'], ['तिहत्तर'], ['चौहत्तर'], ['पचहत्तर'], ['छिहत्तर'], ['सतहत्तर'], ['अठहत्तर'], ['उन्यासी', 'उनासी'], ['अस्सी'],
  ['इक्यासी'], ['बयासी'], ['तिरासी'], ['चौरासी'], ['पचासी'], ['छियासी'], ['सत्तासी'], ['अट्ठासी'], ['नवासी', 'नव्वासी'], ['नब्बे'],
  ['इक्यानवे'], ['बानवे'], ['तिरानवे'], ['चौरानवे'], ['पचानवे', 'पंचानवे'], ['छियानवे'], ['सत्तानवे'], ['अट्ठानवे'], ['निन्यानवे', 'निन्यानबे'],
];

const ROMAN_UNITS: Record<string, number> = {
  ek: 1, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5, paach: 5, chhe: 6, chhah: 6, chah: 6, saat: 7,
  aath: 8, ath: 8, gyarah: 11, gyara: 11, barah: 12, bara: 12, terah: 13, chaudah: 14, pandrah: 15, solah: 16,
  satrah: 17, atharah: 18, unnis: 19, bees: 20, bis: 20, pachees: 25, pachis: 25, pachchis: 25, tees: 30, tis: 30,
  paintees: 35, pentis: 35, chalis: 40, chaalis: 40, pachas: 50, pachaas: 50, sattar: 70, assi: 80, nabbe: 90,
  // English
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

/** Romanized words that are also common non-number words; only numbers next to other number context. */
const AMBIGUOUS_UNITS: Record<string, number> = { do: 2, nau: 9, das: 10, saath: 60, sath: 60 };
const AMBIGUOUS_MULT: Record<string, number> = { so: 100 };

const MULTIPLIERS: Record<string, number> = {
  [n('सौ')]: 100, sau: 100, hundred: 100,
  [n('हज़ार')]: 1000, [n('हजार')]: 1000, hazaar: 1000, hazar: 1000, hajar: 1000, hajaar: 1000, thousand: 1000,
  [n('लाख')]: 100000, lakh: 100000, lac: 100000, lakhs: 100000,
};

/** Standalone fractional values. */
const FRACTIONS: Record<string, number> = {
  [n('डेढ़')]: 1.5, [n('डेढ')]: 1.5, dedh: 1.5, derh: 1.5,
  [n('ढाई')]: 2.5, dhai: 2.5, dhaai: 2.5, adhai: 2.5,
};

/** Modifiers applied to the following number: सवा (+¼), साढ़े (+½), पौने (−¼). */
const MODIFIERS: Record<string, number> = {
  [n('सवा')]: 0.25, sawa: 0.25, sava: 0.25,
  [n('साढ़े')]: 0.5, [n('साढे')]: 0.5, sade: 0.5, saade: 0.5, sadhe: 0.5, saadhe: 0.5,
  [n('पौने')]: -0.25, paune: -0.25, pone: -0.25,
};

const CURRENCY = new Set(
  ['रुपये', 'रुपए', 'रुपया', 'रुपयों', 'रूपये', 'रूपए', 'रूपया', 'रु', 'rupaye', 'rupaiye', 'rupees', 'rupee', 'rupay', 'rupiya', 'rupye', 'rupe', 'rs', 'inr', '₹', 'rupaya'].map(n),
);

const ALTERNATIVE = new Set(['या', 'अथवा', 'ya', 'or', 'yaa'].map(n));
const APPROX = new Set(['लगभग', 'करीब', 'क़रीब', 'तकरीबन', 'अंदाजन', 'around', 'approx', 'approximately', 'about', 'lagbhag', 'karib', 'kareeb', 'takriban', 'roughly'].map(n));
const SEPARATORS = new Set(['और', 'तथा', 'फिर', 'aur', 'and', 'phir', 'fir', 'plus', ','].map(n));

const DAY_WORDS: Record<string, number> = {
  [n('आज')]: 0, aaj: 0, aj: 0, today: 0,
  [n('कल')]: -1, kal: -1, yesterday: -1,
  [n('परसों')]: -2, parso: -2, parson: -2, parsoon: -2,
};

const UNIT_LOOKUP: Map<string, number> = (() => {
  const m = new Map<string, number>();
  HINDI_1_99.forEach((words, value) => words.forEach((w) => m.set(n(w), value)));
  for (const [w, v] of Object.entries(ROMAN_UNITS)) m.set(w, v);
  return m;
})();

const CATEGORY_LOOKUP: { phrase: string; id: SystemCategoryId }[] = (() => {
  const out: { phrase: string; id: SystemCategoryId }[] = [];
  for (const [id, words] of Object.entries(CATEGORY_SYNONYMS) as [SystemCategoryId, string[]][]) {
    for (const w of words) out.push({ phrase: n(w).replace(/-/g, ' '), id });
  }
  // longer phrases first so "aane jaane" wins over shorter overlaps
  return out.sort((a, b) => b.phrase.length - a.phrase.length);
})();

/* ------------------------------------------------------------------ tokenization */

type Tok =
  | { k: 'unit'; v: number; i: number }
  | { k: 'mult'; v: number; i: number }
  | { k: 'frac'; v: number; i: number }
  | { k: 'mod'; v: number; i: number }
  | { k: 'cur'; i: number }
  | { k: 'alt'; i: number }
  | { k: 'approx'; i: number }
  | { k: 'sep'; i: number }
  | { k: 'word'; w: string; i: number }
  | { k: 'amb'; w: string; i: number };

function classify(word: string, i: number): Tok[] {
  if (/^\d+(\.\d{1,2})?$/.test(word)) return [{ k: 'unit', v: Number(word), i }];
  const km = /^(\d+(?:\.\d+)?)k$/.exec(word);
  if (km) return [{ k: 'unit', v: Number(km[1]), i }, { k: 'mult', v: 1000, i }];
  const rs = /^(?:rs|₹)(\d+(?:\.\d{1,2})?)$/.exec(word);
  if (rs) return [{ k: 'cur', i }, { k: 'unit', v: Number(rs[1]), i }];
  if (UNIT_LOOKUP.has(word)) return [{ k: 'unit', v: UNIT_LOOKUP.get(word)!, i }];
  if (word in MULTIPLIERS) return [{ k: 'mult', v: MULTIPLIERS[word]!, i }];
  if (word in FRACTIONS) return [{ k: 'frac', v: FRACTIONS[word]!, i }];
  if (word in MODIFIERS) return [{ k: 'mod', v: MODIFIERS[word]!, i }];
  if (CURRENCY.has(word)) return [{ k: 'cur', i }];
  if (ALTERNATIVE.has(word)) return [{ k: 'alt', i }];
  if (APPROX.has(word)) return [{ k: 'approx', i }];
  if (SEPARATORS.has(word)) return [{ k: 'sep', i }];
  if (word in AMBIGUOUS_UNITS || word in AMBIGUOUS_MULT) return [{ k: 'amb', w: word, i }];
  // numeric range written with a hyphen: "दो-तीन", "200-300"
  if (word.includes('-')) {
    const parts = word.split('-').filter(Boolean);
    const numeric = parts.every((p) => /^\d+$/.test(p) || UNIT_LOOKUP.has(p) || p in AMBIGUOUS_UNITS);
    if (parts.length === 2 && numeric) {
      return [...classify(parts[0]!, i), { k: 'alt', i }, ...classify(parts[1]!, i)];
    }
  }
  return [{ k: 'word', w: word, i }];
}

const isNumberish = (t: Tok | undefined) => !!t && (t.k === 'unit' || t.k === 'mult' || t.k === 'frac' || t.k === 'mod' || t.k === 'cur');

function resolveAmbiguous(toks: Tok[]): Tok[] {
  const out = [...toks];
  for (let pass = 0; pass < 3; pass++) {
    for (let j = 0; j < out.length; j++) {
      const t = out[j]!;
      if (t.k !== 'amb') continue;
      if (isNumberish(out[j - 1]) || isNumberish(out[j + 1])) {
        out[j] = t.w in AMBIGUOUS_UNITS ? { k: 'unit', v: AMBIGUOUS_UNITS[t.w]!, i: t.i } : { k: 'mult', v: AMBIGUOUS_MULT[t.w]!, i: t.i };
      }
    }
  }
  return out.map((t) => (t.k === 'amb' ? { k: 'word', w: t.w, i: t.i } : t));
}

/* ------------------------------------------------------------------ number evaluation */

interface NumberSpan {
  value: number | null; // rupees
  ambiguous: boolean;
  start: number;
  end: number;
}

/** Evaluates consecutive number tokens into one or more spans. */
function evaluateNumbers(toks: Tok[]): NumberSpan[] {
  const spans: NumberSpan[] = [];
  let total = 0;
  let current = 0;
  let mod = 0;
  let last: Tok['k'] | null = null;
  let lastUnit = 0;
  let start = -1;
  let end = -1;
  let ambiguous = false;
  let active = false;

  const flush = () => {
    if (!active) return;
    const v = total + current;
    spans.push({ value: v > 0 ? v : null, ambiguous, start, end });
    total = 0; current = 0; mod = 0; last = null; lastUnit = 0; ambiguous = false; active = false;
  };

  for (const t of toks) {
    if (t.k === 'unit' || t.k === 'frac') {
      const base = t.v + (mod !== 0 ? mod : 0);
      if (active && (last === 'unit' || last === 'frac')) {
        // "twenty five" style compounds are valid; anything else is two numbers back to back
        const compound = t.k === 'unit' && lastUnit >= 20 && lastUnit % 10 === 0 && lastUnit < 100 && t.v > 0 && t.v < 10 && mod === 0;
        if (compound) {
          current += t.v;
          lastUnit = t.v;
          end = t.i;
          continue;
        }
        // two separate numbers spoken together ("दो तीन सौ") – a range, never guess
        ambiguous = true;
      }
      if (!active) { active = true; start = t.i; }
      current += base;
      mod = 0;
      last = t.k;
      lastUnit = t.v;
      end = t.i;
    } else if (t.k === 'mod') {
      if (!active) { active = true; start = t.i; }
      mod = t.v;
      last = 'mod';
      end = t.i;
    } else if (t.k === 'mult') {
      if (!active) { active = true; start = t.i; }
      let unit = current === 0 ? 1 : current;
      if (mod !== 0) { unit = (current === 0 ? 1 : current) + mod; mod = 0; }
      if (t.v === 100) {
        if (current >= 100) ambiguous = true;
        current = unit * 100;
      } else {
        total += unit * t.v;
        current = 0;
      }
      last = 'mult';
      end = t.i;
    } else if (t.k === 'cur') {
      // currency marker ends a number
      flush();
    } else {
      flush();
    }
  }
  flush();
  return spans;
}

/* ------------------------------------------------------------------ clause handling */

interface Clause {
  toks: Tok[];
  words: string[];
}

function categoriesIn(words: string[]): { id: SystemCategoryId; pos: number }[] {
  const text = ' ' + words.map((w) => w.replace(/-/g, ' ')).join(' ') + ' ';
  const found: { id: SystemCategoryId; pos: number }[] = [];
  let masked = text;
  for (const { phrase, id } of CATEGORY_LOOKUP) {
    const needle = ' ' + phrase + ' ';
    let idx = masked.indexOf(needle);
    while (idx !== -1) {
      found.push({ id, pos: idx });
      masked = masked.slice(0, idx + 1) + ' '.repeat(phrase.length) + masked.slice(idx + 1 + phrase.length);
      idx = masked.indexOf(needle);
    }
  }
  return found.sort((a, b) => a.pos - b.pos);
}

const toPaise = (rupees: number): number | null => {
  const p = Math.round(rupees * 100);
  if (!Number.isSafeInteger(p) || p <= 0) return null;
  if (Math.abs(p - rupees * 100) > 1e-6) return null;
  return p;
};

export function parseExpenseSpeech(transcript: string): VoiceParseResult {
  const raw = (transcript ?? '').trim();
  const empty: VoiceParseResult = { transcript: raw, status: 'empty', drafts: [], dayOffset: null, issues: [] };
  if (!raw) return empty;

  const words = normalizeSpeech(raw).split(' ').filter(Boolean);
  let toks: Tok[] = [];
  words.forEach((w, i) => toks.push(...classify(w, i)));
  toks = resolveAmbiguous(toks);

  let dayOffset: number | null = null;
  for (const t of toks) if (t.k === 'word' && t.w in DAY_WORDS) dayOffset = DAY_WORDS[t.w]!;

  // split into clauses on separators
  const clauses: Clause[] = [];
  let cur: Tok[] = [];
  const pushClause = () => {
    if (cur.length) clauses.push({ toks: cur, words: cur.filter((t): t is Extract<Tok, { k: 'word' }> => t.k === 'word').map((t) => t.w) });
    cur = [];
  };
  for (const t of toks) {
    if (t.k === 'sep') pushClause();
    else cur.push(t);
  }
  pushClause();

  // merge clauses with no number into the next clause (e.g. "खाना और चाय के 200")
  const merged: Clause[] = [];
  let carry: Clause | null = null;
  for (const c of clauses) {
    const hasNum = c.toks.some((t) => t.k === 'unit' || t.k === 'frac' || t.k === 'mult');
    const combined: Clause = carry ? { toks: [...carry.toks, ...c.toks], words: [...carry.words, ...c.words] } : c;
    if (!hasNum) { carry = combined; continue; }
    merged.push(combined);
    carry = null;
  }
  if (carry) {
    if (merged.length) {
      const lastC = merged[merged.length - 1]!;
      merged[merged.length - 1] = { toks: [...lastC.toks, ...carry.toks], words: [...lastC.words, ...carry.words] };
    } else merged.push(carry);
  }

  const drafts: VoiceDraft[] = [];
  const globalIssues = new Set<VoiceIssue>();

  for (const c of merged) {
    const spans = evaluateNumbers(c.toks);
    const cats = categoriesIn(c.words);
    const distinctCats = [...new Set(cats.map((x) => x.id))];
    const hasAlt = c.toks.some((t) => t.k === 'alt');
    const hasApprox = c.toks.some((t) => t.k === 'approx');

    if (spans.length === 0) {
      if (distinctCats.length) {
        drafts.push({ amountPaise: null, categoryId: distinctCats.length === 1 ? distinctCats[0]! : null, issues: ['missing_amount'] });
        globalIssues.add('missing_amount');
      }
      continue;
    }

    if (hasAlt || spans.some((s) => s.ambiguous)) {
      drafts.push({ amountPaise: null, categoryId: distinctCats.length === 1 ? distinctCats[0]! : null, issues: ['ambiguous_amount'] });
      globalIssues.add('ambiguous_amount');
      continue;
    }

    if (spans.length === 1) {
      const issues: VoiceIssue[] = [];
      const paise = toPaise(spans[0]!.value ?? 0);
      if (paise === null) issues.push('missing_amount');
      if (hasApprox) issues.push('approximate_amount');
      let categoryId: SystemCategoryId | null = null;
      if (distinctCats.length === 1) categoryId = distinctCats[0]!;
      else if (distinctCats.length > 1) issues.push('multiple_categories');
      else issues.push('missing_category');
      issues.forEach((x) => globalIssues.add(x));
      drafts.push({ amountPaise: hasApprox ? null : paise, categoryId, issues });
      continue;
    }

    // several amounts in one clause: pair in order only when categories line up one-to-one
    if (cats.length === spans.length) {
      spans.forEach((s, idx) => {
        const issues: VoiceIssue[] = [];
        const paise = toPaise(s.value ?? 0);
        if (paise === null) issues.push('missing_amount');
        if (hasApprox) issues.push('approximate_amount');
        issues.forEach((x) => globalIssues.add(x));
        drafts.push({ amountPaise: hasApprox ? null : paise, categoryId: cats[idx]!.id, issues });
      });
    } else {
      drafts.push({ amountPaise: null, categoryId: null, issues: ['ambiguous_amount'] });
      globalIssues.add('ambiguous_amount');
    }
  }

  if (drafts.length > MAX_VOICE_ITEMS) {
    return { transcript: raw, status: 'needs_review', drafts: drafts.slice(0, MAX_VOICE_ITEMS), dayOffset, issues: [...globalIssues, 'too_many_items'] };
  }

  const anyAmount = drafts.some((d) => d.amountPaise !== null) || globalIssues.has('ambiguous_amount') || globalIssues.has('approximate_amount');
  if (!drafts.length || !anyAmount) {
    return { transcript: raw, status: 'no_amount', drafts, dayOffset, issues: [...globalIssues] };
  }
  const ok = drafts.every((d) => d.issues.length === 0 && d.amountPaise !== null && d.categoryId !== null);
  return { transcript: raw, status: ok ? 'ok' : 'needs_review', drafts, dayOffset, issues: [...globalIssues] };
}

/* ------------------------------------------------------------------ speech output helpers */

const HI_WORDS = HINDI_1_99.map((w) => w[0] ?? '');

/** Converts an integer rupee amount to Hindi words for TTS: 250 -> "दो सौ पचास". */
export function rupeesToHindiWords(rupees: number): string {
  if (!Number.isSafeInteger(rupees) || rupees < 0) return String(rupees);
  if (rupees === 0) return 'शून्य';
  const parts: string[] = [];
  let r = rupees;
  const crore = Math.floor(r / 1_00_00_000); r %= 1_00_00_000;
  const lakh = Math.floor(r / 1_00_000); r %= 1_00_000;
  const thousand = Math.floor(r / 1000); r %= 1000;
  const hundred = Math.floor(r / 100); r %= 100;
  if (crore) parts.push(rupeesToHindiWords(crore), 'करोड़');
  if (lakh) parts.push(HI_WORDS[lakh]!, 'लाख');
  if (thousand) parts.push(HI_WORDS[thousand]!, 'हज़ार');
  if (hundred) parts.push(HI_WORDS[hundred]!, 'सौ');
  if (r) parts.push(HI_WORDS[r]!);
  return parts.join(' ');
}

/** Spoken form of a paise amount: Hindi words or English digits. */
export function spokenAmount(paise: number, lang: 'hi' | 'en'): string {
  const rupees = Math.floor(paise / 100);
  const p = paise % 100;
  if (lang === 'hi') {
    return `${rupeesToHindiWords(rupees)} रुपये` + (p ? ` ${rupeesToHindiWords(p)} पैसे` : '');
  }
  return `${rupees} rupees` + (p ? ` and ${p} paise` : '');
}
