// Developer console API. Separate allowlisted identity (public.developers), MFA (aal2) required by default.
// Returns metadata and aggregates only: no amounts, receipts, names-with-finances or transaction edits.
import { adminClient, authenticate, cors, fail, json, randomPassword } from '../_shared/http.ts';

const REQUIRE_MFA = (Deno.env.get('DEV_REQUIRE_MFA') ?? 'true') !== 'false';
const BAN_FOREVER = '876000h';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return fail(req, 'method_not_allowed', 405);

  const admin = adminClient();
  const auth = await authenticate(req, admin);
  if (!auth) return fail(req, 'unauthorized', 401);

  const { data: dev } = await admin.from('developers').select('user_id').eq('user_id', auth.user.id).maybeSingle();
  if (!dev) return fail(req, 'forbidden', 403);
  // developer identities must not double as business accounts
  const { data: biz } = await admin.from('profiles').select('id').eq('id', auth.user.id).maybeSingle();
  if (biz) return fail(req, 'forbidden', 403);
  if (REQUIRE_MFA && auth.aal !== 'aal2') return fail(req, 'mfa_required', 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail(req, 'invalid_input'); }
  const action = String(body.action ?? '');

  const audit = (act: string, id: string | null, details: Record<string, unknown> = {}) =>
    admin.from('audit_events').insert({ actor: auth.user.id, actor_kind: 'developer', action: act, entity: 'profile', entity_id: id, details });

  if (action === 'overview') {
    const started = Date.now();
    const { data, error } = await admin.rpc('dev_overview');
    if (error) return json(req, { db: { ok: false, error: 'query_failed' } });
    return json(req, {
      db: { ok: true, latency_ms: Date.now() - started },
      function_version: '1.0.0',
      require_mfa: REQUIRE_MFA,
      ...data,
    });
  }

  if (action === 'accounts') {
    const { data: profiles } = await admin.from('profiles').select('id, username, login_phone, role, active, language, must_change_password, created_at').order('role').order('username');
    const signIns = new Map<string, string | null>();
    for (let page = 1; page < 20; page++) {
      const { data } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      data?.users.forEach((u) => signIns.set(u.id, u.last_sign_in_at ?? null));
      if (!data || data.users.length < 200) break;
    }
    return json(req, { accounts: (profiles ?? []).map((p) => ({ ...p, last_sign_in_at: signIns.get(p.id) ?? null })) });
  }

  if (action === 'diagnostics') {
    const { data } = await admin.from('client_diagnostics').select('id, app_version, platform, code, message, created_at')
      .order('created_at', { ascending: false }).limit(100);
    return json(req, { diagnostics: data ?? [] });
  }

  if (action === 'audit') {
    const { data } = await admin.from('audit_events').select('id, actor_kind, action, entity, entity_id, created_at')
      .eq('actor_kind', 'developer').order('created_at', { ascending: false }).limit(50);
    return json(req, { events: data ?? [] });
  }

  if (action === 'support_action') {
    const kind = String(body.kind ?? '');
    const userId = String(body.user_id ?? '');
    const reason = String(body.reason ?? '').trim();
    if (reason.length < 10 || reason.length > 300) return fail(req, 'reason_required');
    const { data: target } = await admin.from('profiles').select('id, role').eq('id', userId).maybeSingle();
    if (!target) return fail(req, 'not_found', 404);

    if (kind === 'reset_password') {
      const password = randomPassword();
      const { error } = await admin.auth.admin.updateUserById(target.id, { password });
      if (error) return fail(req, 'update_failed', 500);
      // owner/worker must replace it at next sign-in; existing sessions end
      await admin.from('profiles').update({ must_change_password: true }).eq('id', target.id);
      await admin.rpc('admin_revoke_sessions', { p_user: target.id });
      await audit('support.reset_password', target.id, { reason });
      return json(req, { ok: true, temporary_password: password });
    }
    if (kind === 'set_active') {
      const active = body.active === true;
      if (!active && target.role === 'owner') return fail(req, 'forbidden', 403);
      const { error } = await admin.auth.admin.updateUserById(target.id, { ban_duration: active ? 'none' : BAN_FOREVER });
      if (error) return fail(req, 'update_failed', 500);
      await admin.from('profiles').update({ active }).eq('id', target.id);
      if (!active) await admin.from('push_subscriptions').delete().eq('user_id', target.id);
      await audit(active ? 'support.activate' : 'support.deactivate', target.id, { reason });
      return json(req, { ok: true });
    }
    return fail(req, 'unknown_action');
  }

  return fail(req, 'unknown_action');
});
