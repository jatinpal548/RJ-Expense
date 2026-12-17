import { describe, it, expect } from 'vitest';
import { parseExpenseSpeech, rupeesToHindiWords, spokenAmount } from '../src/voiceParser';

const one = (s: string) => parseExpenseSpeech(s);

describe('voice parser — mandatory examples', () => {
  it('आज खाने के ढाई सौ रुपये खर्च हुए → Food ₹250', () => {
    const r = one('आज खाने के ढाई सौ रुपये खर्च हुए');
    expect(r.status).toBe('ok');
    expect(r.drafts).toEqual([{ amountPaise: 25000, categoryId: 'food', issues: [] }]);
    expect(r.dayOffset).toBe(0);
  });
  it('होटल के आठ सौ रुपये दिए → Accommodation ₹800', () => {
    const r = one('होटल के आठ सौ रुपये दिए');
    expect(r.status).toBe('ok');
    expect(r.drafts[0]).toMatchObject({ amountPaise: 80000, categoryId: 'accommodation' });
  });
  it('Aaj travel mein 150 rupaye kharch hue → Travel ₹150', () => {
    const r = one('Aaj travel mein 150 rupaye kharch hue');
    expect(r.status).toBe('ok');
    expect(r.drafts[0]).toMatchObject({ amountPaise: 15000, categoryId: 'travel' });
  });
  it('होटल के 800 और खाने के 200 रुपये दिए → two drafts, total ₹1,000', () => {
    const r = one('होटल के 800 और खाने के 200 रुपये दिए');
    expect(r.status).toBe('ok');
    expect(r.drafts.map((d) => [d.categoryId, d.amountPaise])).toEqual([
      ['accommodation', 80000],
      ['food', 20000],
    ]);
    expect(r.drafts.reduce((t, d) => t + (d.amountPaise ?? 0), 0)).toBe(100000);
  });
  it('दो सौ या तीन सौ रुपये → ambiguous, no guess', () => {
    const r = one('दो सौ या तीन सौ रुपये');
    expect(r.status).not.toBe('ok');
    expect(r.issues).toContain('ambiguous_amount');
    expect(r.drafts.every((d) => d.amountPaise === null)).toBe(true);
  });
});

describe('voice parser — numbers and variants', () => {
  const cases: [string, number][] = [
    ['खाने के डेढ़ सौ रुपये', 150],
    ['खाने के सवा सौ रुपये', 125],
    ['खाने के साढ़े तीन सौ रुपये', 350],
    ['खाने के पौने दो सौ रुपये', 175],
    ['पेट्रोल के दो हज़ार पांच सौ रुपये', 2500],
    ['petrol ke do hazaar rupaye', 2000],
    ['diesel 1,250 rupees', 1250],
    ['पेट्रोल ₹१५००', 1500],
    ['tools 2k', 2000],
    ['bus ticket twenty five rupees', 25],
    ['मजदूरी के एक हजार दो सौ रुपये', 1200],
    ['सामान के एक लाख रुपये', 100000],
    ['khane ke do sau pachas rupaye', 250],
    ['खाने के 99.50 रुपये', 99.5],
    ['auto ka kiraya saath rupaye', 60],
  ];
  for (const [text, rupees] of cases) {
    it(`${text} → ₹${rupees}`, () => {
      const r = one(text);
      expect(r.drafts[0]?.amountPaise).toBe(Math.round(rupees * 100));
      expect(r.drafts[0]?.categoryId).not.toBeNull();
    });
  }
  it('range "दो-तीन सौ" is ambiguous', () => {
    expect(one('खाने के दो-तीन सौ रुपये').issues).toContain('ambiguous_amount');
  });
  it('"दो तीन सौ" spoken range is ambiguous', () => {
    expect(one('खाने के दो तीन सौ रुपये').issues).toContain('ambiguous_amount');
  });
  it('approximate amounts are not filled', () => {
    const r = one('लगभग 500 रुपये खाने के');
    expect(r.issues).toContain('approximate_amount');
    expect(r.drafts[0]?.amountPaise).toBeNull();
  });
  it('missing category asks for one', () => {
    const r = one('500 रुपये खर्च हुए');
    expect(r.status).toBe('needs_review');
    expect(r.drafts[0]).toMatchObject({ amountPaise: 50000, categoryId: null });
  });
  it('two categories with one amount is not guessed', () => {
    const r = one('होटल में खाने के 300 रुपये');
    expect(r.drafts[0]?.categoryId).toBeNull();
    expect(r.issues).toContain('multiple_categories');
  });
  it('kal = yesterday', () => {
    expect(one('kal khane ke 200 rupaye').dayOffset).toBe(-1);
  });
  it('"do" as English verb is not a number', () => {
    expect(one('do the food').status).toBe('no_amount');
  });
  it('empty input', () => {
    expect(one('   ').status).toBe('empty');
  });
  it('no-separator multi pairs in order', () => {
    const r = one('hotel 800 khana 200');
    expect(r.drafts.map((d) => d.amountPaise)).toEqual([80000, 20000]);
  });
});

describe('spoken output', () => {
  it('Hindi words', () => {
    expect(rupeesToHindiWords(250)).toBe('दो सौ पचास');
    expect(rupeesToHindiWords(1000)).toBe('एक हज़ार');
    expect(rupeesToHindiWords(125050)).toBe('एक लाख पच्चीस हज़ार पचास');
    expect(spokenAmount(25000, 'hi')).toBe('दो सौ पचास रुपये');
    expect(spokenAmount(25050, 'en')).toBe('250 rupees and 50 paise');
  });
});
