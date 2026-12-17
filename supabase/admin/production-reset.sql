-- RJ Power Solutions — remove ALL test/demo business data before client delivery.
-- Run ONCE in Dashboard → SQL Editor of project wxjetymazrymzzgiduvg, AFTER `node scripts/prod-cleanup.mjs`
-- (which backs everything up outside the repo and deletes the uploaded proof files through the Storage API).
--
-- Keeps: the one Owner and the Developer (accounts, passwords, MFA), the 9 system categories, schema, functions,
-- RLS, grants, storage bucket + policies, migration history, Edge Function settings.
-- Removes: workers (+ their logins), sites, assignments, payments, expenses, ledger postings, review history,
-- attachments rows, custom categories, diagnostics, audit trail of the test period, push subscriptions/events,
-- and any login that is neither the Owner nor the Developer (orphans from interrupted attempts).
-- One transaction: any error changes nothing.

begin;

do $$ begin
  if (select count(*) from public.profiles where role = 'owner') <> 1 then raise exception 'Stopped: expected exactly one Owner'; end if;
  if (select count(*) from public.developers) <> 1 then raise exception 'Stopped: expected exactly one Developer'; end if;
end $$;

create temp table keep_users on commit drop as
  select id from public.profiles where role = 'owner'
  union select user_id from public.developers;

-- the ledger is append-only by design; lift the guards only inside this transaction
alter table public.attachments disable trigger user;
alter table public.review_events disable trigger user;
alter table public.ledger_postings disable trigger user;
alter table public.audit_events disable trigger user;
alter table public.records disable trigger user;

do $$ begin -- push tables exist only once migration 09 is applied
  if to_regclass('public.push_events') is not null then delete from public.push_events; end if;
  if to_regclass('public.push_subscriptions') is not null then delete from public.push_subscriptions; end if;
end $$;
delete from public.attachments;
delete from public.review_events;
delete from public.ledger_postings;
delete from public.records;
delete from public.site_assignments;
delete from public.categories where not is_system;
delete from public.sites;
delete from public.client_diagnostics;
delete from public.audit_events;
delete from public.profiles where id not in (select id from keep_users);
delete from auth.users where id not in (select id from keep_users);

alter table public.attachments enable trigger user;
alter table public.review_events enable trigger user;
alter table public.ledger_postings enable trigger user;
alter table public.audit_events enable trigger user;
alter table public.records enable trigger user;

insert into public.audit_events (actor_kind, action, entity, details)
values ('system', 'system.production_reset', 'database', jsonb_build_object('note', 'test data removed before client delivery'));

select
  (select count(*) from public.profiles where role = 'owner') as owners,
  (select count(*) from public.developers) as developers,
  (select count(*) from public.profiles where role = 'worker') as workers,
  (select count(*) from auth.users) as logins,
  (select count(*) from public.sites) as sites,
  (select count(*) from public.site_assignments) as assignments,
  (select count(*) from public.records where kind = 'advance') as payments,
  (select count(*) from public.records where kind in ('worker_expense', 'owner_expense')) as expenses,
  (select count(*) from public.records) as all_records,
  (select count(*) from public.ledger_postings) as ledger_postings,
  (select count(*) from public.attachments) as attachments,
  (select count(*) from storage.objects where bucket_id = 'proofs') as proof_files,
  (select count(*) from public.categories) as categories;

commit;
