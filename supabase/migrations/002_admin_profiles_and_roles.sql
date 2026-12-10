-- Trending Picks — Additive Multi-Admin Profiles, Super Admin Role Management & Safeguards
-- Safe, idempotent, non-destructive PostgreSQL migration.
-- Run AFTER 001_initial_schema.sql. Does NOT drop or overwrite any existing tables or data.

-- 1. USER PROFILES TABLE (stores registered user profile details; never stores roles)
create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_profiles_email
  on public.user_profiles (email);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_user_profiles_set_updated_at on public.user_profiles;
create trigger trg_user_profiles_set_updated_at
  before update on public.user_profiles
  for each row
  execute function public.set_updated_at();

alter table public.user_profiles enable row level security;

-- Automatically sync newly registered Supabase Auth users into public.user_profiles (never assigns admin role)
create or replace function public.handle_auth_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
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
$$;

revoke all on function public.handle_auth_user_profile() from public, anon, authenticated;

do $$
begin
  drop trigger if exists trg_auth_users_sync_profile on auth.users;
  create trigger trg_auth_users_sync_profile
    after insert or update on auth.users
    for each row
    execute function public.handle_auth_user_profile();
exception
  when insufficient_privilege then
    null;
end $$;

-- Backfill existing auth.users into user_profiles non-destructively
insert into public.user_profiles (user_id, full_name, email)
select
  u.id,
  coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), ''),
  coalesce(u.email, '')
from auth.users u
on conflict (user_id) do nothing;

-- 2. SUPER ADMIN ROLE CHECK HELPER
create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users au
    where au.user_id = auth.uid()
      and au.role = 'super_admin'
  );
$$;

revoke all on function public.is_super_admin() from public, anon;
grant execute on function public.is_super_admin() to authenticated;

-- 3. KEEP AT LEAST ONE ACTIVE SUPER_ADMIN AT ALL TIMES (concurrency-safe database safeguard)
create or replace function public.prevent_last_super_admin_removal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_remaining integer;
begin
  if old.role = 'super_admin'
     and (tg_op = 'DELETE' or new.role is distinct from 'super_admin') then
    -- Serialize concurrent DELETE/UPDATE mutations on super_admin records without table-lock deadlocks
    perform pg_advisory_xact_lock(hashtext('public.admin_users:super_admin_guard'));

    select count(*)
    into v_remaining
    from public.admin_users
    where role = 'super_admin'
      and id <> old.id;

    if v_remaining = 0 then
      if tg_op = 'DELETE' then
        raise exception 'Cannot revoke or delete the last active super_admin';
      else
        raise exception 'Cannot demote the last active super_admin';
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.prevent_last_super_admin_removal() from public, anon, authenticated;

drop trigger if exists trg_admin_users_keep_super_admin on public.admin_users;
create trigger trg_admin_users_keep_super_admin
  before update or delete on public.admin_users
  for each row
  execute function public.prevent_last_super_admin_removal();

-- 4. RLS POLICIES & TABLE PRIVILEGES FOR USER_PROFILES
revoke all on table public.user_profiles from public, anon;
grant select, insert, update on table public.user_profiles to authenticated;

drop policy if exists "Authenticated user can view own profile" on public.user_profiles;
create policy "Authenticated user can view own profile"
  on public.user_profiles
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_super_admin());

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

-- 5. RLS POLICIES & TABLE PRIVILEGES FOR ADMIN_USERS (only super_admin can view all, approve, assign roles, or revoke)
revoke all on table public.admin_users from public, anon;
grant select, insert, update, delete on table public.admin_users to authenticated;

drop policy if exists "Authenticated user can view own admin record" on public.admin_users;
drop policy if exists "Admins and super_admins can view authorized admin records" on public.admin_users;
create policy "Admins and super_admins can view authorized admin records"
  on public.admin_users
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_super_admin());

drop policy if exists "Super admins can approve administrators" on public.admin_users;
create policy "Super admins can approve administrators"
  on public.admin_users
  for insert
  to authenticated
  with check (public.is_super_admin());

drop policy if exists "Super admins can update administrator roles" on public.admin_users;
create policy "Super admins can update administrator roles"
  on public.admin_users
  for update
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists "Super admins can revoke administrators" on public.admin_users;
create policy "Super admins can revoke administrators"
  on public.admin_users
  for delete
  to authenticated
  using (public.is_super_admin());
