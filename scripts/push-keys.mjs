#!/usr/bin/env node
/**
 * Creates the VAPID key pair for Web Push and stores it where the server needs it. Keys are never printed.
 *   node scripts/push-keys.mjs --hosted   → sets VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT as Supabase Edge
 *                                            Function secrets of the linked project (needs SUPABASE_ACCESS_TOKEN)
 *   node scripts/push-keys.mjs --local    → appends them to supabase/functions/.env (local stack, gitignored)
 * Run once per environment. Generating new keys later invalidates existing device subscriptions (users re-enable).
 */
import { generateKeyPairSync } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const pub = publicKey.export({ format: 'jwk' }), priv = privateKey.export({ format: 'jwk' });
const b64 = (s) => Buffer.from(s, 'base64url');
const PUBLIC = Buffer.concat([Buffer.from([4]), b64(pub.x), b64(pub.y)]).toString('base64url'); // uncompressed point
const PRIVATE = priv.d;
const SUBJECT = process.argv.find((a) => a.startsWith('--subject='))?.slice(10) ?? 'mailto:support@the3rdfloor.invalid';

if (process.argv.includes('--local')) {
  const file = new URL('../supabase/functions/.env', import.meta.url);
  let current = ''; try { current = readFileSync(file, 'utf8'); } catch { /* new file */ }
  if (/VAPID_PRIVATE_KEY=/.test(current)) { console.log('Local VAPID keys already present — unchanged.'); process.exit(0); }
  appendFileSync(file, `${current.endsWith('\n') || !current ? '' : '\n'}VAPID_PUBLIC_KEY=${PUBLIC}\nVAPID_PRIVATE_KEY=${PRIVATE}\nVAPID_SUBJECT=${SUBJECT}\n`);
  console.log('Local VAPID keys written to supabase/functions/.env — restart `supabase functions serve`.');
} else if (process.argv.includes('--hosted')) {
  const EXPECTED_REF = 'wxjetymazrymzzgiduvg';
  let linked = ''; try { linked = readFileSync(new URL('../supabase/.temp/project-ref', import.meta.url), 'utf8').trim(); } catch { /* not linked */ }
  if (linked !== EXPECTED_REF) { console.error(`Stopped: the CLI is linked to "${linked || 'nothing'}", expected ${EXPECTED_REF}. Nothing was changed.`); process.exit(1); }
  console.log(`Target project: ${linked}`);
  const r = spawnSync('npx', ['supabase', 'secrets', 'set', '--yes', `VAPID_PUBLIC_KEY=${PUBLIC}`, `VAPID_PRIVATE_KEY=${PRIVATE}`, `VAPID_SUBJECT=${SUBJECT}`],
    { stdio: ['inherit', 'pipe', 'pipe'], shell: process.platform === 'win32', encoding: 'utf8' });
  const out = `${r.stdout}${r.stderr}`.split(PRIVATE).join('***'); // never echo the private key
  console.log(out.trim());
  console.log(r.status === 0 ? 'VAPID secrets set on the linked Supabase project.' : 'Failed — is SUPABASE_ACCESS_TOKEN loaded and the project linked?');
  process.exit(r.status ?? 1);
} else console.log('Use --hosted (linked Supabase project) or --local (supabase/functions/.env).');
