import { execSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';

/** Service-role access for one-off admin scripts. Uses env vars, or the local stack if none are set. */
export function adminFromEnv() {
  let url = process.env.SUPABASE_URL;
  let service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  let anon = process.env.SUPABASE_ANON_KEY;
  if (!url || !service) {
    const out = execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const j = JSON.parse(out.slice(out.indexOf('{')));
    url = j.API_URL; service = j.SERVICE_ROLE_KEY; anon = j.ANON_KEY;
  }
  return { url, anon, admin: createClient(url, service, { auth: { persistSession: false } }) };
}

export const LOGIN_DOMAIN = 'users.rjps.invalid';
export function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}
export function randomPassword() {
  const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Array.from(randomBytes(12), (b) => a[b % a.length]).join('');
}
