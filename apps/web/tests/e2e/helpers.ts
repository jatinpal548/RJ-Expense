import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Browser, type Page } from '@playwright/test';

interface Cred { role: string; username?: string; mobile?: string; email?: string; password: string }
// E2E tests create users, sites and records: never run them against a hosted project.
// `next start` (used by the E2E web server) prefers .env.production.local over .env.local
const readEnv = (f: string) => { try { return /NEXT_PUBLIC_SUPABASE_URL=(.*)/.exec(readFileSync(join(__dirname, '../..', f), 'utf8'))?.[1]?.trim(); } catch { return undefined; } };
const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? readEnv('.env.production.local') ?? readEnv('.env.local') ?? '';
if (!/127\.0\.0\.1|localhost|192\.168\./.test(apiUrl)) throw new Error(`E2E tests refuse to run against ${apiUrl || 'an unknown backend'} — point apps/web/.env.local at the local stack.`);

const creds: Cred[] = JSON.parse(readFileSync(join(__dirname, '../../../../supabase/dev-credentials.local.json'), 'utf8')).accounts;
export const cred = (username: string) => {
  const c = creds.find((x) => x.username === username);
  if (!c) throw new Error(`missing dev credential ${username}; run node scripts/dev/seed-dev.mjs`);
  return c;
};

export async function newSession(browser: Browser, lang: 'en' | 'hi' = 'en', init?: string) {
  const ctx = await browser.newContext({ ...(await import('@playwright/test')).devices['Pixel 7'], locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  await ctx.addInitScript((l) => { localStorage.setItem('rjps-lang', l); }, lang);
  if (init) await ctx.addInitScript(init);
  return ctx;
}

export async function login(page: Page, mobile: string, password: string) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  const field = page.getByLabel(/Mobile number|Mobile Number/);
  const digits = mobile.replace(/^\+91/, '');
  // retry until React has hydrated the prerendered form (a fill before hydration is discarded)
  await expect(async () => { await field.fill(digits); await expect(field).toHaveValue(digits, { timeout: 500 }); }).toPass({ timeout: 20_000 });
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: /^Sign in$|^Login Karein/ }).click();
  await page.waitForURL(/\/(owner|worker|change-password)$/);
}

/** Navigate and wait until the page has hydrated (network idle), so fills are not discarded. */
export async function go(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState('networkidle');
}
