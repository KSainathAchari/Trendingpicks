-- Trending Picks — Owner-Controlled Admin Approval System Migration
-- Safe, idempotent, non-destructive PostgreSQL migration (Run AFTER 001–004).
-- Preserves all existing tables, products, categories, click_analytics, admin_activity_logs,
-- user_profiles, storage files, and promotes the existing website owner account to permanent 'owner'.
--
-- Role Structure:
--   owner : Permanent website owner. Only role allowed to approve/reject admin_requests,
--           promote Users to Admin, or revoke Admin access. Protected at DB trigger & index level.
--   admin : Approved administrator. Can manage catalog, carousel, affiliate links, and analytics,
--           but cannot approve requests, promote/revoke users, or modify Owner privileges.
--   user  : Normal customers / registered visitors (not in admin_users). Storefront access only;
--           can submit an Admin access request and view their decision status.

-- ============================================================================
-- 1. DROP LEGACY LAST-ADMIN TRIGGERS & ROLE CONSTRAINTS BEFORE ROLE MIGRATION
-- ============================================================================

drop trigger if exists trg_admin_users_keep_super_admin on public.admin_users;
drop function if exists public.prevent_last_super_admin_removal();
drop trigger if exists trg_admin_users_keep_admin on public.admin_users;
drop function if exists public.prevent_last_admin_removal();
drop trigger if exists trg_admin_users_protect_owner on public.admin_users;

do $blk_drop_role_checks$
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

  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.admin_activity_logs'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%actor_role%'
  loop
    execute format('alter table public.admin_activity_logs drop constraint if exists %I', v_constraint.conname);
  end loop;
end
$blk_drop_role_checks$;

-- ============================================================================
-- 2. NON-DESTRUCTIVELY PROMOTE EXISTING VERIFIED OWNER ACCOUNT TO 'owner'
-- ============================================================================

do $blk_promote_owner$
declare
  v_owner_id uuid;
begin
  select au.id
  into v_owner_id
  from public.admin_users au
  where au.role = 'owner'
  limit 1;

  if v_owner_id is null then
    select au.id
    into v_owner_id
    from public.admin_users au
    join auth.users u on u.id = au.user_id
    where lower(coalesce(u.email, '')) = lower('acharikvsainath@gmail.com')
    order by au.created_at asc
    limit 1;
  end if;

  if v_owner_id is null then
    select au.id
    into v_owner_id
    from public.admin_users au
    order by au.created_at asc
    limit 1;
  end if;

  if v_owner_id is not null then
    update public.admin_users
    set role = 'owner'
    where id = v_owner_id
      and role <> 'owner';
  end if;

  update public.admin_users
  set role = 'admin'
  where role = 'super_admin'
    and (v_owner_id is null or id <> v_owner_id);

  update public.admin_activity_logs
  set actor_role = 'owner'
  where actor_role = 'super_admin';
end
$blk_promote_owner$;

alter table public.admin_users
  alter column role set default 'admin',
  add constraint admin_users_role_check check (role in ('owner', 'admin'));

alter table public.admin_activity_logs
  add constraint admin_activity_logs_actor_role_check check (actor_role in ('owner', 'admin'));

create unique index if not exists idx_admin_users_single_owner
  on public.admin_users ((true))
  where role = 'owner';

-- ============================================================================
-- 3. DATABASE-LEVEL OWNER PROTECTION & ROLE HELPER FUNCTIONS
-- ============================================================================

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
    and au.role in ('owner', 'admin')
  limit 1;

  if v_role is null then
    raise exception 'Only the Owner or an approved Admin can write activity logs';
  end if;

  select up.full_name, up.email
  into v_full_name, v_email
  from public.user_profiles up
  where up.user_id = v_uid
  limit 1;

  new.actor_user_id := v_uid;
  new.actor_role := v_role;
  new.actor_name := coalesce(nullif(trim(new.actor_name), ''), nullif(trim(v_full_name), ''), nullif(trim(v_email), ''), initcap(v_role));
  new.actor_email := coalesce(nullif(trim(new.actor_email), ''), nullif(trim(v_email), ''), '');
  new.action := left(trim(coalesce(new.action, '')), 160);
  new.target_name := left(trim(coalesce(new.target_name, '')), 240);
  new.details := left(trim(coalesce(new.details, '')), 500);

  return new;
end;
$fn_log_actor$;

revoke all on function public.enforce_admin_activity_log_actor() from public, anon, authenticated;

-- ============================================================================
-- 4. ADMIN_REQUESTS TABLE & STRICT RLS POLICIES
-- ============================================================================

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

create index if not exists idx_admin_requests_user_id_created_at
  on public.admin_requests (user_id, created_at desc);

create index if not exists idx_admin_requests_status_created_at
  on public.admin_requests (status, created_at desc);

-- Database-level prevention of duplicate pending requests per user
create unique index if not exists idx_admin_requests_one_pending_per_user
  on public.admin_requests (user_id)
  where status = 'pending';

drop trigger if exists trg_admin_requests_set_updated_at on public.admin_requests;
create trigger trg_admin_requests_set_updated_at
  before update on public.admin_requests
  for each row
  execute function public.set_updated_at();

alter table public.admin_requests enable row level security;

-- Revoke all direct writes from clients; all mutations flow strictly through SECURITY DEFINER RPCs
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

-- Keep admin_users read-only for clients (all role changes flow strictly through Owner RPCs)
revoke all on table public.admin_users from public, anon, authenticated;
grant select on table public.admin_users to authenticated;

drop policy if exists "Authenticated user can view own or admin records" on public.admin_users;
create policy "Authenticated user can view own or admin records"
  on public.admin_users
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- ============================================================================
-- 5. OWNER-CONTROLLED APPROVAL & USER REQUEST RPCs
-- ============================================================================

create or replace function public.submit_admin_request(
  p_request_note text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn_submit_admin_request$
declare
  v_uid uuid;
  v_email text;
  v_name text;
  v_existing_role text;
  v_request_id uuid;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'Please sign in first to submit an Admin access request';
  end if;

  select au.role
  into v_existing_role
  from public.admin_users au
  where au.user_id = v_uid
  limit 1;

  if v_existing_role in ('owner', 'admin') then
    raise exception 'Your account already holds % privileges', v_existing_role;
  end if;

  if exists (
    select 1
    from public.admin_requests ar
    where ar.user_id = v_uid
      and ar.status = 'pending'
  ) then
    raise exception 'You already have a pending Admin access request awaiting Owner review';
  end if;

  select
    coalesce(nullif(trim(up.full_name), ''), nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(u.email, ''), '@', 1), 'Registered User'),
    coalesce(nullif(trim(up.email), ''), u.email, '')
  into v_name, v_email
  from auth.users u
  left join public.user_profiles up on up.user_id = u.id
  where u.id = v_uid;

  insert into public.admin_requests (
    user_id,
    requester_name,
    requester_email,
    request_note,
    status,
    decision_note,
    reviewed_by,
    reviewed_at,
    notification_read
  )
  values (
    v_uid,
    left(coalesce(v_name, 'Registered User'), 160),
    left(coalesce(v_email, ''), 240),
    left(trim(coalesce(p_request_note, '')), 500),
    'pending',
    '',
    null,
    null,
    false
  )
  returning id into v_request_id;

  return v_request_id;
end;
$fn_submit_admin_request$;

revoke all on function public.submit_admin_request(text) from public, anon;
grant execute on function public.submit_admin_request(text) to authenticated;

create or replace function public.approve_admin_request(
  p_request_id uuid,
  p_decision_note text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $fn_approve_admin_request$
declare
  v_owner_uid uuid;
  v_req record;
  v_target_role text;
  v_clean_note text;
begin
  v_owner_uid := auth.uid();
  if v_owner_uid is null or not public.is_owner() then
    raise exception 'Only the Website Owner can approve Admin access requests';
  end if;

  select *
  into v_req
  from public.admin_requests ar
  where ar.id = p_request_id
  for update;

  if not found then
    raise exception 'Admin access request not found';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Only pending Admin requests can be approved (current status: %)', v_req.status;
  end if;

  select au.role
  into v_target_role
  from public.admin_users au
  where au.user_id = v_req.user_id
  limit 1;

  if v_target_role = 'owner' then
    raise exception 'Website Owner privileges cannot be altered through Admin requests';
  end if;

  v_clean_note := left(trim(coalesce(p_decision_note, '')), 400);

  insert into public.admin_users (user_id, role)
  values (v_req.user_id, 'admin')
  on conflict (user_id) do update
    set role = 'admin'
    where public.admin_users.role <> 'owner';

  update public.admin_requests
  set status = 'approved',
      decision_note = v_clean_note,
      reviewed_by = v_owner_uid,
      reviewed_at = now(),
      notification_read = false
  where id = v_req.id;

  insert into public.admin_activity_logs (
    actor_user_id,
    actor_role,
    action,
    target_type,
    target_id,
    target_name,
    details
  )
  values (
    v_owner_uid,
    'owner',
    'Approved Admin access request',
    'admin',
    v_req.user_id::text,
    trim(format('%s (%s)', v_req.requester_name, v_req.requester_email)),
    coalesce(nullif(v_clean_note, ''), format('Approved by Owner (%s)', v_owner_uid::text))
  );
end;
$fn_approve_admin_request$;

revoke all on function public.approve_admin_request(uuid, text) from public, anon;
grant execute on function public.approve_admin_request(uuid, text) to authenticated;

create or replace function public.reject_admin_request(
  p_request_id uuid,
  p_decision_note text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $fn_reject_admin_request$
declare
  v_owner_uid uuid;
  v_req record;
  v_clean_note text;
begin
  v_owner_uid := auth.uid();
  if v_owner_uid is null or not public.is_owner() then
    raise exception 'Only the Website Owner can reject Admin access requests';
  end if;

  select *
  into v_req
  from public.admin_requests ar
  where ar.id = p_request_id
  for update;

  if not found then
    raise exception 'Admin access request not found';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Only pending Admin requests can be rejected (current status: %)', v_req.status;
  end if;

  v_clean_note := left(trim(coalesce(p_decision_note, '')), 400);

  update public.admin_requests
  set status = 'rejected',
      decision_note = v_clean_note,
      reviewed_by = v_owner_uid,
      reviewed_at = now(),
      notification_read = false
  where id = v_req.id;

  insert into public.admin_activity_logs (
    actor_user_id,
    actor_role,
    action,
    target_type,
    target_id,
    target_name,
    details
  )
  values (
    v_owner_uid,
    'owner',
    'Rejected Admin access request',
    'admin',
    v_req.user_id::text,
    trim(format('%s (%s)', v_req.requester_name, v_req.requester_email)),
    coalesce(nullif(v_clean_note, ''), format('Rejected by Owner (%s)', v_owner_uid::text))
  );
end;
$fn_reject_admin_request$;

revoke all on function public.reject_admin_request(uuid, text) from public, anon;
grant execute on function public.reject_admin_request(uuid, text) to authenticated;

create or replace function public.promote_user_to_admin(
  p_target_user_id uuid,
  p_note text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $fn_promote_user$
declare
  v_owner_uid uuid;
  v_target_role text;
  v_target_name text;
  v_target_email text;
  v_clean_note text;
begin
  v_owner_uid := auth.uid();
  if v_owner_uid is null or not public.is_owner() then
    raise exception 'Only the Website Owner can promote users to Admin';
  end if;

  if p_target_user_id is null then
    raise exception 'Target user ID is required';
  end if;

  select au.role
  into v_target_role
  from public.admin_users au
  where au.user_id = p_target_user_id
  limit 1;

  if v_target_role = 'owner' then
    raise exception 'Website Owner privileges cannot be modified';
  end if;

  select
    coalesce(nullif(trim(up.full_name), ''), nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), u.email, 'User'),
    coalesce(nullif(trim(up.email), ''), u.email, '')
  into v_target_name, v_target_email
  from auth.users u
  left join public.user_profiles up on up.user_id = u.id
  where u.id = p_target_user_id;

  if not found then
    raise exception 'Registered user account not found';
  end if;

  v_clean_note := left(trim(coalesce(p_note, '')), 400);

  insert into public.admin_users (user_id, role)
  values (p_target_user_id, 'admin')
  on conflict (user_id) do update
    set role = 'admin'
    where public.admin_users.role <> 'owner';

  update public.admin_requests
  set status = 'approved',
      decision_note = coalesce(nullif(decision_note, ''), v_clean_note, 'Promoted directly by Website Owner'),
      reviewed_by = v_owner_uid,
      reviewed_at = now(),
      notification_read = false
  where user_id = p_target_user_id
    and status = 'pending';

  insert into public.admin_activity_logs (
    actor_user_id,
    actor_role,
    action,
    target_type,
    target_id,
    target_name,
    details
  )
  values (
    v_owner_uid,
    'owner',
    'Promoted user to Admin',
    'admin',
    p_target_user_id::text,
    trim(format('%s (%s)', v_target_name, v_target_email)),
    coalesce(nullif(v_clean_note, ''), format('Promoted by Owner (%s)', v_owner_uid::text))
  );
end;
$fn_promote_user$;

revoke all on function public.promote_user_to_admin(uuid, text) from public, anon;
grant execute on function public.promote_user_to_admin(uuid, text) to authenticated;

create or replace function public.revoke_admin_access(
  p_target_user_id uuid,
  p_note text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $fn_revoke_admin$
declare
  v_owner_uid uuid;
  v_target_role text;
  v_target_name text;
  v_target_email text;
  v_clean_note text;
begin
  v_owner_uid := auth.uid();
  if v_owner_uid is null or not public.is_owner() then
    raise exception 'Only the Website Owner can revoke Admin access';
  end if;

  if p_target_user_id is null then
    raise exception 'Target user ID is required';
  end if;

  select au.role
  into v_target_role
  from public.admin_users au
  where au.user_id = p_target_user_id
  limit 1;

  if v_target_role = 'owner' then
    raise exception 'Website Owner privileges are permanent and cannot be revoked';
  end if;

  if v_target_role is null then
    raise exception 'Target account does not currently hold Admin privileges';
  end if;

  select
    coalesce(nullif(trim(up.full_name), ''), nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), u.email, 'User'),
    coalesce(nullif(trim(up.email), ''), u.email, '')
  into v_target_name, v_target_email
  from auth.users u
  left join public.user_profiles up on up.user_id = u.id
  where u.id = p_target_user_id;

  delete from public.admin_users
  where user_id = p_target_user_id
    and role = 'admin';

  v_clean_note := left(trim(coalesce(p_note, '')), 400);

  insert into public.admin_activity_logs (
    actor_user_id,
    actor_role,
    action,
    target_type,
    target_id,
    target_name,
    details
  )
  values (
    v_owner_uid,
    'owner',
    'Revoked Admin access',
    'admin',
    p_target_user_id::text,
    trim(format('%s (%s)', v_target_name, v_target_email)),
    coalesce(nullif(v_clean_note, ''), format('Revoked by Owner (%s)', v_owner_uid::text))
  );
end;
$fn_revoke_admin$;

revoke all on function public.revoke_admin_access(uuid, text) from public, anon;
grant execute on function public.revoke_admin_access(uuid, text) to authenticated;

create or replace function public.mark_admin_request_notification_read(
  p_request_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $fn_mark_notif_read$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  update public.admin_requests
  set notification_read = true
  where id = p_request_id
    and user_id = auth.uid();
end;
$fn_mark_notif_read$;

revoke all on function public.mark_admin_request_notification_read(uuid) from public, anon;
grant execute on function public.mark_admin_request_notification_read(uuid) to authenticated;

-- ============================================================================
-- 6. REALTIME PUBLICATION FOR ADMIN APPROVALS & INSTANT REVOCATION
-- ============================================================================

do $blk_realtime_approvals$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'admin_users'
    ) then
      alter publication supabase_realtime add table public.admin_users;
    end if;

    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'admin_requests'
    ) then
      alter publication supabase_realtime add table public.admin_requests;
    end if;
  end if;
exception
  when others then
    null;
end
$blk_realtime_approvals$;

notify pgrst, 'reload schema';
