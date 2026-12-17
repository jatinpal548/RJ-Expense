// Web Push (VAPID). Private key stays here; the browser only ever sees the public key.
//   config                       → { publicKey }            (public)
//   subscribe {endpoint, keys}   → saves this device for the signed-in user (moves it from any previous user)
//   unsubscribe {endpoint}       → removes this device (logout / turning notifications off)
//   notify {event, id | worker_id+site_id}
//                                → sends one privacy-friendly notification for an event the caller just caused.
//                                  The server re-reads the record, checks the caller really did it, and de-duplicates.
// Notifications are best-effort: callers fire-and-forget, so a failure here never affects saving a record.
import webpush from 'npm:web-push@3.6.7';
import { adminClient, authenticate, cors, fail, json } from '../_shared/http.ts';

const PUBLIC = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
const PRIVATE = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
const SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:support@the3rdfloor.invalid';
const configured = !!(PUBLIC && PRIVATE);

type Event = 'payment' | 'expense_submitted' | 'expense_approved' | 'expense_rejected' | 'assigned';
// No amounts, names or sites: notifications can appear on a locked screen.
const TEXT: Record<Event, { en: [string, string]; hi: [string, string] }> = {
  payment: { en: ['Payment recorded', 'A new payment was added to your account. Open the app to see it.'], hi: ['Payment darj hua', 'Aapke account mein naya payment juda hai. Dekhne ke liye app kholein.'] },
  expense_submitted: { en: ['New expense submitted', 'A worker recorded an expense. Open the app to review it.'], hi: ['Naya kharcha aaya', 'Worker ne kharcha darj kiya hai. Check karne ke liye app kholein.'] },
  expense_approved: { en: ['Expense approved', 'One of your expenses was approved.'], hi: ['Kharcha approve hua', 'Aapka ek kharcha approve ho gaya.'] },
  expense_rejected: { en: ['Expense needs attention', 'One of your expenses was not approved. Open the app to see why.'], hi: ['Kharcha approve nahi hua', 'Aapka ek kharcha approve nahi hua. Wajah dekhne ke liye app kholein.'] },
  assigned: { en: ['New site assigned', 'You have been assigned to a site.'], hi: ['Nayi site mili', 'Aapko ek site par lagaya gaya hai.'] },
};

const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return fail(req, 'method_not_allowed', 405);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail(req, 'invalid_input'); }
  const action = String(body.action ?? '');
  if (action === 'config') return json(req, { publicKey: configured ? PUBLIC : null });

  const admin = adminClient();
  const auth = await authenticate(req, admin);
  if (!auth) return fail(req, 'unauthorized', 401);
  const { data: me } = await admin.from('profiles').select('id, role, active, must_change_password').eq('id', auth.user.id).maybeSingle();
  if (!me || !me.active || me.must_change_password) return fail(req, 'forbidden', 403);

  if (action === 'subscribe') {
    if (!configured) return fail(req, 'push_not_configured', 503);
    const endpoint = String(body.endpoint ?? '');
    const keys = (body.keys ?? {}) as { p256dh?: string; auth?: string };
    if (!/^https:\/\//.test(endpoint) && !/^http:\/\/(localhost|127\.0\.0\.1|host\.docker\.internal)/.test(endpoint)) return fail(req, 'invalid_input');
    if (!keys.p256dh || !keys.auth) return fail(req, 'invalid_input');
    // one row per device; a shared phone moves to whoever signed in last
    const { error } = await admin.from('push_subscriptions').upsert({ user_id: me.id, endpoint, p256dh: keys.p256dh, auth: keys.auth }, { onConflict: 'endpoint' });
    if (error) { console.error('subscribe', error.message); return fail(req, 'update_failed', 500); }
    return json(req, { ok: true });
  }

  if (action === 'unsubscribe') {
    await admin.from('push_subscriptions').delete().eq('endpoint', String(body.endpoint ?? '')).eq('user_id', me.id);
    return json(req, { ok: true });
  }

  if (action !== 'notify') return fail(req, 'unknown_action');
  const event = String(body.event ?? '') as Event;
  if (!(event in TEXT)) return fail(req, 'invalid_input');

  // ---- who receives it, and was it really caused by the caller?
  let ref: string, recipients: string[] = [], url = '/';
  if (event === 'assigned') {
    if (me.role !== 'owner' || !isUuid(body.worker_id) || !isUuid(body.site_id)) return fail(req, 'forbidden', 403);
    const { data: a } = await admin.from('site_assignments').select('id, worker_id').eq('worker_id', body.worker_id).eq('site_id', body.site_id).is('ended_at', null).maybeSingle();
    if (!a) return fail(req, 'not_found', 404);
    ref = a.id; recipients = [a.worker_id]; url = '/worker';
  } else {
    if (!isUuid(body.id)) return fail(req, 'invalid_input');
    const { data: r } = await admin.from('records').select('id, kind, status, worker_id, created_by, reviewed_by').eq('id', body.id).maybeSingle();
    if (!r) return fail(req, 'not_found', 404);
    ref = r.id;
    const ok =
      event === 'payment' ? me.role === 'owner' && r.kind === 'advance' && r.created_by === me.id :
      event === 'expense_submitted' ? me.role === 'worker' && r.kind === 'worker_expense' && r.worker_id === me.id && r.status === 'pending' :
      event === 'expense_approved' ? me.role === 'owner' && r.kind === 'worker_expense' && r.status === 'approved' && r.reviewed_by === me.id :
      me.role === 'owner' && r.kind === 'worker_expense' && r.status === 'rejected' && r.reviewed_by === me.id;
    if (!ok) return fail(req, 'forbidden', 403);
    if (event === 'expense_submitted') {
      const { data: owners } = await admin.from('profiles').select('id').eq('role', 'owner').eq('active', true);
      recipients = (owners ?? []).map((o) => o.id);
      url = `/owner/records/${r.id}`;
    } else { recipients = [r.worker_id]; url = `/worker/records/${r.id}`; }
  }

  // ---- de-duplicate (retries, offline re-sync, double taps)
  const { error: dupErr } = await admin.from('push_events').insert({ event, ref });
  if (dupErr) return json(req, { sent: 0, duplicate: true });
  if (!configured) return json(req, { sent: 0, configured: false });

  const { data: people } = await admin.from('profiles').select('id, language').in('id', recipients).eq('active', true);
  const lang = new Map((people ?? []).map((p) => [p.id, p.language === 'en' ? 'en' : 'hi']));
  const { data: subs } = await admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', [...lang.keys()]);
  webpush.setVapidDetails(SUBJECT, PUBLIC, PRIVATE);
  let sent = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    const [title, text] = TEXT[event][lang.get(s.user_id) as 'en' | 'hi'];
    const payload = JSON.stringify({ title, body: text, url, tag: `${event}:${ref}` });
    try {
      const d = webpush.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: 'normal' });
      const res = await fetch(d.endpoint, { method: d.method, headers: d.headers as Record<string, string>, body: d.body });
      if (res.status === 404 || res.status === 410) await admin.from('push_subscriptions').delete().eq('id', s.id); // expired device
      else if (res.ok) { sent++; await admin.from('push_subscriptions').update({ last_success_at: new Date().toISOString() }).eq('id', s.id); }
      else console.error('push send', res.status);
    } catch (e) { console.error('push send', (e as Error).message); }
  }));
  return json(req, { sent });
});
