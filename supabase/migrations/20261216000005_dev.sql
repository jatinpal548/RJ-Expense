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
