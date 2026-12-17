-- Row level security, grants and storage policies.
-- Business tables are read through RLS; every financial write goes through security-definer RPCs.

-- ---------------------------------------------------------------- helpers (private schema is not exposed by the API)
create or replace function private.my_role() returns public.business_role
language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.active
$$;

create or replace function private.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.role = 'owner' from public.profiles p where p.id = auth.uid() and p.active), false)
$$;

create or replace function private.is_active_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.active)
$$;

-- sites a worker may see: currently assigned or ever had records on
create or replace function private.worker_can_see_site(p_site uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.site_assignments a where a.site_id = p_site and a.worker_id = auth.uid())
      or exists (select 1 from public.records r where r.site_id = p_site and r.worker_id = auth.uid())
$$;

create or replace function private.can_see_record(p_record uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_owner()
      or exists (select 1 from public.records r where r.id = p_record and r.worker_id = auth.uid()
                 and private.is_active_user())
$$;

revoke all on all functions in schema private from public;
grant execute on function private.my_role(), private.is_owner(), private.is_active_user(),
  private.worker_can_see_site(uuid), private.can_see_record(uuid) to authenticated;

-- ---------------------------------------------------------------- baseline: no direct table access
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;

alter table public.profiles enable row level security;
alter table public.developers enable row level security;
alter table public.sites enable row level security;
alter table public.site_assignments enable row level security;
alter table public.categories enable row level security;
alter table public.records enable row level security;
alter table public.ledger_postings enable row level security;
alter table public.attachments enable row level security;
alter table public.review_events enable row level security;
alter table public.audit_events enable row level security;
alter table public.client_diagnostics enable row level security;

-- read-only grants; RLS filters rows
grant select on public.profiles, public.sites, public.site_assignments, public.categories, public.records,
  public.ledger_postings, public.attachments, public.review_events to authenticated;
-- profile: only the language column is user-editable
grant update (language) on public.profiles to authenticated;
-- diagnostics: insert only (no read-back)
grant insert (app_version, platform, code, message) on public.client_diagnostics to authenticated;

create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or private.is_owner());
create policy profiles_update_own_language on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy sites_select on public.sites for select to authenticated
  using (private.is_owner() or (private.is_active_user() and private.worker_can_see_site(id)));

create policy assignments_select on public.site_assignments for select to authenticated
  using (private.is_owner() or (worker_id = auth.uid() and private.is_active_user()));

create policy categories_select on public.categories for select to authenticated
  using (private.is_active_user());

create policy records_select on public.records for select to authenticated
  using (private.is_owner() or (worker_id = auth.uid() and private.is_active_user()));

create policy ledger_select on public.ledger_postings for select to authenticated
  using (private.is_owner() or (worker_id = auth.uid() and private.is_active_user()));

create policy attachments_select on public.attachments for select to authenticated
  using (private.can_see_record(record_id));

create policy review_events_select on public.review_events for select to authenticated
  using (private.can_see_record(record_id));

create policy diagnostics_insert on public.client_diagnostics for insert to authenticated
  with check (user_id = auth.uid());

-- developers / audit_events: no policies => no access for business users (service role only)

-- ---------------------------------------------------------------- storage: private "proofs" bucket
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proofs', 'proofs', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Upload only into your own folder: proofs/<auth.uid()>/<record id>/<attachment id>.<ext>
create policy proofs_insert_own_folder on storage.objects for insert to authenticated
  with check (
    bucket_id = 'proofs'
    and (storage.foldername(name))[1] = auth.uid()::text
    and private.is_active_user()
  );

-- Read: owner reads all; uploader reads own; worker reads proofs attached to their own records.
create or replace function private.can_read_proof(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_owner()
      or (private.is_active_user() and (
            split_part(p_name, '/', 1) = auth.uid()::text
         or exists (select 1 from public.attachments a join public.records r on r.id = a.record_id
                    where a.storage_path = p_name and r.worker_id = auth.uid())))
$$;
revoke all on function private.can_read_proof(text) from public;
grant execute on function private.can_read_proof(text) to authenticated;

create policy proofs_select on storage.objects for select to authenticated
  using (bucket_id = 'proofs' and private.can_read_proof(name));
-- no update/delete policies: proofs are never overwritten or deleted by clients
