-- Trending Picks — Migration 007: Final Database and Role Architecture
-- Safe, idempotent, non-destructive PostgreSQL migration.
-- Preserves all existing tables, products, categories, images, clicks, logs, requests, and accounts.
--
-- Logical Database Areas (inside existing Supabase project):
--   A. Admin Management   : public.admin_users, public.admin_requests, public.admin_activity_logs
--   B. Customer Management: public.user_profiles, public.customer_wishlists, public.customer_preferences
--   C. Shared Storefront  : public.categories, public.products, public.click_analytics, storage.objects (product-images)
--
-- Database Roles (admin_users.role):
--   'owner' (displayed in UI as SUPER ADMIN) — permanent website Owner, sole approval/revocation authority, global access.
--   'admin' — Owner-approved Admin, isolated strictly to own workspace records (created_by = auth.uid()).
--   No row in admin_users => 'user' (Customer) — own profile, wishlist, preferences, and active storefront browsing.

-- ============================================================================
-- 1. CUSTOMER MANAGEMENT TABLES (B. Customer Management)
-- ============================================================================

create table if not exists public.customer_wishlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, product_id)
);

create index if not exists idx_customer_wishlists_user_id
  on public.customer_wishlists (user_id, created_at desc);

create index if not exists idx_customer_wishlists_product_id
  on public.customer_wishlists (product_id);

create table if not exists public.customer_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  product_alerts_enabled boolean not null default true,
  wishlist_alerts_enabled boolean not null default true,
  preferred_category_slugs text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_customer_preferences_set_updated_at on public.customer_preferences;
create trigger trg_customer_preferences_set_updated_at
  before update on public.customer_preferences
  for each row
  execute function public.set_updated_at();

-- Prevent client-side user_id spoofing or reassignment on customer tables
create or replace function public.enforce_customer_record_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn_enforce_customer_owner$
declare
  v_uid uuid;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'Authenticated account session required';
  end if;

  if tg_op = 'INSERT' then
    if not public.is_owner() and new.user_id is distinct from v_uid then
      raise exception 'Cannot create customer records for another user';
    end if;
    if not public.is_owner() then
      new.user_id := v_uid;
    end if;
    return new;
  end if;

  if not public.is_owner() and old.user_id is distinct from v_uid then
    raise exception 'Access denied: you can only modify your own customer records';
  end if;

  if new.user_id is distinct from old.user_id then
    raise exception 'Customer ownership cannot be reassigned';
  end if;

  return new;
end;
$fn_enforce_customer_owner$;

revoke all on function public.enforce_customer_record_owner() from public, anon, authenticated;

drop trigger if exists trg_customer_wishlists_owner on public.customer_wishlists;
create trigger trg_customer_wishlists_owner
  before insert or update on public.customer_wishlists
  for each row
  execute function public.enforce_customer_record_owner();

drop trigger if exists trg_customer_preferences_owner on public.customer_preferences;
create trigger trg_customer_preferences_owner
  before insert or update on public.customer_preferences
  for each row
  execute function public.enforce_customer_record_owner();

-- Safe backfill of default customer_preferences rows for existing registered users (never drops/overwrites existing rows)
insert into public.customer_preferences (user_id)
select u.id
from auth.users u
on conflict (user_id) do nothing;

-- ============================================================================
-- 2. HARDEN OWNER APPROVAL & ROLE MANAGEMENT RPCS (ANTI-SELF-APPROVAL / ANTI-SPOOFING)
-- ============================================================================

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
    raise exception 'Only the Website Owner (SUPER ADMIN) can approve Admin access requests';
  end if;

  select *
  into v_req
  from public.admin_requests ar
  where ar.id = p_request_id
  for update;

  if not found then
    raise exception 'Admin access request not found';
  end if;

  if v_req.user_id = v_owner_uid then
    raise exception 'Self-approval of Admin requests is prohibited';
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
    raise exception 'Only the Website Owner (SUPER ADMIN) can reject Admin access requests';
  end if;

  select *
  into v_req
  from public.admin_requests ar
  where ar.id = p_request_id
  for update;

  if not found then
    raise exception 'Admin access request not found';
  end if;

  if v_req.user_id = v_owner_uid then
    raise exception 'Self-review of Admin requests is prohibited';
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
    raise exception 'Only the Website Owner (SUPER ADMIN) can promote users to Admin';
  end if;

  if p_target_user_id is null then
    raise exception 'Target user ID is required';
  end if;

  if p_target_user_id = v_owner_uid then
    raise exception 'Website Owner cannot modify their own permanent role';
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
      decision_note = coalesce(nullif(decision_note, ''), nullif(v_clean_note, ''), 'Promoted directly by Website Owner'),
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
    raise exception 'Only the Website Owner (SUPER ADMIN) can revoke Admin access';
  end if;

  if p_target_user_id is null then
    raise exception 'Target user ID is required';
  end if;

  if p_target_user_id = v_owner_uid then
    raise exception 'Website Owner privileges are permanent and cannot be revoked';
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

-- ============================================================================
-- 3. CUSTOMER MANAGEMENT RLS POLICIES & STOREFRONT/ADMIN RE-VERIFICATION
-- ============================================================================

alter table public.user_profiles enable row level security;
alter table public.customer_wishlists enable row level security;
alter table public.customer_preferences enable row level security;
alter table public.admin_users enable row level security;
alter table public.admin_requests enable row level security;
alter table public.admin_activity_logs enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.click_analytics enable row level security;

-- B1. User Profiles RLS (strict isolation: User reads/updates own; Owner reads all; Admins cannot read other customers)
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

-- B2. Customer Wishlists RLS (Customer 1 isolated from Customer 2 & Admins; Owner can view/manage)
revoke all on table public.customer_wishlists from public, anon;
grant select, insert, delete on table public.customer_wishlists to authenticated;

drop policy if exists "Customer can view own wishlist and Owner views all" on public.customer_wishlists;
create policy "Customer can view own wishlist and Owner views all"
  on public.customer_wishlists
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_owner());

drop policy if exists "Customer can insert own wishlist items" on public.customer_wishlists;
create policy "Customer can insert own wishlist items"
  on public.customer_wishlists
  for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1
      from public.products p
      where p.id = customer_wishlists.product_id
        and p.active = true
    )
  );

drop policy if exists "Customer can delete own wishlist items and Owner manages all" on public.customer_wishlists;
create policy "Customer can delete own wishlist items and Owner manages all"
  on public.customer_wishlists
  for delete
  to authenticated
  using (user_id = auth.uid() or public.is_owner());

-- B3. Customer Preferences RLS (Customer 1 isolated from Customer 2 & Admins; Owner can view/manage)
revoke all on table public.customer_preferences from public, anon;
grant select, insert, update on table public.customer_preferences to authenticated;

drop policy if exists "Customer can view own preferences and Owner views all" on public.customer_preferences;
create policy "Customer can view own preferences and Owner views all"
  on public.customer_preferences
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_owner());

drop policy if exists "Customer can insert own preferences" on public.customer_preferences;
create policy "Customer can insert own preferences"
  on public.customer_preferences
  for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Customer can update own preferences and Owner manages all" on public.customer_preferences;
create policy "Customer can update own preferences and Owner manages all"
  on public.customer_preferences
  for update
  to authenticated
  using (user_id = auth.uid() or public.is_owner())
  with check (user_id = auth.uid() or public.is_owner());

-- A1. Ensure Admin Users & Admin Requests remain strictly Owner-scoped (in case admin_only_setup.sql was run previously)
revoke all on table public.admin_users from public, anon, authenticated;
grant select on table public.admin_users to authenticated;

drop policy if exists "Authenticated user can view own or admin records" on public.admin_users;
drop policy if exists "User can view own admin record and Owner views all" on public.admin_users;
create policy "User can view own admin record and Owner views all"
  on public.admin_users
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_owner());

-- C1. Ensure Public Storefront can always read active categories & active products
drop policy if exists "Public can read active categories" on public.categories;
create policy "Public can read active categories"
  on public.categories
  for select
  to anon, authenticated
  using (active = true);

drop policy if exists "Public can read active products" on public.products;
create policy "Public can read active products"
  on public.products
  for select
  to anon, authenticated
  using (active = true);

-- Ensure newly created auth users also receive default customer_preferences automatically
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

  insert into public.customer_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$fn_sync_profile$;

revoke all on function public.handle_auth_user_profile() from public, anon, authenticated;

notify pgrst, 'reload schema';
