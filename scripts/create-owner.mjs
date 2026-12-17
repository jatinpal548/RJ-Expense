#!/usr/bin/env node
/**
 * Provisions the single business owner (run once per environment by the developer).
 *   node scripts/create-owner.mjs --mobile 98XXXXXXXX --name "Owner Name"
 * Prints a one-time temporary password; the owner must replace it at first sign-in.
 * Needs SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY for a hosted project (defaults to the local stack).
 */
import { adminFromEnv, arg, randomPassword } from './_env.mjs';
import { authEmailForMobile, normalizeIndianMobile } from './_mobile.mjs';

const { admin } = adminFromEnv();
const mobile = normalizeIndianMobile(arg('mobile'));
const name = arg('name', 'Owner');
if (!mobile) { console.error('--mobile must be a valid Indian mobile number'); process.exit(1); }

const { data: existing } = await admin.from('profiles').select('id').eq('role', 'owner').maybeSingle();
if (existing) { console.error('An owner already exists. Only one owner is allowed (use migrate-mobile-login.mjs to set its mobile).'); process.exit(1); }
const password = randomPassword() + '7';
const { data, error } = await admin.auth.admin.createUser({ email: authEmailForMobile(mobile), password, email_confirm: true });
if (error) { console.error(error.message); process.exit(1); }
const { error: pErr } = await admin.from('profiles').insert({ id: data.user.id, role: 'owner', full_name: name, username: `m${mobile.replace(/\D/g, '')}`, phone: mobile, login_phone: mobile, language: 'hi', must_change_password: true });
if (pErr) { await admin.auth.admin.deleteUser(data.user.id); console.error(pErr.message); process.exit(1); }
await admin.from('audit_events').insert({ actor_kind: 'system', action: 'owner.create', entity: 'profile', entity_id: data.user.id });
console.log(`Owner created for ${mobile}. Temporary password (shown once; must be changed at first sign-in): ${password}`);
