-- Mobile-number login (Dec 2026).
-- * profiles.login_phone: unique Indian mobile in E.164 (+91XXXXXXXXXX) used to sign in. The Auth identity email is
--   derived from it server-side (<digits>@phone.rjps.invalid); user ids, assignments and records are unchanged.
-- * profiles.must_change_password: set when an account gets a temporary password (creation / reset). Until the user
--   sets their own password, every business policy and RPC treats the account as inactive (own profile stays readable).
-- * public.admin_revoke_sessions: service-role only, used after password reset / deactivation.

alter table public.profiles
  add column login_phone text unique check (login_phone is null or login_phone ~ '^\+91[6-9][0-9]{9}$'),
  add column must_change_password boolean not null default false;

create or replace function private.my_role() returns public.business_role
language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.active and not p.must_change_password
$$;

create or replace function private.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.role = 'owner' from public.profiles p where p.id = auth.uid() and p.active and not p.must_change_password), false)
$$;

create or replace function private.is_active_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.active and not p.must_change_password)
$$;

create or replace function public.admin_revoke_sessions(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from auth.sessions where user_id = p_user
$$;
revoke all on function public.admin_revoke_sessions(uuid) from public, anon, authenticated;
grant execute on function public.admin_revoke_sessions(uuid) to service_role;

-- the language column stays user-editable; login_phone / must_change_password are server-managed only
revoke update on public.profiles from authenticated;
grant update (language) on public.profiles to authenticated;
