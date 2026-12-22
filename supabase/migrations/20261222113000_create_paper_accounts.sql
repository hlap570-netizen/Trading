create table public.paper_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  account jsonb not null check (jsonb_typeof(account) = 'object'),
  updated_at timestamptz not null default now()
);

revoke all on public.paper_accounts from anon;
grant select, insert, update on public.paper_accounts to authenticated;

alter table public.paper_accounts enable row level security;

create policy "Users can read their own paper account"
  on public.paper_accounts
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can create their own paper account"
  on public.paper_accounts
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own paper account"
  on public.paper_accounts
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
