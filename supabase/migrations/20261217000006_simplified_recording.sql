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
