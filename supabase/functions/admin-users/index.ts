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
    if (error) return fail(req, 'update_failed', 500);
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

    const { data: created, error } = await admin.auth.admin.createUser({ email: authEmailForMobile(mobile), password, email_confirm: true, app_metadata: { app: 'rjps' } });
    if (error || !created.user) return fail(req, error?.message?.includes('already') ? 'mobile_taken' : 'create_failed', 409);
    const username = `m${mobile.replace(/\D/g, '')}`;
    const { error: pErr } = await admin.from('profiles').insert({
      id: created.user.id, role: 'worker', full_name: fullName, username, phone: mobile, login_phone: mobile, language: 'hi', active: true, must_change_password: true,
    });
    if (pErr) { await admin.auth.admin.deleteUser(created.user.id); return fail(req, 'create_failed', 500); }
    for (const siteId of siteIds) await admin.from('site_assignments').insert({ worker_id: created.user.id, site_id: siteId, assigned_by: me.id });
    await audit('worker.create', created.user.id, { sites: siteIds.length });
    return json(req, { id: created.user.id, mobile });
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
    if (error) return fail(req, error.message.includes('already') ? 'mobile_taken' : 'update_failed', 409);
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
    if (error) return fail(req, 'update_failed', 500);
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
    if (error) return fail(req, 'update_failed', 500);
    await admin.from('profiles').update({ active }).eq('id', target.id);
    if (!active) await revoke(target.id);
    await audit(active ? 'worker.activate' : 'worker.deactivate', target.id);
    return json(req, { ok: true });
  }

  return fail(req, 'unknown_action');
});
