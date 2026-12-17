#!/usr/bin/env node
/**
 * Backend integration tests against a running Supabase stack (local by default).
 * Exercises the real Auth, PostgREST, RLS, RPCs, Storage policies and Edge Functions.
 *
 *   SUPABASE_URL=http://127.0.0.1:55321 SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/dev/backend-tests.mjs
 *
 * Creates uniquely-named synthetic users/sites per run; never touches real data.
 */
import { createClient } from '@supabase/supabase-js';
import { randomUUID, createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import fs from 'node:fs';

function env() {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.SUPABASE_ANON_KEY) {
    return { url: process.env.SUPABASE_URL, anon: process.env.SUPABASE_ANON_KEY, service: process.env.SUPABASE_SERVICE_ROLE_KEY };
  }
  const out = execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const j = JSON.parse(out.slice(out.indexOf('{')));
  return { url: j.API_URL, anon: j.ANON_KEY, service: j.SERVICE_ROLE_KEY };
}

const E = env();
if (!/127\.0\.0\.1|localhost/.test(E.url)) {
  console.error(`Refusing to run integration tests against ${E.url}: they create synthetic users and records. Local stack only.`);
  process.exit(1);
}
const mobileEmail = (m) => `${m.replace(/\D/g, '')}@phone.rjps.invalid`;
const randomMobile = () => `+919${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
const run = Date.now().toString(36);
const admin = createClient(E.url, E.service, { auth: { persistSession: false } });
const client = () => createClient(E.url, E.anon, { auth: { persistSession: false, autoRefreshToken: false } });

let pass = 0, fail = 0;
const results = [];
async function test(name, fn) {
  try { await fn(); pass++; results.push(['PASS', name]); console.log(`  ✓ ${name}`); }
  catch (e) { fail++; results.push(['FAIL', name, e.message]); console.log(`  ✗ ${name}\n      ${e.message}`); }
}
const eq = (a, b, msg) => { if (a !== b) throw new Error(`${msg ?? 'expected equal'}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };
const ok = (v, msg) => { if (!v) throw new Error(msg ?? 'expected truthy'); };
async function rejects(promiseOrFn, code) {
  let res;
  try { res = await (typeof promiseOrFn === 'function' ? promiseOrFn() : promiseOrFn); } catch (e) { if (code && !String(e.message).includes(code)) throw new Error(`expected ${code}, got ${e.message}`); return; }
  if (res && res.error) { if (code && !String(res.error.message).includes(code)) throw new Error(`expected ${code}, got ${res.error.message}`); return; }
  throw new Error(`expected rejection${code ? ' ' + code : ''}, got success ${JSON.stringify(res?.data ?? res).slice(0, 200)}`);
}
const unwrap = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };

async function createBusinessUser(role, mobile, password = 'Test-pass-1234') {
  const { data, error } = await admin.auth.admin.createUser({ email: mobileEmail(mobile), password, email_confirm: true });
  if (error) throw error;
  unwrap(await admin.from('profiles').insert({ id: data.user.id, role, full_name: `${role} ${mobile}`, username: `m${mobile.replace(/\D/g, '')}`, login_phone: mobile, phone: mobile, language: 'hi' }));
  return data.user.id;
}
async function signIn(mobile, password = 'Test-pass-1234') {
  const c = client();
  unwrap(await c.auth.signInWithPassword({ email: mobileEmail(mobile), password }));
  return c;
}
const rpc = async (c, fn, args) => unwrap(await c.rpc(fn, args));
const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

console.log(`\nRJPS backend tests — ${E.url} (run ${run})\n`);

// ------------------------------------------------------------------ setup
// a single owner is enforced by a unique index; reuse an existing owner if the stack already has one
let ownerUser;
const existingOwner = unwrap(await admin.from('profiles').select('id, username, login_phone').eq('role', 'owner').maybeSingle());
let ownerPassword = 'Test-pass-1234';
if (existingOwner) {
  ownerUser = existingOwner.login_phone;
  if (!ownerUser) throw new Error('owner has no login mobile yet: run scripts/dev/migrate-mobile-login.mjs first');
  // reuse the seeded dev password instead of overwriting it; reset only if none is recorded
  let seeded = null;
  try { seeded = JSON.parse(fs.readFileSync(new URL('../../supabase/dev-credentials.local.json', import.meta.url), 'utf8')).accounts.find((a) => a.mobile === ownerUser)?.password; } catch {}
  if (seeded) ownerPassword = seeded;
  else unwrap(await admin.auth.admin.updateUserById(existingOwner.id, { password: ownerPassword }));
} else {
  ownerUser = randomMobile();
  await createBusinessUser('owner', ownerUser);
}
const owner = await signIn(ownerUser, ownerPassword);

const siteX = randomUUID(), siteY = randomUUID();
await rpc(owner, 'save_site', { p_id: siteX, p_name: `Site X ${run}`, p_location: 'Indore' });
await rpc(owner, 'save_site', { p_id: siteY, p_name: `Site Y ${run}`, p_location: null });

// workers through the owner-only Edge Function (real provisioning path)
async function provision(mobile, sites) {
  const { data, error } = await owner.functions.invoke('admin-users', { body: { action: 'create_worker', mobile, full_name: `Worker ${mobile.slice(-4)}`, password: 'Temp-pass-123', site_ids: sites } });
  if (error) { let body = ''; try { body = await error.context.text(); } catch {} throw new Error(`provision failed: ${error.message} ${body}`); }
  return data.id;
}
/** first sign-in: temporary password → own password (server-side), then a fresh session */
async function firstLogin(mobile) {
  const c = await signIn(mobile, 'Temp-pass-123');
  const { error } = await c.functions.invoke('admin-users', { body: { action: 'change_password', password: 'Worker-pass-123' } });
  if (error) throw new Error('change_password failed');
  return signIn(mobile, 'Worker-pass-123');
}
const mA = randomMobile(), mB = randomMobile();
let mBnow = mB;

console.log('Provisioning & authentication');
let A, B, wA, wB;
await test('owner provisions workers via admin-users function', async () => {
  A = await provision(mA, [siteX, siteY]);
  B = await provision(mB, [siteX]);
  ok(A && B);
});
await test('temporary password: no business data until the worker sets their own password', async () => {
  const temp = await signIn(mA, 'Temp-pass-123');
  const own = unwrap(await temp.from('profiles').select('must_change_password').eq('id', A).single());
  eq(own.must_change_password, true);
  eq(unwrap(await temp.from('sites').select('id')).length, 0, 'no sites visible');
  await rejects(temp.rpc('submit_expense', { p: { id: randomUUID(), site_id: siteX, category_id: 'food', amount_paise: 100, advance_paise: 100, personal_paise: 0, business_date: today } }), 'forbidden');
  const weak = await temp.functions.invoke('admin-users', { body: { action: 'change_password', password: 'short' } });
  ok(weak.error, 'weak password refused');
  wA = await firstLogin(mA);
  wB = await firstLogin(mB);
  eq(unwrap(await wA.from('profiles').select('must_change_password').eq('id', A).single()).must_change_password, false);
  ok(unwrap(await wA.from('sites').select('id')).length >= 2, 'sites visible after change');
});
await test('worker cannot call admin-users', async () => {
  const { error } = await wA.functions.invoke('admin-users', { body: { action: 'create_worker', mobile: randomMobile(), full_name: 'x', password: 'Worker-pass-123' } });
  ok(error, 'expected 403');
  eq(error.context.status, 403);
});
await test('unauthenticated call to admin-users is rejected', async () => {
  const { error } = await client().functions.invoke('admin-users', { body: { action: 'set_active' } });
  ok(error);
  eq(error.context.status, 401);
});
await test('duplicate mobile number is refused (any format)', async () => {
  const { error } = await owner.functions.invoke('admin-users', { body: { action: 'create_worker', mobile: `0${mA.slice(3)}`, full_name: 'dup', password: 'Worker-pass-123' } });
  ok(error);
  eq(error.context.status, 409);
});
await test('invalid mobile numbers are refused', async () => {
  const { error } = await owner.functions.invoke('admin-users', { body: { action: 'create_worker', mobile: '12345', full_name: 'bad', password: 'Worker-pass-123' } });
  ok(error);
});
await test('owner and workers cannot use the developer console', async () => {
  for (const c of [owner, wA]) {
    const { error } = await c.functions.invoke('dev-console', { body: { action: 'overview' } });
    ok(error, 'must be refused');
    eq(error.context.status, 403);
  }
});
await test('public signup is disabled', async () => {
  const { error } = await client().auth.signUp({ email: mobileEmail(randomMobile()), password: 'Whatever-123' });
  ok(error, 'signup should fail');
});

console.log('\nMandatory accounting case');
const adv1 = randomUUID();
await test('owner records ₹10,000 advance to Worker A for Site X', async () => {
  const r = await rpc(owner, 'record_advance', { p: { id: adv1, worker_id: A, site_id: siteX, amount_paise: 1_000_000, business_date: today, payment_method: 'upi', reference: `UTR${run}0001` } });
  eq(r.status, 'posted');
});
const e1 = randomUUID(), e2 = randomUUID(), e3 = randomUUID(), own1 = randomUUID();
await test('worker submits hotel ₹3,000, food ₹1,000 (advance) and travel ₹500 (personal)', async () => {
  await rpc(wA, 'submit_expense', { p: { id: e1, site_id: siteX, category_id: 'accommodation', amount_paise: 300_000, advance_paise: 300_000, personal_paise: 0, business_date: today, payment_method: 'cash' } });
  await rpc(wA, 'submit_expense', { p: { id: e2, site_id: siteX, category_id: 'food', amount_paise: 100_000, advance_paise: 100_000, personal_paise: 0, business_date: today, payment_method: 'cash' } });
  await rpc(wA, 'submit_expense', { p: { id: e3, site_id: siteX, category_id: 'travel', amount_paise: 50_000, advance_paise: 0, personal_paise: 50_000, business_date: today, payment_method: 'cash' } });
});
await test('pending expenses do not change approved totals', async () => {
  const s = await rpc(owner, 'summary', { p_site: siteX });
  eq(s.period.company_expense, 0);
  eq(s.balances.pending_amount, 450_000);
  eq(s.balances.advance_held, 1_000_000);
});
await test('worker cannot approve own expense', () => rejects(wA.rpc('review_expense', { p_record: e1, p_approve: true }), 'forbidden'));
await test('owner approves all three and pays ₹2,000 materials directly', async () => {
  for (const id of [e1, e2, e3]) eq((await rpc(owner, 'review_expense', { p_record: id, p_approve: true })).status, 'approved');
  await rpc(owner, 'record_owner_expense', { p: { id: own1, site_id: siteX, category_id: 'materials', amount_paise: 200_000, business_date: today, payment_method: 'bank' } });
});
await test('advances ₹10,000; company expense ₹6,500; advance balance ₹6,000; owed ₹500', async () => {
  const s = await rpc(owner, 'summary', { p_site: siteX });
  eq(s.period.advances, 1_000_000, 'advances');
  eq(s.period.company_expense, 650_000, 'company expense');
  eq(s.balances.advance_held, 600_000, 'advance held');
  eq(s.balances.reimbursement_owed, 50_000, 'owed');
});
const ret1 = randomUUID(), reimb1 = randomUUID();
await test('after return ₹1,000 and reimbursement ₹500: balance ₹5,000, owed ₹0, expense ₹6,500', async () => {
  await rpc(owner, 'record_return', { p: { id: ret1, worker_id: A, site_id: siteX, amount_paise: 100_000, business_date: today, payment_method: 'cash' } });
  await rpc(owner, 'record_reimbursement', { p: { id: reimb1, worker_id: A, site_id: siteX, amount_paise: 50_000, business_date: today, payment_method: 'upi' } });
  const s = await rpc(owner, 'summary', { p_site: siteX });
  eq(s.balances.advance_held, 500_000, 'advance held');
  eq(s.balances.reimbursement_owed, 0, 'owed');
  eq(s.period.company_expense, 650_000, 'company expense');
  eq(s.period.returns, 100_000);
  eq(s.period.reimbursements, 50_000);
});
await test('worker sees the same balances for themself', async () => {
  const w = await rpc(wA, 'wallet_balances', {});
  const x = w.find((r) => r.site_id === siteX);
  eq(Number(x.advance_held), 500_000);
  eq(Number(x.reimbursement_owed), 0);
  eq(Number(x.approved_spend), 450_000);
});

console.log('\nValidation, over-limits and rejection flow');
await test('over-return is blocked', () => rejects(owner.rpc('record_return', { p: { id: randomUUID(), worker_id: A, site_id: siteX, amount_paise: 500_001, business_date: today } }), 'over_return'));
await test('over-reimbursement is blocked', () => rejects(owner.rpc('record_reimbursement', { p: { id: randomUUID(), worker_id: A, site_id: siteX, amount_paise: 1, business_date: today } }), 'over_reimbursement'));
await test('future date is refused', () => rejects(wA.rpc('submit_expense', { p: { id: randomUUID(), site_id: siteX, category_id: 'food', amount_paise: 100, advance_paise: 100, personal_paise: 0, business_date: '2999-01-01' } }), 'future_date'));
await test('zero / negative amount is refused', () => rejects(wA.rpc('submit_expense', { p: { id: randomUUID(), site_id: siteX, category_id: 'food', amount_paise: 0, advance_paise: 0, personal_paise: 0, business_date: today } }), 'invalid_amount'));
await test('allocation must add up', () => rejects(wA.rpc('submit_expense', { p: { id: randomUUID(), site_id: siteX, category_id: 'food', amount_paise: 100, advance_paise: 50, personal_paise: 10, business_date: today } }), 'allocation_mismatch'));
await test('worker cannot submit for an unassigned site', () => rejects(wB.rpc('submit_expense', { p: { id: randomUUID(), site_id: siteY, category_id: 'food', amount_paise: 100, advance_paise: 0, personal_paise: 100, business_date: today } }), 'not_assigned'));
const big = randomUUID();
const noPay = randomUUID();
await test('expense larger than payments is recorded and approved (no balance limits)', async () => {
  await rpc(wA, 'submit_expense', { p: { id: noPay, site_id: siteX, category_id: 'tools', amount_paise: 900_000, advance_paise: 900_000, personal_paise: 0, business_date: today } });
  eq((await rpc(owner, 'review_expense', { p_record: noPay, p_approve: true })).status, 'approved');
  await rpc(wA, 'submit_expense', { p: { id: big, site_id: siteX, category_id: 'tools', amount_paise: 50_000, advance_paise: 50_000, personal_paise: 0, business_date: today } });
});
await test('worker with no payments at all can record an expense', async () => {
  // worker B has received nothing at Site X yet
  const id = randomUUID();
  eq((await rpc(wB, 'submit_expense', { p: { id, site_id: siteX, category_id: 'food', amount_paise: 12_000, advance_paise: 12_000, personal_paise: 0, business_date: today } })).status, 'pending');
  eq((await rpc(owner, 'review_expense', { p_record: id, p_approve: true })).status, 'approved');
});
const fixed = randomUUID();
await test('reject with reason → corrected resubmission → approve; rejected stays out of totals', async () => {
  await rejects(owner.rpc('review_expense', { p_record: big, p_approve: false, p_reason: '' }), 'reason_required');
  const before = (await rpc(owner, 'summary', { p_site: siteX })).period.company_expense;
  eq((await rpc(owner, 'review_expense', { p_record: big, p_approve: false, p_reason: 'Add the bill' })).status, 'rejected');
  eq((await rpc(owner, 'summary', { p_site: siteX })).period.company_expense, before);
  await rpc(wA, 'submit_expense', { p: { id: fixed, site_id: siteX, category_id: 'tools', amount_paise: 45_000, advance_paise: 45_000, personal_paise: 0, business_date: today, supersedes: big } });
  eq((await rpc(owner, 'review_expense', { p_record: fixed, p_approve: true })).status, 'approved');
  eq((await rpc(owner, 'summary', { p_site: siteX })).period.company_expense, before + 45_000);
  const old = unwrap(await owner.from('records').select('status, review_reason').eq('id', big).single());
  eq(old.status, 'rejected');
  eq(old.review_reason, 'Add the bill');
});
await test('summary reports worker-wise payments, expenses and date-wise totals', async () => {
  const s = await rpc(owner, 'summary', { p_site: siteX });
  const a = s.by_worker.find((w) => w.worker_id === A);
  ok(a, 'worker A in by_worker');
  eq(a.difference, a.payments - a.expenses, 'difference is payments − approved expenses');
  ok(s.by_date.some((d) => d.date === today), 'today in by_date');
});
await test('rejected record cannot be approved later', () => rejects(owner.rpc('review_expense', { p_record: big, p_approve: true }), 'already_reviewed'));

console.log('\nIdempotency and concurrency');
const idem = randomUUID();
await test('retrying the same advance id does not double-post', async () => {
  const p = { id: idem, worker_id: B, site_id: siteX, amount_paise: 200_000, business_date: today, payment_method: 'cash' };
  const r1 = await rpc(owner, 'record_advance', { p });
  const r2 = await rpc(owner, 'record_advance', { p });
  eq(r1.duplicate, false); eq(r2.duplicate, true);
  const n = unwrap(await admin.from('ledger_postings').select('id').eq('record_id', idem));
  eq(n.length, 1);
});
await test('parallel retries of one expense submission create one record', async () => {
  const id = randomUUID();
  const p = { id, site_id: siteX, category_id: 'food', amount_paise: 10_000, advance_paise: 10_000, personal_paise: 0, business_date: today };
  const rs = await Promise.allSettled(Array.from({ length: 5 }, () => wB.rpc('submit_expense', { p })));
  ok(rs.some((r) => r.status === 'fulfilled' && !r.value.error), 'at least one succeeded');
  const rows = unwrap(await admin.from('records').select('id').eq('id', id));
  eq(rows.length, 1);
  await rpc(owner, 'review_expense', { p_record: id, p_approve: true });
});
await test('simultaneous approvals each post exactly once', async () => {
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  for (const id of ids) await rpc(wB, 'submit_expense', { p: { id, site_id: siteX, category_id: 'food', amount_paise: 80_000, advance_paise: 80_000, personal_paise: 0, business_date: today } });
  const rs = await Promise.all(ids.map((id) => owner.rpc('review_expense', { p_record: id, p_approve: true })));
  eq(rs.filter((r) => !r.error).length, 3, 'approved count');
  const n = unwrap(await admin.from('ledger_postings').select('id').in('record_id', ids).eq('account', 'company_expense'));
  eq(n.length, 3);
});
await test('double approval click is idempotent', async () => {
  const id = randomUUID();
  await rpc(wA, 'submit_expense', { p: { id, site_id: siteY, category_id: 'travel', amount_paise: 5_000, advance_paise: 0, personal_paise: 5_000, business_date: today } });
  const [a, b] = await Promise.all([owner.rpc('review_expense', { p_record: id, p_approve: true }), owner.rpc('review_expense', { p_record: id, p_approve: true })]);
  ok(!a.error && !b.error, `${a.error?.message} ${b.error?.message}`);
  const n = unwrap(await admin.from('ledger_postings').select('id').eq('record_id', id));
  eq(n.length, 2); // company_expense + reimbursement_owed, once
});

console.log('\nReversals, cross-site and dates');
await test('reversing an approved expense restores balances and keeps history', async () => {
  const before = await rpc(owner, 'summary', { p_site: siteX });
  await rpc(owner, 'reverse_record', { p_id: randomUUID(), p_original: e2, p_reason: 'Entered twice' });
  const after = await rpc(owner, 'summary', { p_site: siteX });
  eq(after.period.company_expense, before.period.company_expense - 100_000);
  eq(after.balances.advance_held, before.balances.advance_held + 100_000);
  const orig = unwrap(await owner.from('record_list').select('is_reversed, status').eq('id', e2).single());
  eq(orig.is_reversed, true); eq(orig.status, 'approved');
});
await test('a record can be reversed only once', () => rejects(owner.rpc('reverse_record', { p_id: randomUUID(), p_original: e2, p_reason: 'again' }), 'already_reversed'));
await test('a payment can be reversed even after expenses were recorded (no balance blocks)', async () => {
  const r = await rpc(owner, 'reverse_record', { p_id: randomUUID(), p_original: idem, p_reason: 'Entered for wrong worker' });
  eq(r.status, 'posted');
  const orig = unwrap(await owner.from('record_list').select('is_reversed').eq('id', idem).single());
  eq(orig.is_reversed, true);
});
await test('site totals do not mix (Site Y payments stay on Site Y)', async () => {
  const before = (await rpc(owner, 'summary', { p_site: siteX })).period.advances;
  await rpc(owner, 'record_advance', { p: { id: randomUUID(), worker_id: A, site_id: siteY, amount_paise: 30_000, business_date: today, payment_method: 'cash' } });
  eq((await rpc(owner, 'summary', { p_site: siteY })).period.advances, 30_000);
  eq((await rpc(owner, 'summary', { p_site: siteX })).period.advances, before);
});
await test('date filters use business dates (yesterday excluded from today)', async () => {
  const y = new Date(Date.now() + 330 * 60000 - 86_400_000).toISOString().slice(0, 10);
  await rpc(owner, 'record_owner_expense', { p: { id: randomUUID(), site_id: siteY, category_id: 'fuel', amount_paise: 12_345, business_date: y, payment_method: 'cash' } });
  const sToday = await rpc(owner, 'summary', { p_from: today, p_to: today, p_site: siteY });
  const sY = await rpc(owner, 'summary', { p_from: y, p_to: y, p_site: siteY });
  eq(sY.period.company_expense, 12_345);
  const fuelToday = (sToday.by_category.find((c) => c.category_id === 'fuel')?.company_expense) ?? 0;
  eq(fuelToday, 0, 'yesterday fuel must not appear in today');
});
await test('opening + period movement = closing advance balance', async () => {
  const s = await rpc(owner, 'summary', { p_from: today, p_to: today });
  const held = unwrap(await admin.from('ledger_postings').select('amount_paise').eq('account', 'advance_held').eq('business_date', today));
  const moved = held.reduce((a, r) => a + Number(r.amount_paise), 0);
  eq(s.closing_advance_held - s.opening_advance_held, moved);
});
await test('dashboard totals equal the sum of listed records (report consistency)', async () => {
  const s = await rpc(owner, 'summary', { p_site: siteX });
  const rows = unwrap(await owner.from('record_list').select('kind, amount_paise, is_effective, reversed_kind').eq('site_id', siteX));
  const exp = rows.filter((r) => r.is_effective && (r.kind === 'worker_expense' || r.kind === 'owner_expense')).reduce((a, r) => a + Number(r.amount_paise), 0)
    - rows.filter((r) => r.kind === 'reversal' && (r.reversed_kind === 'worker_expense' || r.reversed_kind === 'owner_expense')).reduce((a, r) => a + Number(r.amount_paise), 0);
  eq(s.period.company_expense, exp);
});
await test('duplicate UTR is reported to the owner', async () => {
  const d = await rpc(owner, 'check_duplicates', { p_reference: `utr${run}0001`, p_hashes: null });
  eq(d.references.length, 1);
});

console.log('\nAuthorization (RLS, storage, immutability)');
await test("worker B cannot read worker A's records", async () => {
  const rows = unwrap(await wB.from('records').select('id, worker_id'));
  ok(rows.every((r) => r.worker_id === B), 'only own rows');
  const direct = unwrap(await wB.from('records').select('id').eq('id', e1));
  eq(direct.length, 0);
});
await test("worker cannot see owner direct expenses or others' postings", async () => {
  const rows = unwrap(await wA.from('ledger_postings').select('worker_id'));
  ok(rows.length > 0 && rows.every((r) => r.worker_id === A));
  const own = unwrap(await wA.from('records').select('id').eq('id', own1));
  eq(own.length, 0);
});
await test('worker summary is scoped to themself', async () => {
  const s = await rpc(wB, 'summary', {});
  const all = await rpc(owner, 'summary', { p_worker: B });
  eq(s.balances.advance_held, all.balances.advance_held);
});
await test('worker cannot see other workers’ profiles', async () => {
  const rows = unwrap(await wA.from('profiles').select('id'));
  eq(rows.length, 1); eq(rows[0].id, A);
});
await test('direct INSERT into records is denied', () => rejects(wA.from('records').insert({ id: randomUUID(), kind: 'advance', status: 'posted', worker_id: A, site_id: siteX, amount_paise: 1, business_date: today, created_by: A })));
await test('direct INSERT into ledger_postings is denied (owner too)', () => rejects(owner.from('ledger_postings').insert({ record_id: e1, account: 'advance_held', source_kind: 'advance', worker_id: A, site_id: siteX, amount_paise: 999, business_date: today })));
await test('direct UPDATE of record status is denied', async () => {
  const r = await wA.from('records').update({ status: 'approved' }).eq('id', fixed).select();
  ok(r.error || (r.data ?? []).length === 0, 'no rows updated');
  eq(unwrap(await admin.from('records').select('status').eq('id', fixed).single()).status, 'approved');
});
await test('worker cannot change own role', async () => {
  const r = await wA.from('profiles').update({ role: 'owner' }).eq('id', A).select();
  ok(r.error, 'role update must fail');
});
await test('even service role cannot edit a posted ledger row', () => rejects(admin.from('ledger_postings').update({ amount_paise: 1 }).eq('record_id', adv1)));
await test('worker cannot call owner RPCs', async () => {
  await rejects(wA.rpc('record_advance', { p: { id: randomUUID(), worker_id: A, site_id: siteX, amount_paise: 100, business_date: today } }), 'forbidden');
  await rejects(wA.rpc('save_site', { p_id: randomUUID(), p_name: 'hack' }), 'forbidden');
  await rejects(wA.rpc('assign_worker', { p_worker: A, p_site: siteY }), 'forbidden');
});
await test('anonymous clients see nothing and cannot call RPCs', async () => {
  const anon = client();
  const rows = await anon.from('records').select('id');
  ok(rows.error || rows.data.length === 0);
  await rejects(anon.rpc('summary', {}));
  await rejects(anon.rpc('submit_expense', { p: {} }));
});
await test('dev_overview is not callable by business users', () => rejects(owner.rpc('dev_overview')));

const proofId = randomUUID(), proofRec = randomUUID();
const png = Buffer.from('89504E470D0A1A0A0000000D4948445200000001000000010806000000', 'hex');
await test('worker uploads a proof into own folder and links it', async () => {
  const path = `${A}/${proofRec}/${proofId}.jpg`;
  unwrap(await wA.storage.from('proofs').upload(path, png, { contentType: 'image/jpeg' }));
  await rpc(wA, 'submit_expense', { p: { id: proofRec, site_id: siteY, category_id: 'food', amount_paise: 2_000, advance_paise: 0, personal_paise: 2_000, business_date: today,
    attachments: [{ id: proofId, path, mime: 'image/jpeg', size: png.length, sha256: createHash('sha256').update(png).digest('hex') }] } });
});
await test("worker B cannot read worker A's proof by guessing the path", async () => {
  const { error } = await wB.storage.from('proofs').download(`${A}/${proofRec}/${proofId}.jpg`);
  ok(error, 'download must fail');
  const signed = await wB.storage.from('proofs').createSignedUrl(`${A}/${proofRec}/${proofId}.jpg`, 60);
  ok(signed.error, 'signed url must fail');
});
await test("worker B cannot upload into A's folder", async () => {
  const { error } = await wB.storage.from('proofs').upload(`${A}/${randomUUID()}/x.jpg`, png, { contentType: 'image/jpeg' });
  ok(error);
});
await test('worker cannot attach a file outside their own folder', () => rejects(wB.rpc('submit_expense', { p: { id: randomUUID(), site_id: siteX, category_id: 'food', amount_paise: 100, advance_paise: 0, personal_paise: 100, business_date: today,
  attachments: [{ id: randomUUID(), path: `${A}/${proofRec}/${proofId}.jpg`, mime: 'image/jpeg', size: 10, sha256: 'a'.repeat(64) }] } }), 'forbidden'));
await test('disallowed file types are refused by the bucket', async () => {
  const { error } = await wA.storage.from('proofs').upload(`${A}/${randomUUID()}/x.html`, Buffer.from('<script>'), { contentType: 'text/html' });
  ok(error);
});
await test('owner can open the proof with a short-lived signed URL', async () => {
  const s = unwrap(await owner.storage.from('proofs').createSignedUrl(`${A}/${proofRec}/${proofId}.jpg`, 60));
  ok(s.signedUrl);
});

console.log('\nPassword reset');
await test('owner reset: old sessions end, temporary password must be replaced again', async () => {
  const before = await signIn(mA, 'Worker-pass-123');
  const { data: s0 } = await before.auth.getSession();
  const { error } = await owner.functions.invoke('admin-users', { body: { action: 'reset_password', user_id: A, password: 'Reset-pass-789' } });
  ok(!error, error?.message);
  const refreshed = await before.auth.refreshSession({ refresh_token: s0.session.refresh_token });
  ok(refreshed.error, 'old refresh token must be revoked');
  await rejects(client().auth.signInWithPassword({ email: mobileEmail(mA), password: 'Worker-pass-123' }));
  const temp = await signIn(mA, 'Reset-pass-789');
  eq(unwrap(await temp.from('profiles').select('must_change_password').eq('id', A).single()).must_change_password, true);
  eq(unwrap(await temp.from('records').select('id')).length, 0, 'records hidden until changed');
});
await test('owner updates worker name and mobile; history and id kept', async () => {
  const newMobile = randomMobile();
  const { error } = await owner.functions.invoke('admin-users', { body: { action: 'update_worker', user_id: B, full_name: 'Worker B renamed', mobile: newMobile } });
  ok(!error, error?.message);
  const c = await signIn(newMobile, 'Worker-pass-123');
  const rows = unwrap(await c.from('records').select('worker_id'));
  ok(rows.length > 0 && rows.every((r) => r.worker_id === B), 'same records after mobile change');
  wB = c;
  mBnow = newMobile;
});

console.log('\nDeactivation');
await test('deactivated worker loses access immediately and cannot sign in', async () => {
  const { error } = await owner.functions.invoke('admin-users', { body: { action: 'set_active', user_id: B, active: false } });
  ok(!error, error?.message);
  const rows = unwrap(await wB.from('records').select('id'));
  eq(rows.length, 0);
  await rejects(wB.rpc('submit_expense', { p: { id: randomUUID(), site_id: siteX, category_id: 'food', amount_paise: 100, advance_paise: 0, personal_paise: 100, business_date: today } }), 'forbidden');
  const c = client();
  const r = await c.auth.signInWithPassword({ email: mobileEmail(mBnow), password: 'Worker-pass-123' });
  ok(r.error, 'banned sign-in must fail');
});


// ------------------------------------------------------------------ web push (mock push service on this PC)
console.log('\nPush notifications');
{
  const http = await import('node:http');
  const crypto = await import('node:crypto');
  const received = []; let gone = new Set();
  const srv = http.createServer((req, res) => { const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
    const id = req.url.split('/').pop();
    if (gone.has(id)) { res.writeHead(410).end(); return; }
    received.push({ id, headers: req.headers, body: Buffer.concat(chunks) }); res.writeHead(201).end(); }); });
  await new Promise((r) => srv.listen(0, '0.0.0.0', r));
  const port = srv.address().port;
  const device = (name) => { // a browser-like subscription whose payloads we can decrypt (RFC 8291)
    const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
    const authSecret = crypto.randomBytes(16);
    return { name, ecdh, authSecret, sub: { endpoint: `http://host.docker.internal:${port}/push/${name}-${run}`, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: authSecret.toString('base64url') } } };
  };
  const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
  const decrypt = (dev, body) => {
    const salt = body.subarray(0, 16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
    const secret = dev.ecdh.computeSecret(asPub);
    const ikm = hmac(hmac(dev.authSecret, secret), Buffer.concat([Buffer.from('WebPush: info\0'), dev.ecdh.getPublicKey(), asPub, Buffer.from([1])]));
    const prk = hmac(salt, ikm);
    const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
    const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
    const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
    const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
    return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString('utf8'));
  };
  const push = async (c, body) => { const { data, error } = await c.functions.invoke('push', { body }); if (!error) return data; try { return await error.context.json(); } catch { return { error: error.message }; } };
  const mC = randomMobile(); const C = await provision(mC, [siteX]); const wC = await firstLogin(mC);
  const workerDev = device('worker'), ownerDev = device('owner'), deadDev = device('dead');
  const settle = () => new Promise((r) => setTimeout(r, 400));

  await test('push config exposes only the public VAPID key', async () => {
    const r = await push(client(), { action: 'config' });
    ok(typeof r.publicKey === 'string' && r.publicKey.length > 80, 'public key missing'); ok(!('privateKey' in r));
  });
  await test('subscriptions are stored server-side only (no direct table access)', async () => {
    eq((await push(wC, { action: 'subscribe', ...workerDev.sub })).ok, true);
    eq((await push(owner, { action: 'subscribe', ...ownerDev.sub })).ok, true);
    const direct = await wC.from('push_subscriptions').select('*');
    ok(direct.error || direct.data.length === 0, 'worker must not read subscriptions');
    eq((await push(client(), { action: 'subscribe', ...deadDev.sub })).error, 'unauthorized');
  });
  let pay;
  await test('owner payment → encrypted, privacy-friendly push to that worker only', async () => {
    pay = randomUUID(); received.length = 0;
    await rpc(owner, 'record_advance', { p: { id: pay, worker_id: C, site_id: siteX, amount_paise: 123400, business_date: today, payment_method: 'cash', attachments: [] } });
    const r = await push(owner, { action: 'notify', event: 'payment', id: pay }); await settle();
    eq(r.sent, 1);
    eq(received.length, 1); eq(received[0].id, `worker-${run}`);
    eq(received[0].headers['content-encoding'], 'aes128gcm'); ok(/^vapid t=/.test(received[0].headers.authorization), 'VAPID auth header');
    const msg = decrypt(workerDev, received[0].body);
    eq(msg.url, `/worker/records/${pay}`); ok(msg.title && msg.body);
    ok(!/₹|1234|1,234|Worker|Site/.test(JSON.stringify(msg)), 'no amount, names or sites on the lock screen');
  });
  await test('retries and offline re-sync never notify twice', async () => {
    received.length = 0;
    const r = await push(owner, { action: 'notify', event: 'payment', id: pay }); await settle();
    eq(r.duplicate, true); eq(received.length, 0);
  });
  await test('a user cannot trigger notifications for events they did not cause', async () => {
    eq((await push(wC, { action: 'notify', event: 'payment', id: pay })).error, 'forbidden');
    eq((await push(owner, { action: 'notify', event: 'expense_submitted', id: pay })).error, 'forbidden');
  });
  let exp;
  await test('worker expense → owner notified; approval → worker notified', async () => {
    exp = randomUUID(); received.length = 0;
    await rpc(wC, 'submit_expense', { p: { id: exp, site_id: siteX, category_id: 'food', amount_paise: 25000, advance_paise: 0, personal_paise: 25000, business_date: today, attachments: [] } });
    eq((await push(wC, { action: 'notify', event: 'expense_submitted', id: exp })).sent, 1); await settle();
    eq(received.at(-1).id, `owner-${run}`); eq(decrypt(ownerDev, received.at(-1).body).url, `/owner/records/${exp}`);
    await rpc(owner, 'review_expense', { p_record: exp, p_approve: true, p_reason: null });
    eq((await push(owner, { action: 'notify', event: 'expense_approved', id: exp })).sent, 1); await settle();
    eq(received.at(-1).id, `worker-${run}`);
    eq((await push(owner, { action: 'notify', event: 'expense_rejected', id: exp })).error, 'forbidden'); // it was approved
  });
  await test('site assignment → worker notified', async () => {
    received.length = 0;
    const siteZ = randomUUID();
    await rpc(owner, 'save_site', { p_id: siteZ, p_name: `Site Z ${run}`, p_location: null });
    await rpc(owner, 'assign_worker', { p_worker: C, p_site: siteZ });
    eq((await push(owner, { action: 'notify', event: 'assigned', worker_id: C, site_id: siteZ })).sent, 1); await settle();
    eq(decrypt(workerDev, received.at(-1).body).url, '/worker');
  });
  await test('multiple devices per user; expired devices are removed', async () => {
    eq((await push(wC, { action: 'subscribe', ...deadDev.sub })).ok, true);
    gone.add(`dead-${run}`); received.length = 0;
    const p2 = randomUUID();
    await rpc(owner, 'record_advance', { p: { id: p2, worker_id: C, site_id: siteX, amount_paise: 1000, business_date: today, payment_method: 'cash', attachments: [] } });
    eq((await push(owner, { action: 'notify', event: 'payment', id: p2 })).sent, 1); await settle();
    const left = unwrap(await admin.from('push_subscriptions').select('endpoint').eq('user_id', C));
    eq(left.length, 1); ok(left[0].endpoint.includes('worker-'), 'expired endpoint deleted');
  });
  await test('logout unsubscribes; deactivation removes all devices', async () => {
    eq((await push(owner, { action: 'unsubscribe', endpoint: ownerDev.sub.endpoint })).ok, true);
    eq(unwrap(await admin.from('push_subscriptions').select('id').eq('endpoint', ownerDev.sub.endpoint)).length, 0);
    const { error } = await owner.functions.invoke('admin-users', { body: { action: 'set_active', user_id: C, active: false } });
    ok(!error, 'deactivate');
    eq(unwrap(await admin.from('push_subscriptions').select('id').eq('user_id', C)).length, 0);
    await owner.functions.invoke('admin-users', { body: { action: 'set_active', user_id: C, active: true } });
  });
  srv.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
if (process.env.RESULTS_FILE) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.RESULTS_FILE, JSON.stringify({ run, url: E.url, pass, fail, results }, null, 2));
}
process.exit(fail ? 1 : 0);
