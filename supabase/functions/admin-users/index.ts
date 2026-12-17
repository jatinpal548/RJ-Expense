// Owner-only worker account management. The service-role key never leaves this function.
import { adminClient, authenticate, cors, emailForUsername, fail, json, USERNAME_RE } from '../_shared/http.ts';

const BAN_FOREVER = '876000h';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return fail(req, 'method_not_allowed', 405);

  const admin = adminClient();
  const auth = await authenticate(req, admin);
  if (!auth) return fail(req, 'unauthorized', 401);

  const { data: me } = await admin.from('profiles').select('id, role, active').eq('id', auth.user.id).maybeSingle();
  if (!me || me.role !== 'owner' || !me.active) return fail(req, 'forbidden', 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail(req, 'invalid_input'); }
  const action = String(body.action ?? '');

  const audit = (act: string, id: string, details: Record<string, unknown> = {}) =>
    admin.from('audit_events').insert({ actor: me.id, action: act, entity: 'profile', entity_id: id, details });

  const workerTarget = async (id: unknown) => {
    if (typeof id !== 'string') return null;
    const { data } = await admin.from('profiles').select('id, role, full_name').eq('id', id).maybeSingle();
    return data && data.role === 'worker' ? data : null;
  };

  if (action === 'create_worker') {
    const username = String(body.username ?? '').trim().toLowerCase();
    const fullName = String(body.full_name ?? '').trim();
    const phone = body.phone ? String(body.phone).trim() : null;
    const password = String(body.password ?? '');
    const siteIds = Array.isArray(body.site_ids) ? body.site_ids.map(String) : [];
    if (!USERNAME_RE.test(username)) return fail(req, 'invalid_username');
    if (!fullName || fullName.length > 80) return fail(req, 'required');
    if (phone && !/^[0-9+ -]{6,16}$/.test(phone)) return fail(req, 'invalid_phone');
    if (password.length < 8 || password.length > 72) return fail(req, 'password_too_short');

    const { data: taken } = await admin.from('profiles').select('id').eq('username', username).maybeSingle();
    if (taken) return fail(req, 'username_taken', 409);

    const { data: created, error } = await admin.auth.admin.createUser({
      email: emailForUsername(username),
      password,
      email_confirm: true,
      app_metadata: { app: 'rjps' },
    });
    if (error || !created.user) return fail(req, error?.message?.includes('already') ? 'username_taken' : 'create_failed', 409);

    const { error: pErr } = await admin.from('profiles').insert({
      id: created.user.id, role: 'worker', full_name: fullName, username, phone, language: 'hi', active: true,
    });
    if (pErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      return fail(req, 'create_failed', 500);
    }
    for (const siteId of siteIds) {
      await admin.from('site_assignments').insert({ worker_id: created.user.id, site_id: siteId, assigned_by: me.id });
    }
    await audit('worker.create', created.user.id, { username, sites: siteIds.length });
    return json(req, { id: created.user.id, username });
  }

  if (action === 'reset_password') {
    const target = await workerTarget(body.user_id);
    if (!target) return fail(req, 'not_found', 404);
    const password = String(body.password ?? '');
    if (password.length < 8 || password.length > 72) return fail(req, 'password_too_short');
    const { error } = await admin.auth.admin.updateUserById(target.id, { password });
    if (error) return fail(req, 'update_failed', 500);
    await audit('worker.reset_password', target.id);
    return json(req, { ok: true });
  }

  if (action === 'set_active') {
    const target = await workerTarget(body.user_id);
    if (!target) return fail(req, 'not_found', 404);
    const active = body.active === true;
    const { error } = await admin.auth.admin.updateUserById(target.id, { ban_duration: active ? 'none' : BAN_FOREVER });
    if (error) return fail(req, 'update_failed', 500);
    await admin.from('profiles').update({ active }).eq('id', target.id);
    await audit(active ? 'worker.activate' : 'worker.deactivate', target.id);
    return json(req, { ok: true });
  }

  return fail(req, 'unknown_action');
});
