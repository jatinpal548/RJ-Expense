#!/usr/bin/env node
/**
 * Moves existing username-based accounts to mobile-number login WITHOUT changing user ids, passwords,
 * site assignments or records. Only numbers you supply are used — nothing is invented.
 *   node scripts/dev/migrate-mobile-login.mjs --map owner=98XXXXXXXX,ramesh=97XXXXXXXX [--dry-run]
 * Afterwards the user signs in with the mobile number and their existing password.
 */
import { adminFromEnv, arg } from '../_env.mjs';
import { authEmailForMobile, normalizeIndianMobile } from '../_mobile.mjs';

const { admin } = adminFromEnv();
const pairs = String(arg('map', '')).split(',').filter(Boolean).map((p) => p.split('='));
const dry = process.argv.includes('--dry-run');
if (!pairs.length) { console.error('Usage: --map username=mobile[,username=mobile…]'); process.exit(1); }
let failed = 0;
for (const [username, raw] of pairs) {
  const mobile = normalizeIndianMobile(raw);
  const { data: p } = await admin.from('profiles').select('id, username, login_phone').eq('username', username).maybeSingle();
  if (!p) { console.error(`✗ ${username}: no such account`); failed++; continue; }
  if (!mobile) { console.error(`✗ ${username}: invalid mobile ${raw}`); failed++; continue; }
  const { data: other } = await admin.from('profiles').select('id').eq('login_phone', mobile).maybeSingle();
  if (other && other.id !== p.id) { console.error(`✗ ${username}: ${mobile} already belongs to another account`); failed++; continue; }
  if (dry) { console.log(`• ${username} → ${mobile} (dry run)`); continue; }
  const { error } = await admin.auth.admin.updateUserById(p.id, { email: authEmailForMobile(mobile), email_confirm: true });
  if (error) { console.error(`✗ ${username}: ${error.message}`); failed++; continue; }
  await admin.from('profiles').update({ login_phone: mobile, phone: mobile }).eq('id', p.id);
  await admin.from('audit_events').insert({ actor_kind: 'system', action: 'account.mobile_login', entity: 'profile', entity_id: p.id });
  console.log(`✓ ${username} → ${mobile} (same user id, password and history)`);
}
process.exit(failed ? 1 : 0);
