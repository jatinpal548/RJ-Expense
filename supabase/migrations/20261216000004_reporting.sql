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
