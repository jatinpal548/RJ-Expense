#!/usr/bin/env node
/**
 * Allowlists a developer identity for the developer console. Not a business role: it gets no profile row.
 *   node scripts/create-developer.mjs --email you@example.com [--password ...]
 * The developer enrols an authenticator (TOTP) at first console sign-in.
 */
import { adminFromEnv, arg, randomPassword } from './_env.mjs';

const { admin } = adminFromEnv();
const email = arg('email');
const password = arg('password') ?? randomPassword();
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { console.error('--email is required'); process.exit(1); }

const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { app: 'rjps-dev' } });
if (error) { console.error(error.message); process.exit(1); }
const { error: dErr } = await admin.from('developers').insert({ user_id: data.user.id, note: 'console access' });
if (dErr) { await admin.auth.admin.deleteUser(data.user.id); console.error(dErr.message); process.exit(1); }
await admin.from('audit_events').insert({ actor_kind: 'system', action: 'developer.create', entity: 'developer', entity_id: data.user.id });
console.log(`Developer allowlisted: ${email}`);
if (!arg('password')) console.log(`Temporary password (shown once): ${password}`);
