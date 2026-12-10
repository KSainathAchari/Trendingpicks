-- Trending Picks — Standalone Owner, Admin & User Access Setup
-- Safe, idempotent, non-destructive PostgreSQL script. Does NOT touch or drop products, categories, or click_analytics.

create extension if not exists pgcrypto;

-- 1. UPDATED_AT TIMESTAMP HELPER
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $fn_set_updated_at$
begin
  new.updated_at = now();
  return new;
end;
$fn_set_updated_at$;

-- 2. ADMIN_USERS TABLE (Owner + Owner-approved Admins; never stores passwords)
create table if not exists public.admin_users (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  role text not null default 'admin' check (role in ('owner', 'admin')),
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_users_user_id
  on public.admin_users (user_id);

-- 3. USER_PROFILES TABLE (stores registered customer/visitor profile details; never stores mutable roles)
create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_profiles_email
  on public.user_profiles (email);

drop trigger if exists trg_user_profiles_set_updated_at on public.user_profiles;
create trigger trg_user_profiles_set_updated_at
  before update on public.user_profiles
  for each row
  execute function public.set_updated_at();

-- 4. ADMIN_REQUESTS TABLE
create table if not exists public.admin_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  requester_name text not null default '',
  requester_email text not null default '',
  request_note text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decision_note text not null default '',
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  notification_read boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_admin_requests_one_pending_per_user
  on public.admin_requests (user_id)
  where status = 'pending';

drop trigger if exists trg_admin_requests_set_updated_at on public.admin_requests;
create trigger trg_admin_requests_set_updated_at
  before update on public.admin_requests
  for each row
  execute function public.set_updated_at();

-- Non-destructive role upgrade for existing installations
drop trigger if exists trg_admin_users_keep_super_admin on public.admin_users;
drop function if exists public.prevent_last_super_admin_removal();
drop trigger if exists trg_admin_users_keep_admin on public.admin_users;
drop function if exists public.prevent_last_admin_removal();
drop trigger if exists trg_admin_users_protect_owner on public.admin_users;

do $blk_admin_only_role_check$
declare
  v_constraint record;
  v_owner_id uuid;
begin
  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.admin_users'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.admin_users drop constraint if exists %I', v_constraint.conname);
  end loop;

  select au.id into v_owner_id from public.admin_users au where au.role = 'owner' limit 1;
  if v_owner_id is null then
    select au.id into v_owner_id
    from public.admin_users au
    join auth.users u on u.id = au.user_id
    where lower(coalesce(u.email, '')) = lower('acharikvsainath@gmail.com')
    order by au.created_at asc
    limit 1;
  end if;
  if v_owner_id is null then
    select au.id into v_owner_id from public.admin_users au order by au.created_at asc limit 1;
  end if;
  if v_owner_id is not null then
    update public.admin_users set role = 'owner' where id = v_owner_id and role <> 'owner';
  end if;
  update public.admin_users set role = 'admin' where role = 'super_admin' and (v_owner_id is null or id <> v_owner_id);

  alter table public.admin_users
    alter column role set default 'admin',
    add constraint admin_users_role_check check (role in ('owner', 'admin'));
end
$blk_admin_only_role_check$;

create unique index if not exists idx_admin_users_single_owner
  on public.admin_users ((true))
  where role = 'owner';

-- Sync newly registered Supabase Auth users into user_profiles (never grants admin privileges)
create or replace function public.handle_auth_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn_sync_profile$
declare
  v_full_name text;
  v_email text;
begin
  v_full_name := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), '');
  v_email := coalesce(new.email, '');

  insert into public.user_profiles (user_id, full_name, email)
  values (new.id, v_full_name, v_email)
  on conflict (user_id) do update
    set full_name = case
          when excluded.full_name <> '' then excluded.full_name
          else public.user_profiles.full_name
        end,
        email = case
          when excluded.email <> '' then excluded.email
          else public.user_profiles.email
        end
    where (excluded.full_name <> '' and public.user_profiles.full_name is distinct from excluded.full_name)
       or (excluded.email <> '' and public.user_profiles.email is distinct from excluded.email);

  return new;
end;
$fn_sync_profile$;

revoke all on function public.handle_auth_user_profile() from public, anon, authenticated;

do $blk_auth_trigger$
begin
  drop trigger if exists trg_auth_users_sync_profile on auth.users;
  create trigger trg_auth_users_sync_profile
    after insert or update on auth.users
    for each row
    execute function public.handle_auth_user_profile();
exception
  when insufficient_privilege then
    null;
end
$blk_auth_trigger$;

insert into public.user_profiles (user_id, full_name, email)
select
  u.id,
  coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), ''),
  coalesce(u.email, '')
from auth.users u
on conflict (user_id) do nothing;

-- 5. OWNER & ADMIN ROLE CHECK HELPERS
create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $fn_is_owner$
  select exists (
    select 1
    from public.admin_users au
    where au.user_id = auth.uid()
      and au.role = 'owner'
  );
$fn_is_owner$;

revoke all on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $fn_is_admin$
  select exists (
    select 1
    from public.admin_users au
    where au.user_id = auth.uid()
      and au.role in ('owner', 'admin')
  );
$fn_is_admin$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 6. DATABASE-LEVEL OWNER PROTECTION TRIGGER
create or replace function public.protect_owner_admin_record()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn_protect_owner$
declare
  v_existing_owner_id uuid;
begin
  if tg_op = 'DELETE' then
    if old.role = 'owner' then
      raise exception 'Website Owner privileges are permanent and cannot be deleted or revoked';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' and old.role = 'owner' then
    if new.role is distinct from 'owner' or new.user_id is distinct from old.user_id then
      raise exception 'Website Owner privileges cannot be downgraded, modified, or transferred';
    end if;
    return new;
  end if;

  if new.role = 'owner' then
    select au.id
    into v_existing_owner_id
    from public.admin_users au
    where au.role = 'owner'
      and au.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
    limit 1;

    if v_existing_owner_id is not null then
      raise exception 'Only one permanent Website Owner can exist; Owner privilege escalation is prohibited';
    end if;
  end if;

  return new;
end;
$fn_protect_owner$;

revoke all on function public.protect_owner_admin_record() from public, anon, authenticated;

create trigger trg_admin_users_protect_owner
  before insert or update or delete on public.admin_users
  for each row
  execute function public.protect_owner_admin_record();

-- 7. ROW LEVEL SECURITY (RLS) & TABLE PRIVILEGES
alter table public.user_profiles enable row level security;
alter table public.admin_users enable row level security;
alter table public.admin_requests enable row level security;

revoke all on table public.user_profiles from public, anon;
grant select, insert, update on table public.user_profiles to authenticated;

drop policy if exists "Authenticated user can view own profile" on public.user_profiles;
drop policy if exists "User can view own profile and Owner views all" on public.user_profiles;
create policy "User can view own profile and Owner views all"
  on public.user_profiles
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_owner());

drop policy if exists "Authenticated user can insert own profile" on public.user_profiles;
create policy "Authenticated user can insert own profile"
  on public.user_profiles
  for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Authenticated user can update own profile" on public.user_profiles;
create policy "Authenticated user can update own profile"
  on public.user_profiles
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on table public.admin_users from public, anon, authenticated;
grant select on table public.admin_users to authenticated;

drop policy if exists "Authenticated user can view own admin record" on public.admin_users;
drop policy if exists "Admins and super_admins can view authorized admin records" on public.admin_users;
drop policy if exists "Super admins can approve administrators" on public.admin_users;
drop policy if exists "Super admins can update administrator roles" on public.admin_users;
drop policy if exists "Super admins can revoke administrators" on public.admin_users;
drop policy if exists "Authenticated user can view own or admin records" on public.admin_users;
drop policy if exists "User can view own admin record and Owner views all" on public.admin_users;

create policy "User can view own admin record and Owner views all"
  on public.admin_users
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_owner());

revoke all on table public.admin_requests from public, anon, authenticated;
grant select on table public.admin_requests to authenticated;

drop policy if exists "Requester can view own admin requests" on public.admin_requests;
create policy "Requester can view own admin requests"
  on public.admin_requests
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Owner can view all admin requests" on public.admin_requests;
create policy "Owner can view all admin requests"
  on public.admin_requests
  for select
  to authenticated
  using (public.is_owner());

drop function if exists public.is_super_admin();
