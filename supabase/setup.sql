-- RJ Power Solutions — complete database setup for a NEW, empty Supabase project.
-- Paste the whole file into Dashboard → SQL Editor → Run. Generated from supabase/migrations by
-- scripts/dev/build-setup-sql.mjs (do not edit by hand).
-- Creates: tables, relationships, functions, RLS policies, API grants, the private "proofs" bucket and the
-- 9 system expense categories. Creates NO users, sites or records.
-- Runs in one transaction: on a database that is already set up it stops at the first table and changes nothing.

begin;

-- migration history table (also referenced by the developer console's schema version)
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);

-- ===== 20261216000001_schema.sql =====
-- RJ Power Solutions — Expense Manager
-- Core schema: business roles, sites, assignments, categories, records, immutable ledger postings,
-- attachments, review history, audit and diagnostics.
-- Money is integer paise (bigint). Business dates are Asia/Kolkata calendar dates; timestamps are UTC.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create type public.business_role as enum ('owner', 'worker');
create type public.record_kind as enum ('advance', 'worker_expense', 'owner_expense', 'advance_return', 'reimbursement', 'reversal');
create type public.record_status as enum ('pending', 'approved', 'rejected', 'posted', 'superseded');
create type public.payment_method as enum ('upi', 'bank', 'cash', 'other');
create type public.ledger_account as enum ('advance_held', 'reimbursement_owed', 'company_expense');
create type public.ocr_status as enum ('success', 'failed', 'pending', 'unclear');

-- ---------------------------------------------------------------- profiles (business users only)
create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  role public.business_role not null,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 80),
  username text not null unique check (username ~ '^[a-z0-9][a-z0-9_.]{2,31}$'),
  phone text check (phone is null or phone ~ '^[0-9+ -]{6,16}$'),
  language text not null default 'hi' check (language in ('hi', 'en')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- exactly one owner
create unique index profiles_single_owner on public.profiles ((role)) where role = 'owner';

-- ---------------------------------------------------------------- developers (technical access, not a business role)
create table public.developers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- sites
create table public.sites (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  location text check (location is null or char_length(location) <= 120),
  archived_at timestamptz,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.site_assignments (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references public.profiles (id),
  site_id uuid not null references public.sites (id),
  assigned_at timestamptz not null default now(),
  assigned_by uuid not null references public.profiles (id),
  ended_at timestamptz,
  ended_by uuid references public.profiles (id),
  check (ended_at is null or ended_at >= assigned_at)
);
create unique index site_assignments_one_active on public.site_assignments (worker_id, site_id) where ended_at is null;
create index site_assignments_site on public.site_assignments (site_id);

-- ---------------------------------------------------------------- categories
create table public.categories (
  id text primary key check (id ~ '^[a-z0-9_]{2,40}$'),
  name_en text not null check (char_length(name_en) between 1 and 40),
  name_hi text check (name_hi is null or char_length(name_hi) between 1 and 40),
  icon text not null default 'tag-outline',
  is_system boolean not null default false,
  active boolean not null default true,
  sort integer not null default 100,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

insert into public.categories (id, name_en, name_hi, icon, is_system, sort) values
  ('food', 'Food', 'खाना', 'silverware-fork-knife', true, 1),
  ('accommodation', 'Accommodation', 'रहना / होटल', 'bed-outline', true, 2),
  ('travel', 'Travel', 'आना-जाना', 'bus', true, 3),
  ('fuel', 'Fuel', 'पेट्रोल / डीजल', 'gas-station-outline', true, 4),
  ('materials', 'Materials', 'सामान', 'package-variant-closed', true, 5),
  ('tools', 'Tools', 'औजार', 'hammer-wrench', true, 6),
  ('utilities', 'Utilities', 'बिजली / पानी', 'lightning-bolt-outline', true, 7),
  ('labour', 'Labour', 'मजदूरी', 'account-hard-hat-outline', true, 8),
  ('other', 'Other', 'अन्य खर्च', 'dots-horizontal-circle-outline', true, 9);

-- ---------------------------------------------------------------- financial records
-- id is generated by the client and doubles as the idempotency key.
create table public.records (
  id uuid primary key,
  kind public.record_kind not null,
  status public.record_status not null,
  worker_id uuid references public.profiles (id),
  site_id uuid not null references public.sites (id),
  category_id text references public.categories (id),
  amount_paise bigint not null check (amount_paise > 0 and amount_paise <= 10000000000),
  advance_paise bigint check (advance_paise >= 0),
  personal_paise bigint check (personal_paise >= 0),
  business_date date not null check (business_date >= date '2020-01-01'),
  payment_method public.payment_method,
  reference text check (reference is null or char_length(reference) between 1 and 40),
  note text check (note is null or char_length(note) <= 500),
  no_bill boolean not null default false,
  ocr_status public.ocr_status,
  reversal_of uuid unique references public.records (id),
  supersedes uuid unique references public.records (id),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  review_reason text check (review_reason is null or char_length(review_reason) <= 300),
  constraint records_kind_shape check (
    case kind
      when 'worker_expense' then worker_id is not null and category_id is not null
        and advance_paise is not null and personal_paise is not null
        and advance_paise + personal_paise = amount_paise
        and status in ('pending', 'approved', 'rejected', 'superseded')
        and reversal_of is null
      when 'owner_expense' then worker_id is null and category_id is not null and status = 'posted' and reversal_of is null
      when 'advance' then worker_id is not null and status = 'posted' and reversal_of is null
      when 'advance_return' then worker_id is not null and status = 'posted' and reversal_of is null
      when 'reimbursement' then worker_id is not null and status = 'posted' and reversal_of is null
      when 'reversal' then reversal_of is not null and status = 'posted'
    end
  )
);
create index records_worker_date on public.records (worker_id, business_date desc);
create index records_site_date on public.records (site_id, business_date desc);
create index records_date on public.records (business_date desc, created_at desc);
create index records_pending on public.records (status) where status = 'pending';
create index records_reference on public.records (lower(reference)) where reference is not null;

-- ---------------------------------------------------------------- immutable ledger
create table public.ledger_postings (
  id bigint generated always as identity primary key,
  record_id uuid not null references public.records (id),
  account public.ledger_account not null,
  -- economic kind of the posting; for reversal postings this is the reversed record's kind
  source_kind public.record_kind not null check (source_kind <> 'reversal'),
  is_reversal boolean not null default false,
  worker_id uuid references public.profiles (id),
  site_id uuid not null references public.sites (id),
  category_id text references public.categories (id),
  amount_paise bigint not null check (amount_paise <> 0),
  business_date date not null,
  created_at timestamptz not null default now()
);
create index ledger_worker_site on public.ledger_postings (worker_id, site_id, account);
create index ledger_site_date on public.ledger_postings (site_id, business_date);
create index ledger_date on public.ledger_postings (business_date);
create index ledger_record on public.ledger_postings (record_id);

-- ---------------------------------------------------------------- attachments
create table public.attachments (
  id uuid primary key,
  record_id uuid not null references public.records (id),
  uploaded_by uuid not null references public.profiles (id),
  storage_path text not null unique check (char_length(storage_path) <= 300),
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now()
);
create index attachments_record on public.attachments (record_id);
create index attachments_sha on public.attachments (sha256);

-- ---------------------------------------------------------------- review history & audit
create table public.review_events (
  id bigint generated always as identity primary key,
  record_id uuid not null references public.records (id),
  action text not null check (action in ('submitted', 'resubmitted', 'approved', 'rejected', 'superseded', 'posted', 'reversed')),
  actor uuid not null references public.profiles (id),
  reason text check (reason is null or char_length(reason) <= 300),
  created_at timestamptz not null default now()
);
create index review_events_record on public.review_events (record_id);

create table public.audit_events (
  id bigint generated always as identity primary key,
  actor uuid,
  actor_kind text not null default 'business' check (actor_kind in ('business', 'developer', 'system')),
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_events_created on public.audit_events (created_at desc);

-- sanitized client diagnostics (no amounts, names, tokens or receipt content)
create table public.client_diagnostics (
  id bigint generated always as identity primary key,
  user_id uuid default auth.uid(),
  app_version text check (char_length(app_version) <= 30),
  platform text check (char_length(platform) <= 30),
  code text not null check (code ~ '^[a-z0-9_.:-]{1,60}$'),
  message text check (char_length(message) <= 300),
  created_at timestamptz not null default now()
);
create index client_diagnostics_created on public.client_diagnostics (created_at desc);

-- ---------------------------------------------------------------- immutability guards
create or replace function private.forbid_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'immutable' using errcode = 'P0001';
end $$;

create trigger ledger_postings_immutable before update or delete on public.ledger_postings
  for each row execute function private.forbid_mutation();
create trigger review_events_immutable before update or delete on public.review_events
  for each row execute function private.forbid_mutation();
create trigger audit_events_immutable before update or delete on public.audit_events
  for each row execute function private.forbid_mutation();
create trigger attachments_immutable before update or delete on public.attachments
  for each row execute function private.forbid_mutation();

-- Records: financial fields never change after insert; only review/status fields may move forward.
create or replace function private.guard_record_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'immutable' using errcode = 'P0001';
  end if;
  if (new.id, new.kind, new.worker_id, new.site_id, new.category_id, new.amount_paise, new.advance_paise,
      new.personal_paise, new.business_date, new.payment_method, new.reference, new.note, new.no_bill,
      new.ocr_status, new.reversal_of, new.supersedes, new.created_by, new.created_at)
     is distinct from
     (old.id, old.kind, old.worker_id, old.site_id, old.category_id, old.amount_paise, old.advance_paise,
      old.personal_paise, old.business_date, old.payment_method, old.reference, old.note, old.no_bill,
      old.ocr_status, old.reversal_of, old.supersedes, old.created_by, old.created_at) then
    raise exception 'immutable' using errcode = 'P0001';
  end if;
  if not (old.status = 'pending' and new.status in ('approved', 'rejected', 'superseded')) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger records_guard before update or delete on public.records
  for each row execute function private.guard_record_update();

create or replace function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger profiles_touch before update on public.profiles for each row execute function private.touch_updated_at();

-- Role is never changed after creation (no client-controlled role changes).
create or replace function private.guard_profile_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.role is distinct from old.role or new.id is distinct from old.id or new.username is distinct from old.username then
    raise exception 'immutable' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles for each row execute function private.guard_profile_update();

-- ===== 20261216000002_security.sql =====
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

-- ===== 20261216000003_rpc.sql =====
-- Authoritative write operations. All run as SECURITY DEFINER with an empty search_path,
-- check the caller's role explicitly, lock the affected wallet, and are idempotent on the client-supplied id.
-- Errors are raised with a stable code as the message (mapped to translations in the app).

create or replace function private.today_ist() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace function private.fail(p_code text) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code using errcode = 'P0001';
end $$;

create or replace function private.require_owner() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_owner() then perform private.fail('forbidden'); end if;
  return auth.uid();
end $$;

create or replace function private.require_worker() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.my_role() is distinct from 'worker' then perform private.fail('forbidden'); end if;
  return auth.uid();
end $$;

create or replace function private.lock_wallet(p_worker uuid, p_site uuid) returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended(p_worker::text || ':' || p_site::text, 7))
$$;

create or replace function private.wallet(p_worker uuid, p_site uuid, p_account public.ledger_account) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.amount_paise), 0)::bigint from public.ledger_postings l
  where l.worker_id = p_worker and l.site_id = p_site and l.account = p_account
$$;

create or replace function private.audit(p_action text, p_entity text, p_id text, p_details jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_events (actor, action, entity, entity_id, details) values (auth.uid(), p_action, p_entity, p_id, p_details)
$$;

create or replace function private.validate_date(p_date date) returns void
language plpgsql stable set search_path = '' as $$
begin
  if p_date is null then perform private.fail('invalid_date'); end if;
  if p_date > private.today_ist() then perform private.fail('future_date'); end if;
  if p_date < date '2020-01-01' then perform private.fail('invalid_date'); end if;
end $$;

create or replace function private.validate_amount(p_amount bigint) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_amount is null or p_amount <= 0 or p_amount > 10000000000 then perform private.fail('invalid_amount'); end if;
end $$;

create or replace function private.require_active_site(p_site uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_archived timestamptz;
begin
  select s.archived_at into v_archived from public.sites s where s.id = p_site;
  if not found then perform private.fail('not_found'); end if;
  if v_archived is not null then perform private.fail('site_archived'); end if;
end $$;

create or replace function private.require_assignment(p_worker uuid, p_site uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles p where p.id = p_worker and p.role = 'worker' and p.active) then
    perform private.fail('inactive');
  end if;
  if not exists (select 1 from public.site_assignments a where a.worker_id = p_worker and a.site_id = p_site and a.ended_at is null) then
    perform private.fail('not_assigned');
  end if;
end $$;

-- Validates uploaded objects and links them to a record. Paths must live in the uploader's folder.
create or replace function private.attach(p_record uuid, p_attachments jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare a jsonb; v_path text;
begin
  if p_attachments is null or jsonb_typeof(p_attachments) <> 'array' then return; end if;
  if jsonb_array_length(p_attachments) > 5 then perform private.fail('too_many_attachments'); end if;
  for a in select * from jsonb_array_elements(p_attachments) loop
    v_path := a->>'path';
    if v_path is null or split_part(v_path, '/', 1) <> auth.uid()::text or split_part(v_path, '/', 2) <> p_record::text then
      perform private.fail('forbidden');
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'proofs' and o.name = v_path) then
      perform private.fail('upload_failed');
    end if;
    insert into public.attachments (id, record_id, uploaded_by, storage_path, mime, size_bytes, sha256)
    values ((a->>'id')::uuid, p_record, auth.uid(), v_path, a->>'mime', (a->>'size')::int, lower(a->>'sha256'))
    on conflict (id) do nothing;
  end loop;
end $$;

-- Returns the existing record for an idempotent retry, or null if the id is new.
create or replace function private.existing(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.records;
begin
  select * into r from public.records where id = p_id;
  if not found then return null; end if;
  if r.created_by <> auth.uid() then perform private.fail('duplicate'); end if;
  return jsonb_build_object('id', r.id, 'status', r.status, 'duplicate', true);
end $$;

-- ================================================================ worker: submit / correct expense
create or replace function public.submit_expense(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_worker();
  v_id uuid := (p->>'id')::uuid;
  v_site uuid := (p->>'site_id')::uuid;
  v_amount bigint := (p->>'amount_paise')::bigint;
  v_adv bigint := coalesce((p->>'advance_paise')::bigint, 0);
  v_per bigint := coalesce((p->>'personal_paise')::bigint, 0);
  v_date date := (p->>'business_date')::date;
  v_sup uuid := nullif(p->>'supersedes', '')::uuid;
  v_prev public.records;
  v_dup jsonb;
begin
  v_dup := private.existing(v_id);
  if v_dup is not null then return v_dup; end if;

  perform private.validate_amount(v_amount);
  perform private.validate_date(v_date);
  if v_adv < 0 or v_per < 0 or v_adv + v_per <> v_amount then perform private.fail('allocation_mismatch'); end if;
  perform private.require_active_site(v_site);
  perform private.require_assignment(v_uid, v_site);
  if not exists (select 1 from public.categories c where c.id = p->>'category_id' and c.active) then
    perform private.fail('invalid_category');
  end if;

  if v_sup is not null then
    select * into v_prev from public.records where id = v_sup for update;
    if not found or v_prev.worker_id <> v_uid or v_prev.kind <> 'worker_expense' then perform private.fail('forbidden'); end if;
    if v_prev.status not in ('pending', 'rejected') then perform private.fail('already_reviewed'); end if;
    if exists (select 1 from public.records x where x.supersedes = v_sup) then perform private.fail('duplicate'); end if;
  end if;

  insert into public.records (id, kind, status, worker_id, site_id, category_id, amount_paise, advance_paise, personal_paise,
    business_date, payment_method, note, no_bill, supersedes, created_by)
  values (v_id, 'worker_expense', 'pending', v_uid, v_site, p->>'category_id', v_amount, v_adv, v_per, v_date,
    coalesce((p->>'payment_method')::public.payment_method, 'cash'), nullif(btrim(p->>'note'), ''),
    coalesce((p->>'no_bill')::boolean, false), v_sup, v_uid);

  if v_sup is not null and v_prev.status = 'pending' then
    update public.records set status = 'superseded' where id = v_sup;
    insert into public.review_events (record_id, action, actor) values (v_sup, 'superseded', v_uid);
  end if;

  perform private.attach(v_id, p->'attachments');
  insert into public.review_events (record_id, action, actor)
  values (v_id, case when v_sup is null then 'submitted' else 'resubmitted' end, v_uid);
  return jsonb_build_object('id', v_id, 'status', 'pending', 'duplicate', false);
end $$;

-- ================================================================ owner: approve / reject
create or replace function public.review_expense(p_record uuid, p_approve boolean, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_owner();
  r public.records;
  v_avail bigint;
begin
  select * into r from public.records where id = p_record;
  if not found or r.kind <> 'worker_expense' then perform private.fail('not_found'); end if;
  perform private.lock_wallet(r.worker_id, r.site_id);
  select * into r from public.records where id = p_record for update;

  if r.status <> 'pending' then
    -- idempotent retry of the same decision
    if (p_approve and r.status = 'approved') or (not p_approve and r.status = 'rejected') then
      return jsonb_build_object('id', r.id, 'status', r.status, 'duplicate', true);
    end if;
    perform private.fail('already_reviewed');
  end if;

  if not p_approve then
    if p_reason is null or char_length(btrim(p_reason)) = 0 then perform private.fail('reason_required'); end if;
    update public.records set status = 'rejected', reviewed_by = v_uid, reviewed_at = now(), review_reason = btrim(p_reason)
    where id = r.id;
    insert into public.review_events (record_id, action, actor, reason) values (r.id, 'rejected', v_uid, btrim(p_reason));
    return jsonb_build_object('id', r.id, 'status', 'rejected', 'duplicate', false);
  end if;

  v_avail := private.wallet(r.worker_id, r.site_id, 'advance_held');
  if r.advance_paise > v_avail then perform private.fail('insufficient_advance'); end if;

  update public.records set status = 'approved', reviewed_by = v_uid, reviewed_at = now(),
    review_reason = nullif(btrim(coalesce(p_reason, '')), '')
  where id = r.id;

  insert into public.ledger_postings (record_id, account, source_kind, worker_id, site_id, category_id, amount_paise, business_date)
  values (r.id, 'company_expense', 'worker_expense', r.worker_id, r.site_id, r.category_id, r.amount_paise, r.business_date);
  if r.advance_paise > 0 then
    insert into public.ledger_postings (record_id, account, source_kind, worker_id, site_id, category_id, amount_paise, business_date)
    values (r.id, 'advance_held', 'worker_expense', r.worker_id, r.site_id, r.category_id, -r.advance_paise, r.business_date);
  end if;
  if r.personal_paise > 0 then
    insert into public.ledger_postings (record_id, account, source_kind, worker_id, site_id, category_id, amount_paise, business_date)
    values (r.id, 'reimbursement_owed', 'worker_expense', r.worker_id, r.site_id, r.category_id, r.personal_paise, r.business_date);
  end if;
  insert into public.review_events (record_id, action, actor, reason) values (r.id, 'approved', v_uid, nullif(btrim(coalesce(p_reason, '')), ''));
  return jsonb_build_object('id', r.id, 'status', 'approved', 'duplicate', false);
end $$;

-- ================================================================ owner: advance (money given to worker)
create or replace function public.record_advance(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_owner();
  v_id uuid := (p->>'id')::uuid;
  v_worker uuid := (p->>'worker_id')::uuid;
  v_site uuid := (p->>'site_id')::uuid;
  v_amount bigint := (p->>'amount_paise')::bigint;
  v_date date := (p->>'business_date')::date;
  v_ocr public.ocr_status := nullif(p->>'ocr_status', '')::public.ocr_status;
  v_dup jsonb;
begin
  v_dup := private.existing(v_id);
  if v_dup is not null then return v_dup; end if;
  perform private.validate_amount(v_amount);
  perform private.validate_date(v_date);
  perform private.require_active_site(v_site);
  perform private.require_assignment(v_worker, v_site);
  -- a screenshot that shows failed/pending/unclear may only be saved with explicit owner confirmation
  if v_ocr is not null and v_ocr <> 'success' and coalesce((p->>'confirmed_success')::boolean, false) is not true then
    perform private.fail('payment_not_confirmed');
  end if;

  insert into public.records (id, kind, status, worker_id, site_id, amount_paise, business_date, payment_method, reference, note, ocr_status, created_by)
  values (v_id, 'advance', 'posted', v_worker, v_site, v_amount, v_date,
    coalesce((p->>'payment_method')::public.payment_method, 'cash'), nullif(btrim(p->>'reference'), ''),
    nullif(btrim(p->>'note'), ''), v_ocr, v_uid);
  insert into public.ledger_postings (record_id, account, source_kind, worker_id, site_id, amount_paise, business_date)
  values (v_id, 'advance_held', 'advance', v_worker, v_site, v_amount, v_date);
  perform private.attach(v_id, p->'attachments');
  insert into public.review_events (record_id, action, actor) values (v_id, 'posted', v_uid);
  return jsonb_build_object('id', v_id, 'status', 'posted', 'duplicate', false);
end $$;

-- ================================================================ owner: direct company expense
create or replace function public.record_owner_expense(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_owner();
  v_id uuid := (p->>'id')::uuid;
  v_site uuid := (p->>'site_id')::uuid;
  v_amount bigint := (p->>'amount_paise')::bigint;
  v_date date := (p->>'business_date')::date;
  v_dup jsonb;
begin
  v_dup := private.existing(v_id);
  if v_dup is not null then return v_dup; end if;
  perform private.validate_amount(v_amount);
  perform private.validate_date(v_date);
  perform private.require_active_site(v_site);
  if not exists (select 1 from public.categories c where c.id = p->>'category_id' and c.active) then
    perform private.fail('invalid_category');
  end if;
  insert into public.records (id, kind, status, site_id, category_id, amount_paise, business_date, payment_method, reference, note, no_bill, created_by)
  values (v_id, 'owner_expense', 'posted', v_site, p->>'category_id', v_amount, v_date,
    coalesce((p->>'payment_method')::public.payment_method, 'cash'), nullif(btrim(p->>'reference'), ''),
    nullif(btrim(p->>'note'), ''), coalesce((p->>'no_bill')::boolean, false), v_uid);
  insert into public.ledger_postings (record_id, account, source_kind, site_id, category_id, amount_paise, business_date)
  values (v_id, 'company_expense', 'owner_expense', v_site, p->>'category_id', v_amount, v_date);
  perform private.attach(v_id, p->'attachments');
  insert into public.review_events (record_id, action, actor) values (v_id, 'posted', v_uid);
  return jsonb_build_object('id', v_id, 'status', 'posted', 'duplicate', false);
end $$;

-- ================================================================ owner: advance returned by worker
create or replace function public.record_return(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_owner();
  v_id uuid := (p->>'id')::uuid;
  v_worker uuid := (p->>'worker_id')::uuid;
  v_site uuid := (p->>'site_id')::uuid;
  v_amount bigint := (p->>'amount_paise')::bigint;
  v_date date := (p->>'business_date')::date;
  v_dup jsonb;
begin
  v_dup := private.existing(v_id);
  if v_dup is not null then return v_dup; end if;
  perform private.validate_amount(v_amount);
  perform private.validate_date(v_date);
  if not exists (select 1 from public.profiles w where w.id = v_worker and w.role = 'worker') then perform private.fail('not_found'); end if;
  perform private.lock_wallet(v_worker, v_site);
  if v_amount > private.wallet(v_worker, v_site, 'advance_held') then perform private.fail('over_return'); end if;
  insert into public.records (id, kind, status, worker_id, site_id, amount_paise, business_date, payment_method, reference, note, created_by)
  values (v_id, 'advance_return', 'posted', v_worker, v_site, v_amount, v_date,
    coalesce((p->>'payment_method')::public.payment_method, 'cash'), nullif(btrim(p->>'reference'), ''), nullif(btrim(p->>'note'), ''), v_uid);
  insert into public.ledger_postings (record_id, account, source_kind, worker_id, site_id, amount_paise, business_date)
  values (v_id, 'advance_held', 'advance_return', v_worker, v_site, -v_amount, v_date);
  perform private.attach(v_id, p->'attachments');
  insert into public.review_events (record_id, action, actor) values (v_id, 'posted', v_uid);
  return jsonb_build_object('id', v_id, 'status', 'posted', 'duplicate', false);
end $$;

-- ================================================================ owner: reimbursement of personally-paid expenses
create or replace function public.record_reimbursement(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_owner();
  v_id uuid := (p->>'id')::uuid;
  v_worker uuid := (p->>'worker_id')::uuid;
  v_site uuid := (p->>'site_id')::uuid;
  v_amount bigint := (p->>'amount_paise')::bigint;
  v_date date := (p->>'business_date')::date;
  v_dup jsonb;
begin
  v_dup := private.existing(v_id);
  if v_dup is not null then return v_dup; end if;
  perform private.validate_amount(v_amount);
  perform private.validate_date(v_date);
  if not exists (select 1 from public.profiles w where w.id = v_worker and w.role = 'worker') then perform private.fail('not_found'); end if;
  perform private.lock_wallet(v_worker, v_site);
  if v_amount > private.wallet(v_worker, v_site, 'reimbursement_owed') then perform private.fail('over_reimbursement'); end if;
  insert into public.records (id, kind, status, worker_id, site_id, amount_paise, business_date, payment_method, reference, note, created_by)
  values (v_id, 'reimbursement', 'posted', v_worker, v_site, v_amount, v_date,
    coalesce((p->>'payment_method')::public.payment_method, 'cash'), nullif(btrim(p->>'reference'), ''), nullif(btrim(p->>'note'), ''), v_uid);
  insert into public.ledger_postings (record_id, account, source_kind, worker_id, site_id, amount_paise, business_date)
  values (v_id, 'reimbursement_owed', 'reimbursement', v_worker, v_site, -v_amount, v_date);
  perform private.attach(v_id, p->'attachments');
  insert into public.review_events (record_id, action, actor) values (v_id, 'posted', v_uid);
  return jsonb_build_object('id', v_id, 'status', 'posted', 'duplicate', false);
end $$;

-- ================================================================ owner: reversal (linked, auditable correction)
create or replace function public.reverse_record(p_id uuid, p_original uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_owner();
  o public.records;
  v_dup jsonb;
  v_held_delta bigint;
  v_owed_delta bigint;
begin
  v_dup := private.existing(p_id);
  if v_dup is not null then return v_dup; end if;
  if p_reason is null or char_length(btrim(p_reason)) = 0 then perform private.fail('reason_required'); end if;

  select * into o from public.records where id = p_original;
  if not found then perform private.fail('not_found'); end if;
  if o.kind = 'reversal' then perform private.fail('forbidden'); end if;
  if not ((o.kind = 'worker_expense' and o.status = 'approved') or (o.kind <> 'worker_expense' and o.status = 'posted')) then
    perform private.fail('not_effective');
  end if;
  if o.worker_id is not null then perform private.lock_wallet(o.worker_id, o.site_id); end if;
  perform 1 from public.records where id = p_original for update;
  if exists (select 1 from public.records x where x.reversal_of = p_original) then perform private.fail('already_reversed'); end if;

  -- balances after the reversal must stay non-negative
  if o.worker_id is not null then
    select coalesce(sum(case when account = 'advance_held' then -amount_paise end), 0),
           coalesce(sum(case when account = 'reimbursement_owed' then -amount_paise end), 0)
      into v_held_delta, v_owed_delta
      from public.ledger_postings where record_id = p_original;
    if private.wallet(o.worker_id, o.site_id, 'advance_held') + v_held_delta < 0
       or private.wallet(o.worker_id, o.site_id, 'reimbursement_owed') + v_owed_delta < 0 then
      perform private.fail('reversal_negative');
    end if;
  end if;

  insert into public.records (id, kind, status, worker_id, site_id, category_id, amount_paise, business_date, payment_method, note, reversal_of, created_by)
  values (p_id, 'reversal', 'posted', o.worker_id, o.site_id, o.category_id, o.amount_paise, o.business_date, o.payment_method,
    btrim(p_reason), p_original, v_uid);
  -- reversal postings keep the original business date so period and site totals are reported net of corrections
  insert into public.ledger_postings (record_id, account, source_kind, is_reversal, worker_id, site_id, category_id, amount_paise, business_date)
  select p_id, l.account, l.source_kind, true, l.worker_id, l.site_id, l.category_id, -l.amount_paise, l.business_date
  from public.ledger_postings l where l.record_id = p_original;
  insert into public.review_events (record_id, action, actor, reason) values (p_original, 'reversed', v_uid, btrim(p_reason));
  insert into public.review_events (record_id, action, actor, reason) values (p_id, 'posted', v_uid, btrim(p_reason));
  return jsonb_build_object('id', p_id, 'status', 'posted', 'duplicate', false);
end $$;

-- ================================================================ duplicate detection (warn only)
-- Owner: reference / image matches across the company. Worker: only their own uploads, never others' data.
create or replace function public.check_duplicates(p_reference text default null, p_hashes text[] default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean := private.is_owner();
  v_refs jsonb := '[]'::jsonb;
  v_imgs jsonb := '[]'::jsonb;
begin
  if not private.is_active_user() then perform private.fail('forbidden'); end if;
  if v_owner and p_reference is not null and char_length(btrim(p_reference)) >= 6 then
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'amount_paise', r.amount_paise, 'business_date', r.business_date)), '[]'::jsonb)
      into v_refs
      from public.records r
     where lower(r.reference) = lower(btrim(p_reference)) and r.kind in ('advance', 'owner_expense', 'advance_return', 'reimbursement')
       and not exists (select 1 from public.records x where x.reversal_of = r.id);
  end if;
  if p_hashes is not null and array_length(p_hashes, 1) > 0 then
    select coalesce(jsonb_agg(distinct jsonb_build_object('id', a.record_id, 'business_date', r.business_date)), '[]'::jsonb)
      into v_imgs
      from public.attachments a join public.records r on r.id = a.record_id
     where a.sha256 = any (select lower(h) from unnest(p_hashes) h)
       and (v_owner or a.uploaded_by = auth.uid())
       and r.status not in ('rejected', 'superseded');
  end if;
  return jsonb_build_object('references', v_refs, 'images', v_imgs);
end $$;

-- ================================================================ sites, assignments, categories, language
create or replace function public.save_site(p_id uuid, p_name text, p_location text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_owner();
begin
  if p_name is null or char_length(btrim(p_name)) = 0 then perform private.fail('required'); end if;
  insert into public.sites (id, name, location, created_by) values (p_id, btrim(p_name), nullif(btrim(p_location), ''), v_uid)
  on conflict (id) do update set name = excluded.name, location = excluded.location;
  perform private.audit('site.save', 'site', p_id::text, jsonb_build_object('name', btrim(p_name)));
  return p_id;
end $$;

create or replace function public.set_site_archived(p_id uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner();
  update public.sites set archived_at = case when p_archived then coalesce(archived_at, now()) else null end where id = p_id;
  if not found then perform private.fail('not_found'); end if;
  perform private.audit(case when p_archived then 'site.archive' else 'site.unarchive' end, 'site', p_id::text);
end $$;

create or replace function public.assign_worker(p_worker uuid, p_site uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_owner();
begin
  perform private.require_active_site(p_site);
  if not exists (select 1 from public.profiles w where w.id = p_worker and w.role = 'worker') then perform private.fail('not_found'); end if;
  insert into public.site_assignments (worker_id, site_id, assigned_by) values (p_worker, p_site, v_uid)
  on conflict (worker_id, site_id) where ended_at is null do nothing;
  perform private.audit('assignment.add', 'worker', p_worker::text, jsonb_build_object('site', p_site));
end $$;

create or replace function public.unassign_worker(p_worker uuid, p_site uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_owner();
begin
  update public.site_assignments set ended_at = now(), ended_by = v_uid
   where worker_id = p_worker and site_id = p_site and ended_at is null;
  perform private.audit('assignment.end', 'worker', p_worker::text, jsonb_build_object('site', p_site));
end $$;

create or replace function public.add_category(p_name_en text, p_name_hi text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_owner(); v_id text;
begin
  if p_name_en is null or char_length(btrim(p_name_en)) = 0 or char_length(btrim(p_name_en)) > 40 then perform private.fail('required'); end if;
  v_id := 'c_' || substr(md5(lower(btrim(p_name_en)) || clock_timestamp()::text), 1, 10);
  insert into public.categories (id, name_en, name_hi, icon, is_system, sort, created_by)
  values (v_id, btrim(p_name_en), nullif(btrim(p_name_hi), ''), 'tag-outline', false, 50, v_uid);
  perform private.audit('category.add', 'category', v_id);
  return v_id;
end $$;

create or replace function public.set_my_language(p_language text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_language not in ('hi', 'en') then perform private.fail('invalid_input'); end if;
  update public.profiles set language = p_language where id = auth.uid();
end $$;

-- ================================================================ grants
revoke all on function public.submit_expense(jsonb), public.review_expense(uuid, boolean, text), public.record_advance(jsonb),
  public.record_owner_expense(jsonb), public.record_return(jsonb), public.record_reimbursement(jsonb),
  public.reverse_record(uuid, uuid, text), public.check_duplicates(text, text[]), public.save_site(uuid, text, text),
  public.set_site_archived(uuid, boolean), public.assign_worker(uuid, uuid), public.unassign_worker(uuid, uuid),
  public.add_category(text, text), public.set_my_language(text) from public, anon;
grant execute on function public.submit_expense(jsonb), public.review_expense(uuid, boolean, text), public.record_advance(jsonb),
  public.record_owner_expense(jsonb), public.record_return(jsonb), public.record_reimbursement(jsonb),
  public.reverse_record(uuid, uuid, text), public.check_duplicates(text, text[]), public.save_site(uuid, text, text),
  public.set_site_archived(uuid, boolean), public.assign_worker(uuid, uuid), public.unassign_worker(uuid, uuid),
  public.add_category(text, text), public.set_my_language(text) to authenticated;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

-- ===== 20261216000004_reporting.sql =====
-- Read models for lists, dashboards and reports. All are SECURITY INVOKER so RLS applies:
-- the owner sees company data, a worker sees only their own postings and records.
-- Dashboard, records list and exported reports all read these same functions.

create or replace view public.record_list with (security_invoker = true) as
select
  r.id, r.kind, r.status, r.worker_id, r.site_id, r.category_id, r.amount_paise, r.advance_paise, r.personal_paise,
  r.business_date, r.payment_method, r.reference, r.note, r.no_bill, r.ocr_status, r.reversal_of, r.supersedes,
  r.created_by, r.created_at, r.reviewed_at, r.review_reason,
  w.full_name as worker_name,
  s.name as site_name,
  c.name_en as category_name_en,
  c.name_hi as category_name_hi,
  c.icon as category_icon,
  o.kind as reversed_kind,
  (select count(*) from public.attachments a where a.record_id = r.id)::int as attachment_count,
  exists (select 1 from public.records x where x.reversal_of = r.id) as is_reversed,
  exists (select 1 from public.records x where x.supersedes = r.id) as is_corrected,
  ((r.kind = 'worker_expense' and r.status = 'approved') or (r.kind <> 'worker_expense' and r.status = 'posted')) as is_effective
from public.records r
left join public.profiles w on w.id = r.worker_id
join public.sites s on s.id = r.site_id
left join public.categories c on c.id = r.category_id
left join public.records o on o.id = r.reversal_of;

grant select on public.record_list to authenticated;

-- Current (all-time) balances per worker and site, plus pending claims.
create or replace function public.wallet_balances(p_worker uuid default null, p_site uuid default null)
returns table (
  worker_id uuid, site_id uuid,
  advances_received bigint, approved_spend bigint, advance_held bigint, reimbursement_owed bigint,
  pending_count bigint, pending_amount bigint, pending_advance bigint
)
language sql stable security invoker set search_path = '' as $$
  with keys as (
    select l.worker_id, l.site_id from public.ledger_postings l where l.worker_id is not null
    union
    select r.worker_id, r.site_id from public.records r where r.kind = 'worker_expense' and r.status = 'pending'
  ),
  post as (
    select l.worker_id, l.site_id,
      sum(case when l.account = 'advance_held' and l.source_kind = 'advance' then l.amount_paise else 0 end) as received,
      sum(case when l.account = 'company_expense' then l.amount_paise else 0 end) as spend,
      sum(case when l.account = 'advance_held' then l.amount_paise else 0 end) as held,
      sum(case when l.account = 'reimbursement_owed' then l.amount_paise else 0 end) as owed
    from public.ledger_postings l where l.worker_id is not null
    group by l.worker_id, l.site_id
  ),
  pend as (
    select r.worker_id, r.site_id, count(*) as cnt, sum(r.amount_paise) as amt, sum(r.advance_paise) as adv
    from public.records r where r.kind = 'worker_expense' and r.status = 'pending'
    group by r.worker_id, r.site_id
  )
  select k.worker_id, k.site_id,
    coalesce(p.received, 0)::bigint, coalesce(p.spend, 0)::bigint, coalesce(p.held, 0)::bigint, coalesce(p.owed, 0)::bigint,
    coalesce(q.cnt, 0)::bigint, coalesce(q.amt, 0)::bigint, coalesce(q.adv, 0)::bigint
  from keys k
  left join post p on p.worker_id = k.worker_id and p.site_id = k.site_id
  left join pend q on q.worker_id = k.worker_id and q.site_id = k.site_id
  where (p_worker is null or k.worker_id = p_worker) and (p_site is null or k.site_id = p_site)
$$;

-- Period flows + current balances + breakdowns. Dates are IST business dates; null = unbounded.
create or replace function public.summary(p_from date default null, p_to date default null, p_site uuid default null, p_worker uuid default null)
returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_period jsonb;
  v_bal jsonb;
  v_open bigint;
  v_close bigint;
  v_sites jsonb;
  v_cats jsonb;
  v_workers jsonb;
begin
  if not private.is_active_user() then raise exception 'forbidden' using errcode = 'P0001'; end if;

  with f as (
    select l.* from public.ledger_postings l
    where (p_from is null or l.business_date >= p_from) and (p_to is null or l.business_date <= p_to)
      and (p_site is null or l.site_id = p_site) and (p_worker is null or l.worker_id = p_worker)
  ), pend as (
    select r.* from public.records r
    where r.kind = 'worker_expense' and r.status = 'pending'
      and (p_from is null or r.business_date >= p_from) and (p_to is null or r.business_date <= p_to)
      and (p_site is null or r.site_id = p_site) and (p_worker is null or r.worker_id = p_worker)
  )
  select jsonb_build_object(
    'advances', coalesce((select sum(amount_paise) from f where account = 'advance_held' and source_kind = 'advance'), 0),
    'returns', coalesce((select -sum(amount_paise) from f where account = 'advance_held' and source_kind = 'advance_return'), 0),
    'company_expense', coalesce((select sum(amount_paise) from f where account = 'company_expense'), 0),
    'worker_expense', coalesce((select sum(amount_paise) from f where account = 'company_expense' and source_kind = 'worker_expense'), 0),
    'owner_expense', coalesce((select sum(amount_paise) from f where account = 'company_expense' and source_kind = 'owner_expense'), 0),
    'reimbursements', coalesce((select -sum(amount_paise) from f where account = 'reimbursement_owed' and source_kind = 'reimbursement'), 0),
    'pending_amount', coalesce((select sum(amount_paise) from pend), 0),
    'pending_count', (select count(*) from pend)
  ) into v_period;

  with b as (
    select l.* from public.ledger_postings l
    where (p_site is null or l.site_id = p_site) and (p_worker is null or l.worker_id = p_worker)
  ), pend as (
    select r.* from public.records r where r.kind = 'worker_expense' and r.status = 'pending'
      and (p_site is null or r.site_id = p_site) and (p_worker is null or r.worker_id = p_worker)
  )
  select jsonb_build_object(
    'advance_held', coalesce((select sum(amount_paise) from b where account = 'advance_held'), 0),
    'reimbursement_owed', coalesce((select sum(amount_paise) from b where account = 'reimbursement_owed'), 0),
    'pending_count', (select count(*) from pend),
    'pending_amount', coalesce((select sum(amount_paise) from pend), 0),
    'pending_advance', coalesce((select sum(advance_paise) from pend), 0)
  ) into v_bal;

  select coalesce(sum(amount_paise), 0) into v_open from public.ledger_postings l
   where l.account = 'advance_held' and p_from is not null and l.business_date < p_from
     and (p_site is null or l.site_id = p_site) and (p_worker is null or l.worker_id = p_worker);
  select coalesce(sum(amount_paise), 0) into v_close from public.ledger_postings l
   where l.account = 'advance_held' and (p_to is null or l.business_date <= p_to)
     and (p_site is null or l.site_id = p_site) and (p_worker is null or l.worker_id = p_worker);

  select coalesce(jsonb_agg(jsonb_build_object('site_id', x.site_id, 'name', s.name, 'company_expense', x.amt) order by x.amt desc), '[]'::jsonb)
    into v_sites
    from (select l.site_id, sum(l.amount_paise) as amt from public.ledger_postings l
          where l.account = 'company_expense'
            and (p_from is null or l.business_date >= p_from) and (p_to is null or l.business_date <= p_to)
            and (p_site is null or l.site_id = p_site) and (p_worker is null or l.worker_id = p_worker)
          group by l.site_id having sum(l.amount_paise) <> 0) x
    join public.sites s on s.id = x.site_id;

  select coalesce(jsonb_agg(jsonb_build_object('category_id', x.category_id, 'name_en', c.name_en, 'name_hi', c.name_hi, 'icon', c.icon, 'company_expense', x.amt) order by x.amt desc), '[]'::jsonb)
    into v_cats
    from (select l.category_id, sum(l.amount_paise) as amt from public.ledger_postings l
          where l.account = 'company_expense'
            and (p_from is null or l.business_date >= p_from) and (p_to is null or l.business_date <= p_to)
            and (p_site is null or l.site_id = p_site) and (p_worker is null or l.worker_id = p_worker)
          group by l.category_id having sum(l.amount_paise) <> 0) x
    left join public.categories c on c.id = x.category_id;

  select coalesce(jsonb_agg(jsonb_build_object('worker_id', x.worker_id, 'name', w.full_name, 'advance_held', x.held,
           'reimbursement_owed', x.owed) order by w.full_name), '[]'::jsonb)
    into v_workers
    from (select l.worker_id, sum(case when l.account = 'advance_held' then l.amount_paise else 0 end) as held,
                 sum(case when l.account = 'reimbursement_owed' then l.amount_paise else 0 end) as owed
          from public.ledger_postings l
          where l.worker_id is not null and (p_site is null or l.site_id = p_site) and (p_worker is null or l.worker_id = p_worker)
          group by l.worker_id) x
    join public.profiles w on w.id = x.worker_id;

  return jsonb_build_object(
    'period', v_period,
    'balances', v_bal,
    'opening_advance_held', v_open,
    'closing_advance_held', v_close,
    'by_site', v_sites,
    'by_category', v_cats,
    'by_worker', v_workers
  );
end $$;

revoke all on function public.wallet_balances(uuid, uuid), public.summary(date, date, uuid, uuid) from public, anon;
grant execute on function public.wallet_balances(uuid, uuid), public.summary(date, date, uuid, uuid) to authenticated;

-- Realtime: postgres_changes respects RLS, so each user only receives rows they can read.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.records;
  end if;
end $$;

-- ===== 20261216000005_dev.sql =====
-- Aggregates for the developer console. Callable only with the service role (from the dev-console function).
create or replace function public.dev_overview() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'server_time', now(),
    'postgres_version', current_setting('server_version'),
    'schema_version', (select max(version) from supabase_migrations.schema_migrations),
    'accounts', jsonb_build_object(
      'owners', (select count(*) from public.profiles where role = 'owner'),
      'workers_active', (select count(*) from public.profiles where role = 'worker' and active),
      'workers_inactive', (select count(*) from public.profiles where role = 'worker' and not active),
      'developers', (select count(*) from public.developers)),
    'sites', jsonb_build_object(
      'active', (select count(*) from public.sites where archived_at is null),
      'archived', (select count(*) from public.sites where archived_at is not null)),
    'records', (select coalesce(jsonb_object_agg(k, c), '{}'::jsonb) from (
      select kind::text || '.' || status::text as k, count(*) as c from public.records group by kind, status) t),
    'ledger_postings', (select count(*) from public.ledger_postings),
    'attachments', jsonb_build_object(
      'count', (select count(*) from public.attachments),
      'bytes', (select coalesce(sum(size_bytes), 0) from public.attachments)),
    'storage', jsonb_build_object(
      'objects', (select count(*) from storage.objects where bucket_id = 'proofs'),
      'orphans_older_than_24h', (select count(*) from storage.objects o where o.bucket_id = 'proofs'
          and o.created_at < now() - interval '24 hours'
          and not exists (select 1 from public.attachments a where a.storage_path = o.name))),
    'diagnostics_7d', (select count(*) from public.client_diagnostics where created_at > now() - interval '7 days'),
    'app_versions_7d', (select coalesce(jsonb_object_agg(v, c), '{}'::jsonb) from (
      select coalesce(app_version, 'unknown') as v, count(distinct user_id) as c from public.client_diagnostics
      where created_at > now() - interval '7 days' group by 1) t)
  )
$$;
revoke all on function public.dev_overview() from public, anon, authenticated;
grant execute on function public.dev_overview() to service_role;

-- ===== 20261217000006_simplified_recording.sql =====
-- Simplified recording workflow (Dec 2026): workers record expenses at any time, independent of payments.
-- No balance-based blocks: approval no longer requires an available advance, and reversals no longer
-- require non-negative balances. Ledger postings, idempotency, RLS and audit history are unchanged.
-- summary() adds worker-wise (payments / expenses / pending / reconciliation difference) and date-wise totals.

create or replace function public.review_expense(p_record uuid, p_approve boolean, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_owner();
  r public.records;
  v_avail bigint;
begin
  select * into r from public.records where id = p_record;
  if not found or r.kind <> 'worker_expense' then perform private.fail('not_found'); end if;
  perform private.lock_wallet(r.worker_id, r.site_id);
  select * into r from public.records where id = p_record for update;

  if r.status <> 'pending' then
    -- idempotent retry of the same decision
    if (p_approve and r.status = 'approved') or (not p_approve and r.status = 'rejected') then
      return jsonb_build_object('id', r.id, 'status', r.status, 'duplicate', true);
    end if;
    perform private.fail('already_reviewed');
  end if;

  if not p_approve then
    if p_reason is null or char_length(btrim(p_reason)) = 0 then perform private.fail('reason_required'); end if;
    update public.records set status = 'rejected', reviewed_by = v_uid, reviewed_at = now(), review_reason = btrim(p_reason)
    where id = r.id;
    insert into public.review_events (record_id, action, actor, reason) values (r.id, 'rejected', v_uid, btrim(p_reason));
    return jsonb_build_object('id', r.id, 'status', 'rejected', 'duplicate', false);
  end if;


  update public.records set status = 'approved', reviewed_by = v_uid, reviewed_at = now(),
    review_reason = nullif(btrim(coalesce(p_reason, '')), '')
  where id = r.id;

  insert into public.ledger_postings (record_id, account, source_kind, worker_id, site_id, category_id, amount_paise, business_date)
  values (r.id, 'company_expense', 'worker_expense', r.worker_id, r.site_id, r.category_id, r.amount_paise, r.business_date);
  if r.advance_paise > 0 then
    insert into public.ledger_postings (record_id, account, source_kind, worker_id, site_id, category_id, amount_paise, business_date)
    values (r.id, 'advance_held', 'worker_expense', r.worker_id, r.site_id, r.category_id, -r.advance_paise, r.business_date);
  end if;
  if r.personal_paise > 0 then
    insert into public.ledger_postings (record_id, account, source_kind, worker_id, site_id, category_id, amount_paise, business_date)
    values (r.id, 'reimbursement_owed', 'worker_expense', r.worker_id, r.site_id, r.category_id, r.personal_paise, r.business_date);
  end if;
  insert into public.review_events (record_id, action, actor, reason) values (r.id, 'approved', v_uid, nullif(btrim(coalesce(p_reason, '')), ''));
  return jsonb_build_object('id', r.id, 'status', 'approved', 'duplicate', false);
end $$;

create or replace function public.reverse_record(p_id uuid, p_original uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_owner();
  o public.records;
  v_dup jsonb;
  v_held_delta bigint;
  v_owed_delta bigint;
begin
  v_dup := private.existing(p_id);
  if v_dup is not null then return v_dup; end if;
  if p_reason is null or char_length(btrim(p_reason)) = 0 then perform private.fail('reason_required'); end if;

  select * into o from public.records where id = p_original;
  if not found then perform private.fail('not_found'); end if;
  if o.kind = 'reversal' then perform private.fail('forbidden'); end if;
  if not ((o.kind = 'worker_expense' and o.status = 'approved') or (o.kind <> 'worker_expense' and o.status = 'posted')) then
    perform private.fail('not_effective');
  end if;
  if o.worker_id is not null then perform private.lock_wallet(o.worker_id, o.site_id); end if;
  perform 1 from public.records where id = p_original for update;
  if exists (select 1 from public.records x where x.reversal_of = p_original) then perform private.fail('already_reversed'); end if;

  insert into public.records (id, kind, status, worker_id, site_id, category_id, amount_paise, business_date, payment_method, note, reversal_of, created_by)
  values (p_id, 'reversal', 'posted', o.worker_id, o.site_id, o.category_id, o.amount_paise, o.business_date, o.payment_method,
    btrim(p_reason), p_original, v_uid);
  -- reversal postings keep the original business date so period and site totals are reported net of corrections
  insert into public.ledger_postings (record_id, account, source_kind, is_reversal, worker_id, site_id, category_id, amount_paise, business_date)
  select p_id, l.account, l.source_kind, true, l.worker_id, l.site_id, l.category_id, -l.amount_paise, l.business_date
  from public.ledger_postings l where l.record_id = p_original;
  insert into public.review_events (record_id, action, actor, reason) values (p_original, 'reversed', v_uid, btrim(p_reason));
  insert into public.review_events (record_id, action, actor, reason) values (p_id, 'posted', v_uid, btrim(p_reason));
  return jsonb_build_object('id', p_id, 'status', 'posted', 'duplicate', false);
end $$;

create or replace function public.summary(p_from date default null, p_to date default null, p_site uuid default null, p_worker uuid default null)
returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_period jsonb;
  v_bal jsonb;
  v_open bigint;
  v_close bigint;
  v_sites jsonb;
  v_cats jsonb;
  v_workers jsonb;
  v_dates jsonb;
begin
  if not private.is_active_user() then raise exception 'forbidden' using errcode = 'P0001'; end if;

  with f as (
    select l.* from public.ledger_postings l
    where (p_from is null or l.business_date >= p_from) and (p_to is null or l.business_date <= p_to)
      and (p_site is null or l.site_id = p_site) and (p_worker is null or l.worker_id = p_worker)
  ), pend as (
    select r.* from public.records r
    where r.kind = 'worker_expense' and r.status = 'pending'
      and (p_from is null or r.business_date >= p_from) and (p_to is null or r.business_date <= p_to)
      and (p_site is null or r.site_id = p_site) and (p_worker is null or r.worker_id = p_worker)
  )
  select jsonb_build_object(
    'advances', coalesce((select sum(amount_paise) from f where account = 'advance_held' and source_kind = 'advance'), 0),
    'returns', coalesce((select -sum(amount_paise) from f where account = 'advance_held' and source_kind = 'advance_return'), 0),
    'company_expense', coalesce((select sum(amount_paise) from f where account = 'company_expense'), 0),
    'worker_expense', coalesce((select sum(amount_paise) from f where account = 'company_expense' and source_kind = 'worker_expense'), 0),
    'owner_expense', coalesce((select sum(amount_paise) from f where account = 'company_expense' and source_kind = 'owner_expense'), 0),
    'reimbursements', coalesce((select -sum(amount_paise) from f where account = 'reimbursement_owed' and source_kind = 'reimbursement'), 0),
    'pending_amount', coalesce((select sum(amount_paise) from pend), 0),
    'pending_count', (select count(*) from pend)
  ) into v_period;

  with b as (
    select l.* from public.ledger_postings l
    where (p_site is null or l.site_id = p_site) and (p_worker is null or l.worker_id = p_worker)
  ), pend as (
    select r.* from public.records r where r.kind = 'worker_expense' and r.status = 'pending'
      and (p_site is null or r.site_id = p_site) and (p_worker is null or r.worker_id = p_worker)
  )
  select jsonb_build_object(
    'advance_held', coalesce((select sum(amount_paise) from b where account = 'advance_held'), 0),
    'reimbursement_owed', coalesce((select sum(amount_paise) from b where account = 'reimbursement_owed'), 0),
    'pending_count', (select count(*) from pend),
    'pending_amount', coalesce((select sum(amount_paise) from pend), 0),
    'pending_advance', coalesce((select sum(advance_paise) from pend), 0)
  ) into v_bal;

  select coalesce(sum(amount_paise), 0) into v_open from public.ledger_postings l
   where l.account = 'advance_held' and p_from is not null and l.business_date < p_from
     and (p_site is null or l.site_id = p_site) and (p_worker is null or l.worker_id = p_worker);
  select coalesce(sum(amount_paise), 0) into v_close from public.ledger_postings l
   where l.account = 'advance_held' and (p_to is null or l.business_date <= p_to)
     and (p_site is null or l.site_id = p_site) and (p_worker is null or l.worker_id = p_worker);

  select coalesce(jsonb_agg(jsonb_build_object('site_id', x.site_id, 'name', s.name, 'company_expense', x.amt) order by x.amt desc), '[]'::jsonb)
    into v_sites
    from (select l.site_id, sum(l.amount_paise) as amt from public.ledger_postings l
          where l.account = 'company_expense'
            and (p_from is null or l.business_date >= p_from) and (p_to is null or l.business_date <= p_to)
            and (p_site is null or l.site_id = p_site) and (p_worker is null or l.worker_id = p_worker)
          group by l.site_id having sum(l.amount_paise) <> 0) x
    join public.sites s on s.id = x.site_id;

  select coalesce(jsonb_agg(jsonb_build_object('category_id', x.category_id, 'name_en', c.name_en, 'name_hi', c.name_hi, 'icon', c.icon, 'company_expense', x.amt) order by x.amt desc), '[]'::jsonb)
    into v_cats
    from (select l.category_id, sum(l.amount_paise) as amt from public.ledger_postings l
          where l.account = 'company_expense'
            and (p_from is null or l.business_date >= p_from) and (p_to is null or l.business_date <= p_to)
            and (p_site is null or l.site_id = p_site) and (p_worker is null or l.worker_id = p_worker)
          group by l.category_id having sum(l.amount_paise) <> 0) x
    left join public.categories c on c.id = x.category_id;

  -- worker-wise recorded data for the period: payments given, approved and pending expenses.
  -- "difference" is payments minus approved expenses — a reconciliation figure, not cash in hand.
  select coalesce(jsonb_agg(jsonb_build_object('worker_id', x.worker_id, 'name', w.full_name, 'payments', x.payments,
           'expenses', x.expenses, 'pending', x.pending, 'difference', x.payments - x.expenses) order by w.full_name), '[]'::jsonb)
    into v_workers
    from (select k.worker_id,
                 coalesce(sum(k.payments), 0) as payments, coalesce(sum(k.expenses), 0) as expenses, coalesce(sum(k.pending), 0) as pending
          from (
            select l.worker_id,
                   case when l.account = 'advance_held' and l.source_kind in ('advance', 'advance_return') then l.amount_paise else 0 end as payments,
                   case when l.account = 'company_expense' then l.amount_paise else 0 end as expenses,
                   0::bigint as pending
              from public.ledger_postings l
             where l.worker_id is not null
               and (p_from is null or l.business_date >= p_from) and (p_to is null or l.business_date <= p_to)
               and (p_site is null or l.site_id = p_site) and (p_worker is null or l.worker_id = p_worker)
            union all
            select r.worker_id, 0, 0, r.amount_paise
              from public.records r
             where r.kind = 'worker_expense' and r.status = 'pending'
               and (p_from is null or r.business_date >= p_from) and (p_to is null or r.business_date <= p_to)
               and (p_site is null or r.site_id = p_site) and (p_worker is null or r.worker_id = p_worker)
          ) k group by k.worker_id) x
    join public.profiles w on w.id = x.worker_id;

  select coalesce(jsonb_agg(jsonb_build_object('date', x.d, 'company_expense', x.amt) order by x.d desc), '[]'::jsonb)
    into v_dates
    from (select l.business_date as d, sum(l.amount_paise) as amt from public.ledger_postings l
          where l.account = 'company_expense'
            and (p_from is null or l.business_date >= p_from) and (p_to is null or l.business_date <= p_to)
            and (p_site is null or l.site_id = p_site) and (p_worker is null or l.worker_id = p_worker)
          group by l.business_date having sum(l.amount_paise) <> 0 order by l.business_date desc limit 62) x;

  return jsonb_build_object(
    'period', v_period,
    'balances', v_bal,
    'opening_advance_held', v_open,
    'closing_advance_held', v_close,
    'by_site', v_sites,
    'by_category', v_cats,
    'by_worker', v_workers,
    'by_date', v_dates
  );
end $$;

revoke all on function public.summary(date, date, uuid, uuid) from public, anon;
grant execute on function public.summary(date, date, uuid, uuid) to authenticated;

-- ===== 20261218000007_mobile_login.sql =====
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

-- ===== 20261218000008_api_role_grants.sql =====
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

-- ===== 20261218000009_push_notifications.sql =====
-- Web Push: device subscriptions and a de-duplication log. Both are written only by the `push` Edge Function
-- (service role); signed-in users have no direct access. RLS is on with no policies.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) between 10 and 1000 and endpoint like 'http%'),
  p256dh text not null check (char_length(p256dh) between 40 and 200),
  auth text not null check (char_length(auth) between 10 and 100),
  created_at timestamptz not null default now(),
  last_success_at timestamptz
);
create index push_subscriptions_user on public.push_subscriptions (user_id);

-- one notification per (event, record/assignment): retries and offline re-sync never notify twice
create table public.push_events (
  event text not null check (event in ('payment', 'expense_submitted', 'expense_approved', 'expense_rejected', 'assigned')),
  ref uuid not null,
  created_at timestamptz not null default now(),
  primary key (event, ref)
);

alter table public.push_subscriptions enable row level security;
alter table public.push_events enable row level security;
revoke all on public.push_subscriptions, public.push_events from anon, authenticated;
grant all on public.push_subscriptions, public.push_events to service_role;

-- ===== migration history (so `supabase db push` knows these are applied) =====
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261216000001', 'schema'),
  ('20261216000002', 'security'),
  ('20261216000003', 'rpc'),
  ('20261216000004', 'reporting'),
  ('20261216000005', 'dev'),
  ('20261217000006', 'simplified_recording'),
  ('20261218000007', 'mobile_login'),
  ('20261218000008', 'api_role_grants'),
  ('20261218000009', 'push_notifications')
on conflict (version) do nothing;

commit;
