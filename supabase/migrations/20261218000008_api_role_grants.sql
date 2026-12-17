-- Explicit privileges for the Supabase API roles.
-- New hosted projects no longer add default table privileges for the API roles, so everything the app needs is granted
-- here explicitly (the local CLI stack hid this by still applying defaults). Idempotent; changes no data.
--   service_role  → server-side only (Edge Functions, account setup script); bypasses RLS by design.
--   authenticated → only what RLS-protected reads need (writes go through security-definer RPCs).
--   anon          → nothing in public beyond schema usage (login uses Auth, not tables).

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema private to authenticated, service_role;

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
grant execute on all functions in schema private to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;

grant select on public.profiles, public.sites, public.site_assignments, public.categories, public.records,
  public.ledger_postings, public.attachments, public.review_events, public.record_list to authenticated;
grant update (language) on public.profiles to authenticated;
grant insert (app_version, platform, code, message) on public.client_diagnostics to authenticated;
grant execute on function public.submit_expense(jsonb), public.review_expense(uuid, boolean, text), public.record_advance(jsonb),
  public.record_owner_expense(jsonb), public.record_return(jsonb), public.record_reimbursement(jsonb),
  public.reverse_record(uuid, uuid, text), public.check_duplicates(text, text[]), public.save_site(uuid, text, text),
  public.set_site_archived(uuid, boolean), public.assign_worker(uuid, uuid), public.unassign_worker(uuid, uuid),
  public.add_category(text, text), public.set_my_language(text), public.wallet_balances(uuid, uuid),
  public.summary(date, date, uuid, uuid) to authenticated;
grant execute on all functions in schema private to authenticated; -- private is not exposed by the API; used by RLS policies

