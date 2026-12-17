#!/usr/bin/env node
/**
 * DEVELOPMENT ONLY. Creates synthetic demo data on the local stack through the real RPCs.
 * Refuses to run against a non-local URL unless --force-remote is given.
 * Credentials are written to supabase/dev-credentials.local.json (gitignored), never printed.
 */
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { adminFromEnv, randomPassword } from '../_env.mjs';
import { authEmailForMobile } from '../_mobile.mjs';

const { url, anon, admin } = adminFromEnv();
if (!/127\.0\.0\.1|localhost/.test(url) && !process.argv.includes('--force-remote')) {
  console.error(`Refusing to seed ${url}: synthetic data is for local development only.`);
  process.exit(1);
}
const creds = { note: 'Synthetic development accounts for the local Supabase stack only. Never use in production.', url, accounts: [] };
const ist = (d) => new Date(Date.now() + 330 * 60000 - d * 86400000).toISOString().slice(0, 10);

async function user(role, username, name, mobile) {
  const { data: existing } = await admin.from('profiles').select('id').eq('username', username).maybeSingle();
  const password = randomPassword();
  let id = existing?.id;
  if (id) await admin.auth.admin.updateUserById(id, { password, ban_duration: 'none' });
  else {
    const { data, error } = await admin.auth.admin.createUser({ email: authEmailForMobile(mobile), password, email_confirm: true });
    if (error) throw error;
    id = data.user.id;
    const { error: e2 } = await admin.from('profiles').insert({ id, role, full_name: name, username, phone: mobile, login_phone: mobile, language: 'hi' });
    if (e2) throw e2;
  }
  await admin.from('profiles').update({ active: true }).eq('id', id);
  creds.accounts.push({ role, username, mobile, password });
  const c = createClient(url, anon, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: authEmailForMobile(mobile), password });
  if (error) throw error;
  return { id, c };
}
const call = async (c, fn, args) => { const { data, error } = await c.rpc(fn, args); if (error) throw new Error(`${fn}: ${error.message}`); return data; };

const { data: ownerRow } = await admin.from('profiles').select('username').eq('role', 'owner').maybeSingle();
const owner = await user('owner', ownerRow?.username ?? 'owner', 'Rajesh Jain (Owner)', '+919000000001');
const ramesh = await user('worker', 'ramesh', 'रमेश कुमार', '+919000000002');
const suresh = await user('worker', 'suresh', 'Suresh Yadav', '+919000000003');

const { data: existingSites } = await admin.from('sites').select('id, name');
let indore = existingSites?.find((s) => s.name === 'Indore – Vijay Nagar substation')?.id;
let dewas = existingSites?.find((s) => s.name === 'Dewas industrial wiring')?.id;
if (!indore) { indore = randomUUID(); await call(owner.c, 'save_site', { p_id: indore, p_name: 'Indore – Vijay Nagar substation', p_location: 'Indore, MP' }); }
if (!dewas) { dewas = randomUUID(); await call(owner.c, 'save_site', { p_id: dewas, p_name: 'Dewas industrial wiring', p_location: 'Dewas, MP' }); }
for (const [w, s] of [[ramesh.id, indore], [ramesh.id, dewas], [suresh.id, indore]]) await call(owner.c, 'assign_worker', { p_worker: w, p_site: s });

const { count } = await admin.from('records').select('id', { count: 'exact', head: true });
if (!count) {
  await call(owner.c, 'record_advance', { p: { id: randomUUID(), worker_id: ramesh.id, site_id: indore, amount_paise: 1_000_000, business_date: ist(6), payment_method: 'upi', reference: '634512987654', note: 'Site expenses for the week' } });
  await call(owner.c, 'record_advance', { p: { id: randomUUID(), worker_id: suresh.id, site_id: indore, amount_paise: 500_000, business_date: ist(5), payment_method: 'cash' } });
  await call(owner.c, 'record_advance', { p: { id: randomUUID(), worker_id: ramesh.id, site_id: dewas, amount_paise: 300_000, business_date: ist(3), payment_method: 'bank', reference: 'NEFT88123' } });
  const ex = async (w, site, cat, amt, adv, d, note) => {
    const id = randomUUID();
    await call(w.c, 'submit_expense', { p: { id, site_id: site, category_id: cat, amount_paise: amt, advance_paise: adv, personal_paise: amt - adv, business_date: ist(d), payment_method: 'cash', note } });
    return id;
  };
  const a1 = await ex(ramesh, indore, 'accommodation', 300_000, 300_000, 5, 'होटल 3 रात');
  const a2 = await ex(ramesh, indore, 'food', 100_000, 100_000, 4, null);
  const a3 = await ex(ramesh, indore, 'travel', 50_000, 0, 4, 'Bus Indore–Dewas');
  const a4 = await ex(suresh, indore, 'materials', 120_000, 120_000, 2, 'MCB and wire');
  await ex(suresh, indore, 'food', 25_000, 25_000, 1, null);
  await ex(ramesh, dewas, 'fuel', 80_000, 80_000, 0, 'Diesel for generator');
  const r1 = await ex(suresh, indore, 'tools', 95_000, 95_000, 1, 'Drill');
  for (const id of [a1, a2, a3, a4]) await call(owner.c, 'review_expense', { p_record: id, p_approve: true });
  await call(owner.c, 'review_expense', { p_record: r1, p_approve: false, p_reason: 'बिल की फोटो लगाएं' });
  await call(owner.c, 'record_owner_expense', { p: { id: randomUUID(), site_id: indore, category_id: 'materials', amount_paise: 200_000, business_date: ist(3), payment_method: 'bank', note: 'Cable roll from supplier' } });
}

// developer console identity (example.com is reserved for documentation; MFA enrolment happens at first sign-in)
{
  const email = 'developer@example.com';
  const password = randomPassword();
  const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  let dev = list?.users.find((u) => u.email === email);
  if (dev) await admin.auth.admin.updateUserById(dev.id, { password });
  else dev = (await admin.auth.admin.createUser({ email, password, email_confirm: true })).data.user;
  await admin.from('developers').upsert({ user_id: dev.id, note: 'local development' });
  creds.accounts.push({ role: 'developer', email, password });
}

writeFileSync(new URL('../../supabase/dev-credentials.local.json', import.meta.url), JSON.stringify(creds, null, 2));
console.log('Synthetic development data ready. Credentials written to supabase/dev-credentials.local.json');
