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
