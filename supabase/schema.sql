-- SplitSmart · Hour 5 — database schema
--
-- HOW TO RUN THIS:
--   1. Open your Supabase project → left sidebar → SQL Editor → + New query
--   2. Copy everything in this file, paste it in
--   3. Click Run (or Cmd/Ctrl + Enter). You should see "Success. No rows returned."
--   4. Left sidebar → Table Editor → you'll see the "profiles" and "expenses" tables.
--
-- Safe to run more than once.

create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  full_name     text not null,
  mobile_number text,
  created_at    timestamptz not null default now()
);

alter table public.profiles
  drop constraint if exists profiles_full_name_check;
alter table public.profiles
  add constraint profiles_full_name_check
  check (full_name ~ '^[[:alpha:]]+( [[:alpha:]]+)*$') not valid;

alter table public.profiles
  drop constraint if exists profiles_mobile_number_check;
alter table public.profiles alter column mobile_number drop not null;
alter table public.profiles
  add constraint profiles_mobile_number_check
  check (
    mobile_number is null
    or (
      length(mobile_number) = 13
      and left(mobile_number, 3) = '+91'
      and substring(mobile_number from 4) !~ '[^0-9]'
    )
  ) not valid;

create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, mobile_number)
  values (
    new.id,
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'mobile_number'
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.handle_new_user_profile();

insert into public.profiles (id, full_name, mobile_number)
select
  users.id,
  users.raw_user_meta_data ->> 'full_name',
  case
    when length(users.raw_user_meta_data ->> 'mobile_number') = 13
      and left(users.raw_user_meta_data ->> 'mobile_number', 3) = '+91'
      and substring(users.raw_user_meta_data ->> 'mobile_number' from 4) !~ '[^0-9]'
    then users.raw_user_meta_data ->> 'mobile_number'
    else null
  end
from auth.users as users
where users.raw_user_meta_data ->> 'full_name' ~ '^[[:alpha:]]+( [[:alpha:]]+)*$'
on conflict (id) do nothing;

alter table public.profiles enable row level security;
drop policy if exists "read own profile" on public.profiles;
create policy "read own profile"
  on public.profiles for select using (auth.uid() = id);

revoke all on table public.profiles from anon, authenticated;
grant select (id, full_name) on table public.profiles to authenticated;

create table if not exists expenses (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  name       text not null,
  emoji      text default '🧾',
  paid_by    text not null,
  amount     numeric not null,
  category   text not null default 'Other',
  split_member_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

alter table public.expenses
  add column if not exists category text not null default 'Other';
update public.expenses
set category = 'Other'
where category is null
   or category not in ('Travel', 'Food', 'Entertainment', 'Stationery', 'Other');
alter table public.expenses alter column category set default 'Other';
alter table public.expenses alter column category set not null;

alter table public.expenses
  add column if not exists split_member_ids uuid[] not null default '{}';
update public.expenses set split_member_ids = '{}' where split_member_ids is null;
alter table public.expenses alter column split_member_ids set default '{}';
alter table public.expenses alter column split_member_ids set not null;

alter table public.expenses
  add column if not exists created_by uuid references auth.users(id) on delete cascade;
update public.expenses set created_by = user_id where created_by is null;
alter table public.expenses alter column created_by set not null;

alter table public.expenses alter column amount drop default;
alter table public.expenses
  drop constraint if exists expenses_amount_check;
alter table public.expenses
  add constraint expenses_amount_check
  check (amount > 0 and amount < 'Infinity'::numeric and amount = round(amount, 2)) not valid;

-- Row-Level Security: each person can only see & change their OWN expenses.
-- This is the one rule that makes a shared database safe for many users.
alter table expenses enable row level security;

-- Re-running? Drop old copies of the policies first so this stays idempotent.
drop policy if exists "read own expenses"   on expenses;
drop policy if exists "insert own expenses" on expenses;
drop policy if exists "update own expenses" on expenses;
drop policy if exists "delete own expenses" on expenses;

create policy "read own expenses"   on expenses for select using (auth.uid() = user_id);
create policy "insert own expenses" on expenses for insert
  with check (auth.uid() = user_id and auth.uid() = created_by);
create policy "update own expenses" on expenses for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and auth.uid() = created_by);
create policy "delete own expenses" on expenses for delete using (auth.uid() = user_id);
