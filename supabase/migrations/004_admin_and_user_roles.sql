-- Trending Picks — Two-Role Authorization Migration (Admin & User Only)
-- Safe, idempotent, non-destructive PostgreSQL migration.
-- Preserves all existing tables, products, categories, click_analytics, admin_activity_logs,
-- user_profiles, storage files, and the existing owner Admin account.
-- Removes the Super Admin concept: only Admin (website owner) and User (normal customers) exist.

-- 1. Drop legacy super_admin protection trigger so existing super_admin row can migrate safely to admin
drop trigger if exists trg_admin_users_keep_super_admin on public.admin_users;
drop function if exists public.prevent_last_super_admin_removal();

-- 2. Non-destructively convert any existing super_admin records to admin
update public.admin_users
set role = 'admin'
where role = 'super_admin';

update public.admin_activity_logs
set actor_role = 'admin'
where actor_role = 'super_admin';

-- 3. Tighten role CHECK constraints on admin_users and admin_activity_logs to ('admin') only
do $blk_constraints$
declare
  v_constraint record;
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

  alter table public.admin_users
    alter column role set default 'admin',
    add constraint admin_users_role_check check (role in ('admin'));

  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.admin_activity_logs'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%actor_role%'
  loop
    execute format('alter table public.admin_activity_logs drop constraint if exists %I', v_constraint.conname);
  end loop;

  alter table public.admin_activity_logs
    add constraint admin_activity_logs_actor_role_check check (actor_role in ('admin'));
end
$blk_constraints$;

-- 4. Update public.is_admin() and activity log trigger to recognize strictly role = 'admin'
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
      and au.role = 'admin'
  );
$fn_is_admin$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create or replace function public.enforce_admin_activity_log_actor()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn_log_actor$
declare
  v_uid uuid;
  v_role text;
  v_full_name text;
  v_email text;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'Authenticated administrator session required to log activity';
  end if;

  select au.role
  into v_role
  from public.admin_users au
  where au.user_id = v_uid
    and au.role = 'admin'
  limit 1;

  if v_role is null then
    raise exception 'Only the authorized Admin account can write activity logs';
  end if;

  select up.full_name, up.email
  into v_full_name, v_email
  from public.user_profiles up
  where up.user_id = v_uid
  limit 1;

  new.actor_user_id := v_uid;
  new.actor_role := 'admin';
  new.actor_name := coalesce(nullif(trim(new.actor_name), ''), nullif(trim(v_full_name), ''), nullif(trim(v_email), ''), 'Admin');
  new.actor_email := coalesce(nullif(trim(new.actor_email), ''), nullif(trim(v_email), ''), '');
  new.action := left(trim(coalesce(new.action, '')), 160);
  new.target_name := left(trim(coalesce(new.target_name, '')), 240);
  new.details := left(trim(coalesce(new.details, '')), 500);

  return new;
end;
$fn_log_actor$;

revoke all on function public.enforce_admin_activity_log_actor() from public, anon, authenticated;

-- 5. Update RLS policies to remove is_super_admin() and lock admin_users against customer/client writes
drop policy if exists "Authenticated user can view own profile" on public.user_profiles;
create policy "Authenticated user can view own profile"
  on public.user_profiles
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

revoke all on table public.admin_users from public, anon, authenticated;
grant select on table public.admin_users to authenticated;

drop policy if exists "Authenticated user can view own admin record" on public.admin_users;
drop policy if exists "Admins and super_admins can view authorized admin records" on public.admin_users;
drop policy if exists "Super admins can approve administrators" on public.admin_users;
drop policy if exists "Super admins can update administrator roles" on public.admin_users;
drop policy if exists "Super admins can revoke administrators" on public.admin_users;
drop policy if exists "Authenticated user can view own or admin records" on public.admin_users;

create policy "Authenticated user can view own or admin records"
  on public.admin_users
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- 6. Now safely remove legacy is_super_admin() helper
drop function if exists public.is_super_admin();

-- 7. Keep the Admin record protected from accidental removal or role alteration
create or replace function public.prevent_last_admin_removal()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn_keep_admin$
declare
  v_remaining integer;
begin
  if old.role = 'admin'
     and (tg_op = 'DELETE' or new.role is distinct from 'admin') then
    perform pg_advisory_xact_lock(hashtext('public.admin_users:admin_guard'));

    select count(*)
    into v_remaining
    from public.admin_users
    where role = 'admin'
      and id <> old.id;

    if v_remaining = 0 then
      if tg_op = 'DELETE' then
        raise exception 'Cannot revoke or delete the last active admin';
      else
        raise exception 'Cannot demote the last active admin';
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$fn_keep_admin$;

revoke all on function public.prevent_last_admin_removal() from public, anon, authenticated;

drop trigger if exists trg_admin_users_keep_admin on public.admin_users;
create trigger trg_admin_users_keep_admin
  before update or delete on public.admin_users
  for each row
  execute function public.prevent_last_admin_removal();

notify pgrst, 'reload schema';
