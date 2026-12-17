#!/usr/bin/env node
/**
 * Provisions the single business owner account (run once per environment by the developer).
 *   node scripts/create-owner.mjs --username owner --name "Owner Name" [--password ...]
 * Needs SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY for a hosted project (defaults to the local stack).
 */
import { adminFromEnv, arg, LOGIN_DOMAIN, randomPassword } from './_env.mjs';

const { admin } = adminFromEnv();
const username = (arg('username', 'owner') ?? '').toLowerCase();
const name = arg('name', 'Owner');
const password = arg('password') ?? randomPassword();
if (!/^[a-z0-9][a-z0-9_.]{2,31}$/.test(username)) { console.error('invalid username'); process.exit(1); }

const { data: existing } = await admin.from('profiles').select('id, username').eq('role', 'owner').maybeSingle();
if (existing) { console.error(`An owner already exists (${existing.username}). Only one owner is allowed.`); process.exit(1); }

const { data, error } = await admin.auth.admin.createUser({ email: `${username}@${LOGIN_DOMAIN}`, password, email_confirm: true });
if (error) { console.error(error.message); process.exit(1); }
const { error: pErr } = await admin.from('profiles').insert({ id: data.user.id, role: 'owner', full_name: name, username, language: 'hi' });
if (pErr) { await admin.auth.admin.deleteUser(data.user.id); console.error(pErr.message); process.exit(1); }
await admin.from('audit_events').insert({ actor_kind: 'system', action: 'owner.create', entity: 'profile', entity_id: data.user.id });
console.log(`Owner created. Username: ${username}`);
if (!arg('password')) console.log(`Temporary password (shown once, change it in the app): ${password}`);
