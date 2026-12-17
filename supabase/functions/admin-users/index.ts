// Account management. Service-role key stays in this function.
//   self:  change_password            (any signed-in business user; clears the temporary-password flag)
//   owner: create_worker, update_worker, reset_password, set_active
import { adminClient, authenticate, cors, fail, json } from '../_shared/http.ts';
import { authEmailForMobile, isStrongPassword, normalizeIndianMobile } from '../_shared/mobile.ts';

const BAN_FOREVER = '876000h';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return fail(req, 'method_not_allowed', 405);

  const admin = adminClient();
  const auth = await authenticate(req, admin);
  if (!auth) return fail(req, 'unauthorized', 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail(req, 'invalid_input'); }
  const action = String(body.action ?? '');

  const { data: me } = await admin.from('profiles').select('id, role, active, must_change_password').eq('id', auth.user.id).maybeSingle();
  if (!me || !me.active) return fail(req, 'forbidden', 403);

  const audit = (act: string, id: string, details: Record<string, unknown> = {}) =>
    admin.from('audit_events').insert({ actor: me.id, action: act, entity: 'profile', entity_id: id, details });
  const revoke = (id: string) => admin.rpc('admin_revoke_sessions', { p_user: id });

  // ---- self service: replace a temporary password (or change own password)
  if (action === 'change_password') {
    const password = String(body.password ?? '');
    if (!isStrongPassword(password)) return fail(req, 'weak_password');
    const { error } = await admin.auth.admin.updateUserById(me.id, { password });
    if (error) { console.error('change_password', error.code, error.message); return fail(req, error.code === 'weak_password' ? 'weak_password' : 'update_failed', error.code === 'weak_password' ? 400 : 500); }
    await admin.from('profiles').update({ must_change_password: false }).eq('id', me.id);
    await audit('account.password_changed', me.id);
    return json(req, { ok: true });
  }

  // ---- everything else is owner-only
  if (me.role !== 'owner' || me.must_change_password) return fail(req, 'forbidden', 403);

  const workerTarget = async (id: unknown) => {
    if (typeof id !== 'string') return null;
    const { data } = await admin.from('profiles').select('id, role, full_name').eq('id', id).maybeSingle();
    return data && data.role === 'worker' ? data : null;
  };
  const findAuthUser = async (email: string): Promise<string | null> => {
    for (let page = 1; page <= 20; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      if (error) return null;
      const u = data.users.find((x) => x.email === email);
      if (u) return u.id;
      if (data.users.length < 200) return null;
    }
    return null;
  };
  const mobileTaken = async (e164: string, except?: string) => {
    const { data } = await admin.from('profiles').select('id').eq('login_phone', e164).maybeSingle();
    return !!data && data.id !== except;
  };

  if (action === 'create_worker') {
    const fullName = String(body.full_name ?? '').trim();
    const mobile = normalizeIndianMobile(body.mobile);
    const password = String(body.password ?? '');
    const siteIds = Array.isArray(body.site_ids) ? body.site_ids.map(String) : [];
    if (!fullName || fullName.length > 80) return fail(req, 'required');
    if (!mobile) return fail(req, 'invalid_mobile');
    if (!isStrongPassword(password)) return fail(req, 'weak_password');
    if (await mobileTaken(mobile)) return fail(req, 'mobile_taken', 409);
    if (siteIds.length) {
      const { data: sites, error: sErr } = await admin.from('sites').select('id').in('id', siteIds).is('archived_at', null);
      if (sErr) { console.error('create_worker sites', sErr.message); return fail(req, 'create_failed', 500); }
      if ((sites ?? []).length !== new Set(siteIds).size) return fail(req, 'invalid_site');
    }

    const email = authEmailForMobile(mobile);
    let userId: string;
    const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { app: 'rjps' } });
    if (created?.user) userId = created.user.id;
    else {
      // an Auth user without a profile (left by an interrupted attempt) is reused, never duplicated
      const orphan = /already|exists|registered/i.test(error?.message ?? '') ? await findAuthUser(email) : null;
      if (!orphan) {
        console.error('create_worker auth', error?.status, error?.code, error?.message);
        return fail(req, error?.code === 'weak_password' ? 'weak_password' : 'create_failed', error?.code === 'weak_password' ? 400 : 500);
      }
      const { error: uErr } = await admin.auth.admin.updateUserById(orphan, { password, ban_duration: 'none' });
      if (uErr) { console.error('create_worker reuse', uErr.message); return fail(req, uErr.code === 'weak_password' ? 'weak_password' : 'create_failed', 500); }
      userId = orphan;
    }
    const username = `m${mobile.replace(/\D/g, '')}`;
    const { error: pErr } = await admin.from('profiles').insert({
      id: userId, role: 'worker', full_name: fullName, username, phone: mobile, login_phone: mobile, language: 'hi', active: true, must_change_password: true,
    });
    if (pErr) {
      console.error('create_worker profile', pErr.code, pErr.message);
      await admin.auth.admin.deleteUser(userId);
      return fail(req, pErr.code === '23505' ? 'mobile_taken' : 'create_failed', 500);
    }
    for (const siteId of new Set(siteIds)) {
      const { error: aErr } = await admin.from('site_assignments').insert({ worker_id: userId, site_id: siteId, assigned_by: me.id });
      if (aErr) console.error('create_worker assignment', aErr.message);
    }
    await audit('worker.create', userId, { sites: siteIds.length });
    return json(req, { id: userId, mobile });
  }

  if (action === 'update_worker') {
    const target = await workerTarget(body.user_id);
    if (!target) return fail(req, 'not_found', 404);
    const fullName = String(body.full_name ?? '').trim();
    const mobile = normalizeIndianMobile(body.mobile);
    if (!fullName || fullName.length > 80) return fail(req, 'required');
    if (!mobile) return fail(req, 'invalid_mobile');
    if (await mobileTaken(mobile, target.id)) return fail(req, 'mobile_taken', 409);
    const { error } = await admin.auth.admin.updateUserById(target.id, { email: authEmailForMobile(mobile), email_confirm: true });
    if (error) { console.error('update_worker auth', error.message); return fail(req, /already|exists/i.test(error.message) ? 'mobile_taken' : 'update_failed', 409); }
    await admin.from('profiles').update({ full_name: fullName, phone: mobile, login_phone: mobile }).eq('id', target.id);
    await audit('worker.update', target.id);
    return json(req, { ok: true, mobile });
  }

  if (action === 'reset_password') {
    const target = await workerTarget(body.user_id);
    if (!target) return fail(req, 'not_found', 404);
    const password = String(body.password ?? '');
    if (!isStrongPassword(password)) return fail(req, 'weak_password');
    const { error } = await admin.auth.admin.updateUserById(target.id, { password });
    if (error) { console.error('reset_password', error.code, error.message); return fail(req, error.code === 'weak_password' ? 'weak_password' : 'update_failed', error.code === 'weak_password' ? 400 : 500); }
    await admin.from('profiles').update({ must_change_password: true }).eq('id', target.id);
    await revoke(target.id); // old sessions end; the worker must sign in with the temporary password
    await audit('worker.reset_password', target.id);
    return json(req, { ok: true });
  }

  if (action === 'set_active') {
    const target = await workerTarget(body.user_id);
    if (!target) return fail(req, 'not_found', 404);
    const active = body.active === true;
    const { error } = await admin.auth.admin.updateUserById(target.id, { ban_duration: active ? 'none' : BAN_FOREVER });
    if (error) { console.error('set_active', error.message); return fail(req, 'update_failed', 500); }
    await admin.from('profiles').update({ active }).eq('id', target.id);
    if (!active) { await revoke(target.id); await admin.from('push_subscriptions').delete().eq('user_id', target.id); }
    await audit(active ? 'worker.activate' : 'worker.deactivate', target.id);
    return json(req, { ok: true });
  }

  return fail(req, 'unknown_action');
});
