-- SplitSmart · Hour 6 — groups + membership + multi-tenant Row-Level Security
--
-- HOW TO RUN THIS (after you've already run schema.sql in Hour 5):
--   1. Supabase → left sidebar → SQL Editor → + New query
--   2. Paste everything in this file → Run (Cmd/Ctrl + Enter)
--   3. You should see "Success. No rows returned."
--
-- Safe to run more than once.

-- a GROUP is one "tenant" (Goa Trip, Flat 304, ...). join_code lets friends join.
create table if not exists groups (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  join_code  text not null unique default upper(substr(md5(random()::text), 1, 6)),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- who belongs to which group
create table if not exists group_members (
  group_id  uuid not null references groups(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create or replace function public.create_group(group_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_group_id uuid;
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Sign in is required to create a group';
  end if;
  if nullif(btrim(group_name), '') is null then
    raise exception 'Group name is required';
  end if;

  insert into public.groups (name, created_by)
  values (btrim(group_name), current_user_id)
  returning id into new_group_id;

  insert into public.group_members (group_id, user_id)
  values (new_group_id, current_user_id);

  return new_group_id;
end;
$$;
revoke all on function public.create_group(text) from public, anon;
grant execute on function public.create_group(text) to authenticated;

create or replace function public.remove_group_member(p_group_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  group_creator uuid;
begin
  if current_user_id is null then
    raise exception 'Sign in is required to remove a group member';
  end if;

  select created_by into group_creator
  from public.groups
  where id = p_group_id;

  if group_creator is distinct from current_user_id then
    raise exception 'Only the group admin can remove members';
  end if;
  if p_user_id = group_creator then
    raise exception 'The group admin cannot be removed';
  end if;

  delete from public.group_members
  where group_id = p_group_id and user_id = p_user_id;

  if not found then
    raise exception 'Group member not found';
  end if;
end;
$$;
revoke all on function public.remove_group_member(uuid, uuid) from public, anon;
grant execute on function public.remove_group_member(uuid, uuid) to authenticated;

create or replace function public.delete_group(p_group_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  group_creator uuid;
begin
  if current_user_id is null then
    raise exception 'Sign in is required to delete a group';
  end if;

  select created_by into group_creator
  from public.groups
  where id = p_group_id;

  if group_creator is distinct from current_user_id then
    raise exception 'Only the group admin can delete this group';
  end if;

  delete from public.groups where id = p_group_id;
end;
$$;
revoke all on function public.delete_group(uuid) from public, anon;
grant execute on function public.delete_group(uuid) to authenticated;

-- every expense now belongs to a group
alter table expenses add column if not exists group_id uuid references groups(id) on delete cascade;

-- helper: "is the logged-in person a member of this group?"
-- SECURITY DEFINER lets it check membership WITHOUT tripping RLS recursion.
create or replace function is_group_member(gid uuid)
returns boolean language sql security definer stable
set search_path = public as $$
  select exists (select 1 from group_members
                 where group_id = gid and user_id = auth.uid());
$$;

create or replace function public.can_read_group_profile(profile_user_id uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members viewer
    join public.group_members subject on subject.group_id = viewer.group_id
    where viewer.user_id = auth.uid()
      and subject.user_id = profile_user_id
  );
$$;
revoke all on function public.can_read_group_profile(uuid) from public;
grant execute on function public.can_read_group_profile(uuid) to authenticated;

-- join a group by its code (runs as owner, so it can find the group)
create or replace function public.join_group(code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  gid uuid;
  current_user_id uuid := auth.uid();
  normalized_code text := upper(btrim(code));
begin
  if current_user_id is null then
    raise exception 'Sign in is required to join a group';
  end if;
  if nullif(normalized_code, '') is null then
    raise exception 'A group invite code is required';
  end if;

  select id into gid
  from public.groups
  where join_code = normalized_code;

  if gid is null then
    raise exception 'No group with that code';
  end if;

  insert into public.group_members (group_id, user_id)
  values (gid, current_user_id)
    on conflict do nothing;
  return gid;
end;
$$;
revoke all on function public.join_group(text) from public, anon;
grant execute on function public.join_group(text) to authenticated;

-- turn on Row-Level Security, then the rules (safe to re-run)
alter table groups        enable row level security;
alter table group_members enable row level security;
alter table expenses      enable row level security;
alter table public.profiles enable row level security;

drop policy if exists "see my groups"         on groups;
drop policy if exists "create groups"         on groups;
drop policy if exists "see my memberships"    on group_members;
drop policy if exists "join groups"           on group_members;
drop policy if exists "see my group profiles" on public.profiles;
drop policy if exists "see group expenses"    on expenses;
drop policy if exists "add group expenses"    on expenses;
drop policy if exists "update group expenses" on expenses;
drop policy if exists "delete group expenses" on expenses;
drop policy if exists "read own expenses"     on expenses;
drop policy if exists "insert own expenses"   on expenses;
drop policy if exists "update own expenses"   on expenses;
drop policy if exists "delete own expenses"   on expenses;

create policy "see my groups"      on groups for select using (is_group_member(id));
create policy "create groups"      on groups for insert with check (auth.uid() = created_by);

create policy "see my memberships" on group_members for select using (is_group_member(group_id));
create policy "join groups"        on group_members for insert with check (user_id = auth.uid());

create policy "see my group profiles" on public.profiles
  for select using (public.can_read_group_profile(id));

create policy "see group expenses"    on expenses for select using (is_group_member(group_id));
create policy "add group expenses"    on expenses for insert
  with check (auth.uid() = user_id and auth.uid() = created_by and is_group_member(group_id));
create policy "update group expenses" on expenses for update
  using (auth.uid() = user_id and is_group_member(group_id))
  with check (auth.uid() = user_id and auth.uid() = created_by and is_group_member(group_id));
create policy "delete group expenses" on expenses for delete
  using (auth.uid() = user_id and is_group_member(group_id));
