#!/usr/bin/env node
/**
 * One-time production setup: creates the Owner and the Developer, then checks the database is clean and secure.
 *
 *   node scripts/setup-accounts.mjs            (asks for everything it needs)
 *   node scripts/setup-accounts.mjs --check    (read-only check, creates nothing)
 *
 * Project URL: read from apps/web/.env.production.local (NEXT_PUBLIC_SUPABASE_URL).
 * Secret key:  typed hidden at the prompt (or SUPABASE_SECRET_KEY env var). Never stored, never printed.
 * Safe to re-run: existing accounts are kept; only missing ones are created.
 */
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import readline from 'node:readline';
import { authEmailForMobile, normalizeIndianMobile } from './_mobile.mjs';

const CHECK_ONLY = process.argv.includes('--check');

function ask(question, hidden = false) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s); };
  return new Promise((resolve) => rl.question(question, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a.trim()); }));
}
const fileUrl = () => { try { return /NEXT_PUBLIC_SUPABASE_URL=(.*)/.exec(readFileSync(new URL('../apps/web/.env.production.local', import.meta.url), 'utf8'))?.[1]?.trim(); } catch { return undefined; } };
function tempPassword() { // letters + digits, matches the app's password policy
  const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ', d = '23456789';
  const chars = Array.from(randomBytes(10), (b) => (a + d)[b % (a + d).length]);
  return chars.join('') + a[randomBytes(1)[0] % a.length] + d[randomBytes(1)[0] % d.length];
}
const die = (msg) => { console.error(`\n✗ ${msg}`); process.exit(1); };

const url = process.env.SUPABASE_URL ?? fileUrl() ?? await ask('Supabase Project URL: ');
if (!/^https?:\/\//.test(url ?? '')) die('No project URL. Create apps/web/.env.production.local first (see CLAUDE.md).');
if (/127\.0\.0\.1|localhost/.test(url)) console.log('Note: this is the LOCAL stack, not the hosted project.');
console.log(`Project: ${url}`);
const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? await ask('Secret key (sb_secret_… / service_role, hidden): ', true);
if (!key) die('A secret key is required.');
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

// Preflight: database set up and API roles allowed to use it
const { error: preErr } = await admin.from('profiles').select('id', { count: 'exact', head: true });
if (preErr) die(/permission denied/i.test(preErr.message)
  ? 'The database is missing its API permissions. Run supabase/migrations/20261218000008_api_role_grants.sql in the SQL Editor, then re-run.'
  : /does not exist|schema cache/i.test(preErr.message) ? 'The database is not set up yet. Run supabase/setup.sql in the SQL Editor first.' : preErr.message);

async function findAuthUser(email) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) die(error.message);
    const u = data.users.find((x) => x.email === email);
    if (u || data.users.length < 200) return u;
  }
}
async function ensureAuthUser(email, extra = {}) {
  const password = tempPassword();
  const existing = await findAuthUser(email);
  if (existing) { // left over from an earlier failed attempt: give it a fresh temporary password
    const { error } = await admin.auth.admin.updateUserById(existing.id, { password, ...extra });
    if (error) die(error.message);
    return { id: existing.id, password };
  }
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, ...extra });
  if (error) die(error.message);
  return { id: data.user.id, password };
}

const created = [];
if (!CHECK_ONLY) {
  // Owner (exactly one)
  const { data: owner } = await admin.from('profiles').select('id').eq('role', 'owner').maybeSingle();
  if (owner) console.log('✓ Owner already exists — kept.');
  else {
    const mobile = normalizeIndianMobile(await ask('Owner mobile number (10 digits): '));
    if (!mobile) die('Not a valid Indian mobile number.');
    const name = (await ask('Owner full name: ')) || 'Owner';
    const u = await ensureAuthUser(authEmailForMobile(mobile));
    const { error } = await admin.from('profiles').upsert({ id: u.id, role: 'owner', full_name: name, username: `m${mobile.replace(/\D/g, '')}`, phone: mobile, login_phone: mobile, language: 'hi', active: true, must_change_password: true });
    if (error) die(error.message);
    await admin.from('audit_events').insert({ actor_kind: 'system', action: 'owner.create', entity: 'profile', entity_id: u.id });
    created.push(`Owner     mobile ${mobile}   temporary password: ${u.password}   (PWA login; must be changed at first sign-in)`);
  }
  // Developer (technical console only, no business access)
  const { count: devs } = await admin.from('developers').select('user_id', { count: 'exact', head: true });
  if (devs) console.log('✓ Developer already exists — kept.');
  else {
    const email = (await ask('Developer email (console sign-in): ')).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) die('Not a valid email address.');
    const u = await ensureAuthUser(email, { app_metadata: { app: 'rjps-dev' } });
    const { error } = await admin.from('developers').upsert({ user_id: u.id, note: 'console access' });
    if (error) die(error.message);
    await admin.from('audit_events').insert({ actor_kind: 'system', action: 'developer.create', entity: 'developer', entity_id: u.id });
    created.push(`Developer ${email}   temporary password: ${u.password}   (developer panel; set up an authenticator app at first sign-in)`);
  }
}

// Read-only verification: counts and settings only
const count = async (t) => { const { count: n, error } = await admin.from(t).select('*', { count: 'exact', head: true }); return error ? (t === 'push_subscriptions' ? 0 : `error: ${error.message}`) : n; };
const c = {};
for (const t of ['profiles', 'developers', 'categories', 'sites', 'site_assignments', 'records', 'ledger_postings', 'attachments', 'review_events', 'push_subscriptions']) c[t] = await count(t);
const { data: buckets } = await admin.storage.listBuckets();
const proofs = buckets?.find((b) => b.id === 'proofs');
const { data: objs } = await admin.storage.from('proofs').list('', { limit: 1 });
const { error: revokeErr } = await admin.rpc('admin_revoke_sessions', { p_user: '00000000-0000-0000-0000-000000000000' });
const settings = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } }).then((r) => r.json()).catch(() => null);
const { count: owners } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'owner');
const dataRows = c.sites + c.site_assignments + c.records + c.ledger_postings + c.attachments + c.review_events + c.push_subscriptions;
const checks = [
  ['9 system categories', c.categories === 9],
  ['No sites, workers, payments, expenses, proofs or test devices', dataRows === 0 && (objs?.length ?? 0) === 0 && c.profiles <= 1],
  ['Exactly one Owner', owners === 1],
  ['Developer account', c.developers === 1],
  ['Proof storage is private', proofs && !proofs.public],
  ['Password reset can end sessions', !revokeErr],
  ['Public sign-up disabled', settings?.disable_signup === true],
  ['Email provider enabled (used for mobile logins)', settings?.external?.email === true],
];
console.log('\nChecks');
for (const [label, okay] of checks) console.log(`  ${okay ? '✓' : '✗'} ${label}`);
if (dataRows > 0) console.log(`  (records ${c.records}, sites ${c.sites}, attachments ${c.attachments})`);
if (revokeErr) console.log(`  (session revoke: ${revokeErr.message})`);

if (created.length) {
  console.log('\nNEW ACCOUNTS — shown once. Save these in a password manager now, then clear the screen (Clear-Host).');
  for (const line of created) console.log(`  ${line}`);
}
process.exit(checks.every(([, okay]) => okay) ? 0 : 2);
