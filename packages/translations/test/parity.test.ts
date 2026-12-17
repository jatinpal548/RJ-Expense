import { describe, it, expect } from 'vitest';
import { en, hi } from '../src';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function flatten(o: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(o)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out[key] = v;
    else Object.assign(out, flatten(v as Record<string, unknown>, key));
  }
  return out;
}

const fe = flatten(en);
const fh = flatten(hi);

describe('translations', () => {
  it('hi and en have identical keys', () => {
    expect(Object.keys(fh).sort()).toEqual(Object.keys(fe).sort());
  });
  it('no empty strings and same interpolation variables', () => {
    for (const k of Object.keys(fe)) {
      expect(fe[k]!.length, k).toBeGreaterThan(0);
      expect(fh[k]!.length, k).toBeGreaterThan(0);
      const vars = (s: string) => (s.match(/{{\w+}}/g) ?? []).sort();
      expect(vars(fh[k]!), k).toEqual(vars(fe[k]!));
    }
  });
  it('every t() key used in the apps exists', () => {
    // apps/mobile is frozen and no longer kept in sync with the dictionaries
    const roots = ['apps/web/app', 'apps/web/components', 'apps/web/lib'].map((r) => join(__dirname, '../../..', r));
    const files: string[] = [];
    const walk = (d: string) => {
      let entries: string[] = [];
      try { entries = readdirSync(d); } catch { return; }
      for (const e of entries) {
        const p = join(d, e);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(tsx?|ts)$/.test(e)) files.push(p);
      }
    };
    roots.forEach(walk);
    const missing: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/\bt\(\s*['"]([a-zA-Z_]+\.[a-zA-Z_.]+)['"]/g)) {
        if (!(m[1]! in fe)) missing.push(`${m[1]} (${f})`);
      }
    }
    expect(missing).toEqual([]);
  });
});
