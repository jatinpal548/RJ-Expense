#!/usr/bin/env node
/**
 * Pre-delivery cleanup, step 1 of 2 (step 2: supabase/admin/production-reset.sql in the SQL Editor).
 *   node scripts/prod-cleanup.mjs
 * 1. Confirms the project (must be the RJ Power Solutions production project).
 * 2. Backs up every business table, the login list (no password hashes) and all uploaded proof files to
 *    %USERPROFILE%\RJPS-backups\production-<time> — outside the Git repository.
 * 3. Prints an inventory (counts, worker names with masked mobiles, site names) so you can confirm it is test data.
 * 4. Only after you type the confirmation phrase: deletes the uploaded proof files through the Storage API
 *    (Supabase does not allow deleting storage files with SQL). Database rows are removed by the SQL step.
 * Secret key: typed hidden, never stored or printed.
 */
import { createClient } from '@supabase/supabase-js';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import readline from 'node:readline';

const EXPECTED_REF = 'wxjetymazrymzzgiduvg';
const PHRASE = 'DELETE TEST DATA';
const ask = (q, hidden = false) => new Promise((resolve) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) rl._writeToOutput = (s) => { if (s.includes(q)) rl.output.write(s); };
  rl.question(q, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a.trim()); });
});
const die = (m) => { console.error(`\n✗ ${m}`); process.exit(1); };

const REHEARSE = process.argv.includes('--rehearse-local'); // developer check against the local stack: backup + inventory only
let url; if (REHEARSE) { const { execSync } = await import('node:child_process'); const o = execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); const j = JSON.parse(o.slice(o.indexOf('{'))); url = j.API_URL; process.env.SUPABASE_SECRET_KEY ??= j.SERVICE_ROLE_KEY; } else try { url = /NEXT_PUBLIC_SUPABASE_URL=(.*)/.exec(readFileSync(new URL('../apps/web/.env.production.local', import.meta.url), 'utf8'))?.[1]?.trim(); } catch { /* */ }
if (!REHEARSE && !url?.includes(EXPECTED_REF)) die(`apps/web/.env.production.local must point at the production project ${EXPECTED_REF}.`);
console.log(`Project: ${url}`);
const key = process.env.SUPABASE_SECRET_KEY ?? await ask('Secret key (sb_secret_… / service_role, hidden): ', true);
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const { error: probe } = await admin.from('profiles').select('id', { head: true, count: 'exact' });
if (probe) die(`Cannot read the database: ${probe.message}`);

// ---- backup
const dir = join(homedir(), 'RJPS-backups', `${REHEARSE ? 'local-rehearsal' : 'production'}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
mkdirSync(join(dir, 'proofs'), { recursive: true });
const tables = ['profiles', 'developers', 'sites', 'site_assignments', 'categories', 'records', 'ledger_postings', 'attachments', 'review_events', 'audit_events', 'client_diagnostics', 'push_subscriptions', 'push_events'];
const data = {};
for (const t of tables) {
  const rows = []; for (let from = 0; ; from += 1000) {
    const { data: page, error } = await admin.from(t).select('*').range(from, from + 999);
    if (error && t.startsWith('push_') && /does not exist|schema cache/i.test(error.message)) break; // migration 09 not applied yet
    if (error) die(`Backup of ${t} failed: ${error.message}`);
    rows.push(...page); if (page.length < 1000) break;
  }
  data[t] = rows; writeFileSync(join(dir, `${t}.json`), JSON.stringify(rows, null, 1));
}
const users = []; for (let page = 1; ; page++) {
  const { data: u, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
  if (error) die(error.message);
  users.push(...u.users.map((x) => ({ id: x.id, email: x.email, created_at: x.created_at, last_sign_in_at: x.last_sign_in_at, banned_until: x.banned_until, app_metadata: x.app_metadata, factors: (x.factors ?? []).length })));
  if (u.users.length < 200) break;
}
writeFileSync(join(dir, 'auth_users.json'), JSON.stringify(users, null, 1));
const files = [];
async function walk(prefix) {
  for (let offset = 0; ; offset += 100) {
    const { data: items, error } = await admin.storage.from('proofs').list(prefix, { limit: 100, offset });
    if (error) die(`Listing proofs failed: ${error.message}`);
    for (const it of items) { const p = prefix ? `${prefix}/${it.name}` : it.name; if (it.id) files.push(p); else await walk(p); }
    if (items.length < 100) break;
  }
}
await walk('');
for (const p of files) {
  const { data: blob, error } = await admin.storage.from('proofs').download(p);
  if (error) die(`Download of a proof failed: ${error.message}`);
  const out = join(dir, 'proofs', p); mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.from(await blob.arrayBuffer()));
}
console.log(`\nBackup written to ${dir}`);

// ---- inventory
const keep = new Set([...data.profiles.filter((p) => p.role === 'owner').map((p) => p.id), ...data.developers.map((d) => d.user_id)]);
const mask = (m) => (m ? `${m.slice(0, 5)}*****${m.slice(-2)}` : '—');
const workers = data.profiles.filter((p) => p.role === 'worker');
console.log('\nInventory (to be removed unless listed as kept)');
console.log(`  Kept: Owner ${data.profiles.filter((p) => p.role === 'owner').length}, Developer ${data.developers.length}, system categories ${data.categories.filter((c) => c.is_system).length}`);
console.log(`  Workers (${workers.length}):`); for (const w of workers) console.log(`    - ${w.full_name}  ${mask(w.login_phone)}  created ${w.created_at.slice(0, 10)}`);
console.log(`  Sites (${data.sites.length}):`); for (const s of data.sites) console.log(`    - ${s.name}${s.location ? ` (${s.location})` : ''}`);
const kinds = data.records.reduce((m, r) => ({ ...m, [r.kind]: (m[r.kind] ?? 0) + 1 }), {});
console.log(`  Records: ${data.records.length} ${JSON.stringify(kinds)}; ledger postings ${data.ledger_postings.length}; reviews ${data.review_events.length}`);
console.log(`  Attachments ${data.attachments.length}; uploaded proof files ${files.length}; custom categories ${data.categories.filter((c) => !c.is_system).length}`);
console.log(`  Diagnostics ${data.client_diagnostics.length}; audit events ${data.audit_events.length}; push subscriptions ${data.push_subscriptions.length}`);
console.log(`  Logins that are neither Owner nor Developer: ${users.filter((u) => !keep.has(u.id)).length} (workers + leftovers)`);

if (REHEARSE) { console.log('\nRehearsal: nothing deleted.'); process.exit(0); }
const answer = await ask(`\nIf ALL of the above is test data, type "${PHRASE}" to delete the ${files.length} uploaded proof files now (anything else stops): `);
if (answer !== PHRASE) { console.log('Stopped. Nothing was deleted.'); process.exit(0); }
for (let i = 0; i < files.length; i += 100) {
  const { error } = await admin.storage.from('proofs').remove(files.slice(i, i + 100));
  if (error) die(`Deleting proof files failed: ${error.message}`);
}
console.log(`✓ ${files.length} proof files deleted.\n\nNext: Dashboard → SQL Editor → paste supabase/admin/production-reset.sql → Run.\nThen: node scripts/setup-accounts.mjs --check`);
