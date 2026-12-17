#!/usr/bin/env node
/**
 * Read-only check of a hosted project after setup. Prints counts and settings only — no secrets, no data rows.
 *   $env:SUPABASE_URL="https://<ref>.supabase.co"; $env:SUPABASE_SERVICE_ROLE_KEY="<secret key>"; node scripts/verify-hosted.mjs
 */
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY, anonKey = process.env.SUPABASE_ANON_KEY;
if (url && /127\.0\.0\.1|localhost/.test(url)) console.warn('Note: this is the LOCAL stack, not the hosted project.');
if (!url || !key) { console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (and optionally SUPABASE_ANON_KEY).'); process.exit(1); }
const admin = createClient(url, key, { auth: { persistSession: false } });
const count = async (t) => { const { count: n, error } = await admin.from(t).select('*', { count: 'exact', head: true }); return error ? `error: ${error.message}` : n; };

const out = {};
for (const t of ['profiles', 'developers', 'sites', 'site_assignments', 'categories', 'records', 'ledger_postings', 'attachments', 'review_events', 'client_diagnostics']) out[t] = await count(t);
const { data: owners } = await admin.from('profiles').select('role, login_phone, must_change_password').eq('role', 'owner');
out.owner = owners?.length ? `${owners.length} (mobile set: ${owners.every((o) => !!o.login_phone)}, temp password pending: ${owners.some((o) => o.must_change_password)})` : 'none yet';
const { data: buckets } = await admin.storage.listBuckets();
const proofs = buckets?.find((b) => b.id === 'proofs');
out.proofs_bucket = proofs ? (proofs.public ? 'PUBLIC — FIX THIS' : 'private ✓') : 'missing';
const { data: objs } = await admin.storage.from('proofs').list('', { limit: 5 });
out.proof_objects = objs?.length ?? 0;
const { data: users } = await admin.auth.admin.listUsers({ page: 1, perPage: 50 });
out.auth_users = users?.users.length ?? 0;
const { error: revokeErr } = await admin.rpc('admin_revoke_sessions', { p_user: '00000000-0000-0000-0000-000000000000' });
out.session_revoke = revokeErr ? `error: ${revokeErr.message}` : 'works ✓';
// public Auth settings (read-only): signup must be disabled, email provider on (hidden mobile identities)
const settings = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: anonKey ?? key } }).then((r) => r.json()).catch(() => null);
if (settings) {
  out.public_signup = settings.disable_signup ? 'disabled ✓' : 'ENABLED — turn off "Allow new users to sign up"';
  out.email_provider = settings.external?.email ? 'enabled ✓' : 'DISABLED — enable the Email provider';
}
console.log(JSON.stringify(out, null, 2));
