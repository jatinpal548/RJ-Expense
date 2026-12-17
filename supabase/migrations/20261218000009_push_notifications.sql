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
