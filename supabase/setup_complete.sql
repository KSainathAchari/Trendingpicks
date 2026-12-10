-- Trending Picks — Complete Verified Database & Owner-Controlled Admin Approval Schema
-- Safe, idempotent, non-destructive PostgreSQL setup script for Supabase SQL Editor.
-- Preserves all existing tables, columns, categories, products, and existing owner/admin records.
-- Role structure:
--   owner : Permanent website owner (approves/rejects Admin requests, promotes/revokes Admins)
--   admin : Owner-approved administrator (manages catalog, carousel, affiliate links, analytics)
--   user  : Normal registered customers (storefront access + Admin access request submission)

create extension if not exists pgcrypto;
grant usage on schema public to anon, authenticated;

-- ============================================================================
-- 1. CORE TABLES & ADDITIVE COLUMNS (dependency order)
-- ============================================================================

-- 1A. Categories
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text not null default '',
  image_url text not null default '',
  active boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.categories
  add column if not exists created_by uuid references auth.users (id) on delete set null;

create index if not exists idx_categories_active
  on public.categories (active);

create index if not exists idx_categories_created_by
  on public.categories (created_by);

-- 1B. Products (base structure + multi-image gallery, carousel, & per-Admin ownership columns)
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text not null default '',
  price numeric(12, 2) not null check (price > 0),
  original_price numeric(12, 2) check (original_price is null or original_price > price),
  image_url text not null default '',
  image_urls text[] not null default '{}',
  category_id uuid not null references public.categories (id) on delete restrict,
  affiliate_url text not null check (affiliate_url = '' or affiliate_url ~* '^https://'),
  active boolean not null default true,
  featured boolean not null default true,
  carousel_enabled boolean not null default false,
  carousel_order integer,
  highlights text[] not null default '{}',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.products
  add column if not exists image_urls text[] not null default '{}',
  add column if not exists carousel_enabled boolean not null default false,
  add column if not exists carousel_order integer,
  add column if not exists created_by uuid references auth.users (id) on delete set null;

update public.products
set image_urls = array[image_url]
where coalesce(array_length(image_urls, 1), 0) = 0
  and trim(coalesce(image_url, '')) <> '';

create index if not exists idx_products_category_id
  on public.products (category_id);

create index if not exists idx_products_active_created_at
  on public.products (active, created_at desc);

create index if not exists idx_products_carousel
  on public.products (active, carousel_enabled, carousel_order asc nulls last, created_at desc);

create index if not exists idx_products_created_by
  on public.products (created_by, created_at desc);

-- 1C. Admin Users (permanent Owner + Owner-approved Admins; normal customers are Users without rows here)
create table if not exists public.admin_users (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  role text not null default 'admin' check (role in ('owner', 'admin')),
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_users_user_id
  on public.admin_users (user_id);

-- 1D. User Profiles (registered customer & visitor directory; never stores mutable roles)
create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_profiles_email
  on public.user_profiles (email);

-- 1D2. Customer Wishlists (per-Customer saved products; isolated by user_id)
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

-- 1D3. Customer Notification & Browsing Preferences (per-Customer; isolated by user_id)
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


-- 1E. Click Analytics
create table if not exists public.click_analytics (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  product_owner_id uuid references auth.users (id) on delete set null,
  clicked_at timestamptz not null default now(),
  source text not null default 'product_details' check (length(trim(source)) between 1 and 64)
);

alter table public.click_analytics
  add column if not exists product_owner_id uuid references auth.users (id) on delete set null;

create index if not exists idx_click_analytics_product_id
  on public.click_analytics (product_id);

create index if not exists idx_click_analytics_clicked_at
  on public.click_analytics (clicked_at desc);

create index if not exists idx_click_analytics_product_owner_id
  on public.click_analytics (product_owner_id, clicked_at desc);

-- 1F. Admin Activity Logs (append-only audit trail for Owner & Admin actions)
create table if not exists public.admin_activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users (id) on delete set null,
  actor_name text not null default '',
  actor_email text not null default '',
  actor_role text not null check (actor_role in ('owner', 'admin')),
  action text not null check (length(trim(action)) between 1 and 160),
  target_type text not null check (target_type in ('product', 'category', 'carousel', 'affiliate', 'admin')),
  target_id text,
  target_name text not null default '',
  details text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_activity_logs_created_at
  on public.admin_activity_logs (created_at desc);

create index if not exists idx_admin_activity_logs_actor_user_id
  on public.admin_activity_logs (actor_user_id);

create index if not exists idx_admin_activity_logs_target_type
  on public.admin_activity_logs (target_type, created_at desc);

-- 1G. Admin Requests (Owner-controlled approval queue)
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

create unique index if not exists idx_admin_requests_one_pending_per_user
  on public.admin_requests (user_id)
  where status = 'pending';

-- 1H. Safe non-destructive upgrade from prior role schemas (preserves existing Owner account)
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
-- 2. FUNCTIONS & TRIGGERS
-- ============================================================================

-- 2A. Maintain updated_at timestamps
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

drop trigger if exists trg_products_set_updated_at on public.products;
create trigger trg_products_set_updated_at
  before update on public.products
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_user_profiles_set_updated_at on public.user_profiles;
create trigger trg_user_profiles_set_updated_at
  before update on public.user_profiles
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_admin_requests_set_updated_at on public.admin_requests;
create trigger trg_admin_requests_set_updated_at
  before update on public.admin_requests
  for each row
  execute function public.set_updated_at();

-- 2B. Role verification & Owner lookup helpers for RLS policies
create or replace function public.owner_user_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $fn_owner_user_id$
  select au.user_id
  from public.admin_users au
  where au.role = 'owner'
  order by au.created_at asc
  limit 1;
$fn_owner_user_id$;

revoke all on function public.owner_user_id() from public, anon;
grant execute on function public.owner_user_id() to authenticated;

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

-- 2B2. Non-destructive legacy ownership backfill & per-Admin ownership triggers
do $blk_backfill_isolation_ownership$
declare
  v_owner_uid uuid;
begin
  select public.owner_user_id() into v_owner_uid;

  if v_owner_uid is null then
    select u.id
    into v_owner_uid
    from auth.users u
    where lower(coalesce(u.email, '')) = lower('acharikvsainath@gmail.com')
    limit 1;
  end if;

  if v_owner_uid is null then
    select au.user_id
    into v_owner_uid
    from public.admin_users au
    order by au.created_at asc
    limit 1;
  end if;

  if v_owner_uid is not null then
    update public.categories
    set created_by = v_owner_uid
    where created_by is null;

    update public.products
    set created_by = v_owner_uid
    where created_by is null;

    update public.click_analytics ca
    set product_owner_id = coalesce(p.created_by, v_owner_uid)
    from public.products p
    where ca.product_id = p.id
      and ca.product_owner_id is null;

    update public.click_analytics
    set product_owner_id = v_owner_uid
    where product_owner_id is null;
  end if;
end
$blk_backfill_isolation_ownership$;

create or replace function public.enforce_product_ownership()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn_enforce_product_ownership$
declare
  v_uid uuid;
  v_is_owner boolean;
begin
  v_uid := auth.uid();
  if v_uid is null or not public.is_admin() then
    raise exception 'Authenticated Owner or approved Admin session required';
  end if;

  v_is_owner := public.is_owner();

  if tg_op = 'INSERT' then
    if not v_is_owner and new.created_by is not null and new.created_by is distinct from v_uid then
      raise exception 'Admins can only create products inside their own workspace';
    end if;
    if v_is_owner then
      new.created_by := coalesce(new.created_by, v_uid);
    else
      new.created_by := v_uid;
    end if;
    return new;
  end if;

  if not v_is_owner then
    if old.created_by is distinct from v_uid then
      raise exception 'Access denied: you can only edit products in your own workspace';
    end if;
    if new.created_by is distinct from old.created_by then
      raise exception 'Only the Website Owner can reassign product ownership';
    end if;
    new.created_by := old.created_by;
  else
    new.created_by := coalesce(new.created_by, old.created_by);
  end if;

  return new;
end;
$fn_enforce_product_ownership$;

revoke all on function public.enforce_product_ownership() from public, anon, authenticated;

drop trigger if exists trg_products_enforce_ownership on public.products;
create trigger trg_products_enforce_ownership
  before insert or update on public.products
  for each row
  execute function public.enforce_product_ownership();

create or replace function public.sync_product_owner_to_click_analytics()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn_sync_product_clicks$
begin
  if new.created_by is distinct from old.created_by then
    update public.click_analytics
    set product_owner_id = new.created_by
    where product_id = new.id;
  end if;
  return new;
end;
$fn_sync_product_clicks$;

revoke all on function public.sync_product_owner_to_click_analytics() from public, anon, authenticated;

drop trigger if exists trg_products_sync_click_owner on public.products;
create trigger trg_products_sync_click_owner
  after update of created_by on public.products
  for each row
  execute function public.sync_product_owner_to_click_analytics();

create or replace function public.enforce_category_ownership()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn_enforce_category_ownership$
declare
  v_uid uuid;
  v_is_owner boolean;
begin
  v_uid := auth.uid();
  if v_uid is null or not public.is_admin() then
    raise exception 'Authenticated Owner or approved Admin session required';
  end if;

  v_is_owner := public.is_owner();

  if tg_op = 'INSERT' then
    if not v_is_owner and new.created_by is not null and new.created_by is distinct from v_uid then
      raise exception 'Admins can only create categories inside their own workspace';
    end if;
    if v_is_owner then
      new.created_by := coalesce(new.created_by, v_uid);
    else
      new.created_by := v_uid;
    end if;
    return new;
  end if;

  if not v_is_owner then
    if old.created_by is distinct from v_uid then
      raise exception 'Access denied: you can only modify categories created in your workspace';
    end if;
    if new.created_by is distinct from old.created_by then
      raise exception 'Only the Website Owner can reassign category ownership';
    end if;
    new.created_by := old.created_by;
  else
    new.created_by := coalesce(new.created_by, old.created_by);
  end if;

  return new;
end;
$fn_enforce_category_ownership$;

revoke all on function public.enforce_category_ownership() from public, anon, authenticated;

drop trigger if exists trg_categories_enforce_ownership on public.categories;
create trigger trg_categories_enforce_ownership
  before insert or update on public.categories
  for each row
  execute function public.enforce_category_ownership();

create or replace function public.sync_click_analytics_product_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn_sync_click_owner$
declare
  v_product_owner uuid;
begin
  select p.created_by
  into v_product_owner
  from public.products p
  where p.id = new.product_id
  limit 1;

  new.product_owner_id := coalesce(new.product_owner_id, v_product_owner, public.owner_user_id());
  return new;
end;
$fn_sync_click_owner$;

revoke all on function public.sync_click_analytics_product_owner() from public, anon, authenticated;

drop trigger if exists trg_click_analytics_set_product_owner on public.click_analytics;
create trigger trg_click_analytics_set_product_owner
  before insert on public.click_analytics
  for each row
  execute function public.sync_click_analytics_product_owner();

create or replace function public.get_admin_workspace_products(
  p_filter_admin_id uuid default null
)
returns setof public.products
language plpgsql
stable
security definer
set search_path = public
as $fn_get_workspace_products$
declare
  v_uid uuid;
begin
  v_uid := auth.uid();
  if v_uid is null or not public.is_admin() then
    raise exception 'Authenticated Owner or approved Admin session required';
  end if;

  if public.is_owner() then
    return query
    select p.*
    from public.products p
    where (p_filter_admin_id is null or p.created_by = p_filter_admin_id)
    order by p.created_at desc;
  else
    return query
    select p.*
    from public.products p
    where p.created_by = v_uid
    order by p.created_at desc;
  end if;
end;
$fn_get_workspace_products$;

revoke all on function public.get_admin_workspace_products(uuid) from public, anon;
grant execute on function public.get_admin_workspace_products(uuid) to authenticated;

-- 2C. Controlled RPC for recording affiliate clicks
create or replace function public.record_affiliate_click(
  p_product_id uuid,
  p_source text default 'product_details'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn_record_click$
declare
  v_click_id uuid;
  v_clean_source text;
  v_product_owner uuid;
begin
  if p_product_id is null then
    raise exception 'Product ID is required for affiliate click tracking';
  end if;

  v_clean_source := left(
    coalesce(
      nullif(
        trim(both '_' from regexp_replace(trim(coalesce(p_source, '')), '[^a-zA-Z0-9_-]+', '_', 'g')),
        ''
      ),
      'product_details'
    ),
    64
  );

  select p.created_by
  into v_product_owner
  from public.products p
  where p.id = p_product_id
    and p.active = true
  limit 1;

  if not found then
    raise exception 'Active product not found for affiliate click tracking';
  end if;

  insert into public.click_analytics (product_id, product_owner_id, source)
  values (p_product_id, coalesce(v_product_owner, public.owner_user_id()), v_clean_source)
  returning id into v_click_id;

  return v_click_id;
end;
$fn_record_click$;

revoke all on function public.record_affiliate_click(uuid, text) from public;
grant execute on function public.record_affiliate_click(uuid, text) to anon, authenticated;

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

-- 2D. Sync newly registered auth.users into public.user_profiles and customer_preferences (never assigns admin access)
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

insert into public.customer_preferences (user_id)
select u.id
from auth.users u
on conflict (user_id) do nothing;

-- 2E. Permanent Website Owner protection trigger (cannot delete, demote, transfer, or duplicate Owner)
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

-- 2F. Enforce authenticated Owner/Admin identity on admin_activity_logs inserts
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

drop trigger if exists trg_admin_activity_logs_actor on public.admin_activity_logs;
create trigger trg_admin_activity_logs_actor
  before insert on public.admin_activity_logs
  for each row
  execute function public.enforce_admin_activity_log_actor();

-- 2G. Owner-Controlled Admin Request & Role Management RPCs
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
-- 3. ROW LEVEL SECURITY (RLS) & TABLE PRIVILEGES
-- ============================================================================

alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.admin_users enable row level security;
alter table public.user_profiles enable row level security;
alter table public.customer_wishlists enable row level security;
alter table public.customer_preferences enable row level security;
alter table public.click_analytics enable row level security;
alter table public.admin_activity_logs enable row level security;
alter table public.admin_requests enable row level security;

-- 3A. Categories RLS
revoke all on table public.categories from public;
grant select on table public.categories to anon, authenticated;
grant insert, update, delete on table public.categories to authenticated;

drop policy if exists "Public can read active categories" on public.categories;
create policy "Public can read active categories"
  on public.categories
  for select
  to anon, authenticated
  using (active = true);

drop policy if exists "Admins can read all categories" on public.categories;
drop policy if exists "Owner or category creator can read categories" on public.categories;
create policy "Owner or category creator can read categories"
  on public.categories
  for select
  to authenticated
  using (public.is_owner() or (public.is_admin() and created_by = auth.uid()));

drop policy if exists "Admins can insert categories" on public.categories;
drop policy if exists "Owner or category creator can insert categories" on public.categories;
create policy "Owner or category creator can insert categories"
  on public.categories
  for insert
  to authenticated
  with check (public.is_owner() or (public.is_admin() and (created_by is null or created_by = auth.uid())));

drop policy if exists "Admins can update categories" on public.categories;
drop policy if exists "Owner or category creator can update own categories" on public.categories;
create policy "Owner or category creator can update own categories"
  on public.categories
  for update
  to authenticated
  using (public.is_owner() or (public.is_admin() and created_by = auth.uid()))
  with check (public.is_owner() or (public.is_admin() and created_by = auth.uid()));

drop policy if exists "Admins can delete categories" on public.categories;
drop policy if exists "Owner or category creator can delete own categories" on public.categories;
create policy "Owner or category creator can delete own categories"
  on public.categories
  for delete
  to authenticated
  using (public.is_owner() or (public.is_admin() and created_by = auth.uid()));

-- 3B. Products RLS (strict per-Admin isolation; Owner views/manages all; storefront reads active products)
revoke all on table public.products from public;
grant select on table public.products to anon, authenticated;
grant insert, update, delete on table public.products to authenticated;

drop policy if exists "Public can read active products" on public.products;
create policy "Public can read active products"
  on public.products
  for select
  to anon, authenticated
  using (active = true);

drop policy if exists "Admins can read all products" on public.products;
drop policy if exists "Owner or product creator can read products" on public.products;
create policy "Owner or product creator can read products"
  on public.products
  for select
  to authenticated
  using (public.is_owner() or (public.is_admin() and created_by = auth.uid()));

drop policy if exists "Admins can insert products" on public.products;
drop policy if exists "Owner or product creator can insert products" on public.products;
create policy "Owner or product creator can insert products"
  on public.products
  for insert
  to authenticated
  with check (public.is_owner() or (public.is_admin() and (created_by is null or created_by = auth.uid())));

drop policy if exists "Admins can update products" on public.products;
drop policy if exists "Owner or product creator can update own products" on public.products;
create policy "Owner or product creator can update own products"
  on public.products
  for update
  to authenticated
  using (public.is_owner() or (public.is_admin() and created_by = auth.uid()))
  with check (public.is_owner() or (public.is_admin() and created_by = auth.uid()));

drop policy if exists "Admins can delete products" on public.products;
drop policy if exists "Owner or product creator can delete own products" on public.products;
create policy "Owner or product creator can delete own products"
  on public.products
  for delete
  to authenticated
  using (public.is_owner() or (public.is_admin() and created_by = auth.uid()));

-- 3C. User Profiles RLS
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

-- 3C2. Customer Wishlists RLS (Customer 1 isolated from Customer 2 & Admins; Owner views/manages all)
revoke all on table public.customer_wishlists from public, anon;
revoke update on table public.customer_wishlists from authenticated;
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
    (user_id = auth.uid() or public.is_owner())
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

alter table public.customer_wishlists replica identity full;

-- 3C3. Customer Preferences RLS (Customer 1 isolated from Customer 2 & Admins; Owner views/manages all)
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

-- 3D. Admin Users RLS (read-only verification for clients; Owner views full team directory)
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

drop function if exists public.is_super_admin();

-- 3E. Admin Requests RLS (Users read own; Owner reads all; all writes strictly via RPCs)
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

-- 3F. Click Analytics RLS (Owner reads all; Admins read strictly clicks on their own products; writes strictly via record_affiliate_click RPC)
revoke all on table public.click_analytics from public, anon;
revoke insert, update, delete on table public.click_analytics from authenticated;
grant select on table public.click_analytics to authenticated;

drop policy if exists "Public can record clicks for active products" on public.click_analytics;
drop policy if exists "Admins can read click analytics" on public.click_analytics;
drop policy if exists "Owner or product owner can read click analytics" on public.click_analytics;
create policy "Owner or product owner can read click analytics"
  on public.click_analytics
  for select
  to authenticated
  using (
    public.is_owner()
    or (
      public.is_admin()
      and (
        product_owner_id = auth.uid()
        or exists (
          select 1
          from public.products p
          where p.id = click_analytics.product_id
            and p.created_by = auth.uid()
        )
      )
    )
  );

-- 3G. Admin Activity Logs RLS (append-only; Owner reads all, Admins read strictly own logs)
revoke all on table public.admin_activity_logs from public, anon;
grant select, insert on table public.admin_activity_logs to authenticated;

drop policy if exists "Admins can view admin activity logs" on public.admin_activity_logs;
drop policy if exists "Owner or actor can view admin activity logs" on public.admin_activity_logs;
create policy "Owner or actor can view admin activity logs"
  on public.admin_activity_logs
  for select
  to authenticated
  using (public.is_owner() or (public.is_admin() and actor_user_id = auth.uid()));

drop policy if exists "Admins can append own activity logs" on public.admin_activity_logs;
create policy "Admins can append own activity logs"
  on public.admin_activity_logs
  for insert
  to authenticated
  with check (public.is_admin());

-- ============================================================================
-- 4. SAFE DEPARTMENT SEED, STORAGE BUCKET & REALTIME
-- ============================================================================

insert into public.categories (name, slug, description, image_url, active)
values
  ('Women', 'women', 'Handloom kurtis, festive ethnic ensembles, and everyday silhouettes curated for effortless style.', '', true),
  ('Men', 'men', 'Tailored cotton-linen shirts, casual staples, and smart everyday wardrobe essentials.', '', true),
  ('Kids', 'kids', 'Soft organic cotton co-ords, playful everyday outfits, and comfortable children''s wear.', '', true),
  ('Beauty', 'beauty', 'Botanical skincare serums, daily moisturizers, and minimalist self-care essentials.', '', true),
  ('Electronics', 'electronics', 'Compact wireless audio, smart desk gear, and practical everyday tech accessories.', '', true),
  ('Home & Living', 'home-living', 'Warm ceramic lighting, stoneware tabletop vases, and space-saving kitchen organizers.', '', true),
  ('Footwear', 'footwear', 'Suede loafers, daily flats, and comfortable slip-ons suited for work and weekends.', '', true),
  ('Accessories', 'accessories', 'Structured crossbody bags, totes, eyewear, and everyday carry essentials.', '', true)
on conflict (slug) do nothing;

do $blk_storage_bucket$
begin
  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'storage'
      and table_name = 'buckets'
  ) then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'product-images',
      'product-images',
      true,
      5242880,
      array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
    )
    on conflict (id) do update
      set public = true,
          file_size_limit = 5242880,
          allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
  end if;
exception
  when insufficient_privilege then
    null;
end
$blk_storage_bucket$;

do $blk_storage_policies$
begin
  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'storage'
      and table_name = 'objects'
  ) then
    drop policy if exists "Public can view product images" on storage.objects;
    create policy "Public can view product images"
      on storage.objects
      for select
      to anon, authenticated
      using (bucket_id = 'product-images');

    drop policy if exists "Admins can upload product images" on storage.objects;
    create policy "Admins can upload product images"
      on storage.objects
      for insert
      to authenticated
      with check (
        bucket_id = 'product-images'
        and public.is_admin()
        and (
          public.is_owner()
          or (
            (owner = auth.uid() or owner is null)
            and split_part(name, '/', 2) = auth.uid()::text
          )
        )
      );

    drop policy if exists "Admins can update product images" on storage.objects;
    create policy "Admins can update product images"
      on storage.objects
      for update
      to authenticated
      using (
        bucket_id = 'product-images'
        and (
          public.is_owner()
          or (
            public.is_admin()
            and (owner = auth.uid() or split_part(name, '/', 2) = auth.uid()::text)
          )
        )
      )
      with check (
        bucket_id = 'product-images'
        and (
          public.is_owner()
          or (
            public.is_admin()
            and (owner = auth.uid() or split_part(name, '/', 2) = auth.uid()::text)
          )
        )
      );

    drop policy if exists "Admins can delete product images" on storage.objects;
    create policy "Admins can delete product images"
      on storage.objects
      for delete
      to authenticated
      using (
        bucket_id = 'product-images'
        and (
          public.is_owner()
          or (
            public.is_admin()
            and (owner = auth.uid() or split_part(name, '/', 2) = auth.uid()::text)
          )
        )
      );
  end if;
exception
  when insufficient_privilege then
    null;
end
$blk_storage_policies$;

do $blk_realtime$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'products'
    ) then
      alter publication supabase_realtime add table public.products;
    end if;

    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'click_analytics'
    ) then
      alter publication supabase_realtime add table public.click_analytics;
    end if;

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

    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'customer_wishlists'
    ) then
      alter publication supabase_realtime add table public.customer_wishlists;
    end if;
  end if;
exception
  when others then
    null;
end
$blk_realtime$;

-- ============================================================================
-- 5. HIGH-SCALE PERFORMANCE INDEXES & AGGREGATION RPCS
-- ============================================================================

create extension if not exists pg_trgm;

create index if not exists idx_products_active_only_created_at
  on public.products (created_at desc)
  where active = true;

create index if not exists idx_products_active_category_created
  on public.products (category_id, created_at desc)
  where active = true;

create index if not exists idx_products_active_slug
  on public.products (slug)
  where active = true;

create index if not exists idx_products_name_trgm
  on public.products using gin (name gin_trgm_ops);

create index if not exists idx_products_description_trgm
  on public.products using gin (description gin_trgm_ops);

create index if not exists idx_categories_name_trgm
  on public.categories using gin (name gin_trgm_ops);

create index if not exists idx_click_analytics_product_clicked
  on public.click_analytics (product_id, clicked_at desc);

create index if not exists idx_click_analytics_owner_product_clicked
  on public.click_analytics (product_owner_id, product_id, clicked_at desc);

create index if not exists idx_admin_activity_logs_actor_created
  on public.admin_activity_logs (actor_user_id, created_at desc);

create or replace function public.get_workspace_product_counts(
  p_filter_admin_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn_workspace_product_counts$
declare
  v_uid uuid;
  v_scope_owner uuid;
  v_total bigint := 0;
  v_active bigint := 0;
  v_inactive bigint := 0;
begin
  v_uid := auth.uid();
  if v_uid is null or not public.is_admin() then
    raise exception 'Authenticated Owner or approved Admin session required';
  end if;

  if public.is_owner() then
    v_scope_owner := p_filter_admin_id;
  else
    v_scope_owner := v_uid;
  end if;

  select
    count(*)::bigint,
    count(*) filter (where p.active = true)::bigint,
    count(*) filter (where p.active = false)::bigint
  into v_total, v_active, v_inactive
  from public.products p
  where v_scope_owner is null or p.created_by = v_scope_owner;

  return jsonb_build_object(
    'total', coalesce(v_total, 0),
    'active', coalesce(v_active, 0),
    'inactive', coalesce(v_inactive, 0)
  );
end;
$fn_workspace_product_counts$;

revoke all on function public.get_workspace_product_counts(uuid) from public, anon;
grant execute on function public.get_workspace_product_counts(uuid) to authenticated;

create or replace function public.get_workspace_click_analytics_summary(
  p_filter_admin_id uuid default null,
  p_today_start timestamptz default null,
  p_seven_days_start timestamptz default null,
  p_thirty_days_start timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn_workspace_click_summary$
declare
  v_uid uuid;
  v_scope_owner uuid;
  v_today timestamptz;
  v_seven timestamptz;
  v_thirty timestamptz;
  v_total bigint := 0;
  v_today_clicks bigint := 0;
  v_seven_clicks bigint := 0;
  v_thirty_clicks bigint := 0;
  v_by_product jsonb := '{}'::jsonb;
  v_by_date jsonb := '[]'::jsonb;
begin
  v_uid := auth.uid();
  if v_uid is null or not public.is_admin() then
    raise exception 'Authenticated Owner or approved Admin session required';
  end if;

  if public.is_owner() then
    v_scope_owner := p_filter_admin_id;
  else
    v_scope_owner := v_uid;
  end if;

  v_today := coalesce(p_today_start, date_trunc('day', now() at time zone 'UTC') at time zone 'UTC');
  v_seven := coalesce(p_seven_days_start, now() - interval '7 days');
  v_thirty := coalesce(p_thirty_days_start, now() - interval '30 days');

  select
    count(*)::bigint,
    count(*) filter (where ca.clicked_at >= v_today)::bigint,
    count(*) filter (where ca.clicked_at >= v_seven)::bigint,
    count(*) filter (where ca.clicked_at >= v_thirty)::bigint
  into v_total, v_today_clicks, v_seven_clicks, v_thirty_clicks
  from public.click_analytics ca
  where v_scope_owner is null or ca.product_owner_id = v_scope_owner;

  select coalesce(
    jsonb_object_agg(
      sub.product_id::text,
      jsonb_build_object(
        'productId', sub.product_id::text,
        'productName', sub.product_name,
        'totalClicks', sub.total_clicks,
        'lastClickedAt', sub.last_clicked_at
      )
    ),
    '{}'::jsonb
  )
  into v_by_product
  from (
    select
      ca.product_id,
      coalesce(max(p.name), ca.product_id::text) as product_name,
      count(*)::bigint as total_clicks,
      max(ca.clicked_at) as last_clicked_at
    from public.click_analytics ca
    left join public.products p on p.id = ca.product_id
    where v_scope_owner is null or ca.product_owner_id = v_scope_owner
    group by ca.product_id
  ) sub;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'date', d.click_date,
        'totalClicks', d.total_clicks,
        'uniqueProducts', d.unique_products
      )
      order by d.click_date desc
    ),
    '[]'::jsonb
  )
  into v_by_date
  from (
    select
      to_char(ca.clicked_at at time zone 'UTC', 'YYYY-MM-DD') as click_date,
      count(*)::bigint as total_clicks,
      count(distinct ca.product_id)::bigint as unique_products
    from public.click_analytics ca
    where v_scope_owner is null or ca.product_owner_id = v_scope_owner
    group by to_char(ca.clicked_at at time zone 'UTC', 'YYYY-MM-DD')
    order by click_date desc
    limit 90
  ) d;

  return jsonb_build_object(
    'totalClicks', coalesce(v_total, 0),
    'todayClicks', coalesce(v_today_clicks, 0),
    'last7DaysClicks', coalesce(v_seven_clicks, 0),
    'last30DaysClicks', coalesce(v_thirty_clicks, 0),
    'byProduct', coalesce(v_by_product, '{}'::jsonb),
    'byDate', coalesce(v_by_date, '[]'::jsonb)
  );
end;
$fn_workspace_click_summary$;

revoke all on function public.get_workspace_click_analytics_summary(uuid, timestamptz, timestamptz, timestamptz) from public, anon;
grant execute on function public.get_workspace_click_analytics_summary(uuid, timestamptz, timestamptz, timestamptz) to authenticated;

-- ============================================================================
-- 6. LARGE CATALOG (10K-100K+) FTS INDEXES, PAGINATION & BULK RPCS
-- ============================================================================

alter table public.products
  add column if not exists search_vector tsvector;

create or replace function public.products_sync_search_vector()
returns trigger
language plpgsql
set search_path = public
as $fn_products_sync_search_vector$
begin
  new.search_vector :=
    setweight(to_tsvector('simple', coalesce(new.name, '')), 'A') ||
    setweight(to_tsvector('simple', replace(coalesce(new.slug, ''), '-', ' ')), 'B') ||
    setweight(to_tsvector('simple', coalesce(array_to_string(new.highlights, ' '), '')), 'B') ||
    setweight(to_tsvector('simple', coalesce(new.description, '')), 'C');
  return new;
end;
$fn_products_sync_search_vector$;

drop trigger if exists trg_products_sync_search_vector on public.products;
create trigger trg_products_sync_search_vector
  before insert or update of name, slug, description, highlights
  on public.products
  for each row
  execute function public.products_sync_search_vector();

update public.products
set search_vector =
  setweight(to_tsvector('simple', coalesce(name, '')), 'A') ||
  setweight(to_tsvector('simple', replace(coalesce(slug, ''), '-', ' ')), 'B') ||
  setweight(to_tsvector('simple', coalesce(array_to_string(highlights, ' '), '')), 'B') ||
  setweight(to_tsvector('simple', coalesce(description, '')), 'C')
where search_vector is null;

create index if not exists idx_products_search_vector
  on public.products using gin (search_vector);

create index if not exists idx_products_slug_trgm
  on public.products using gin (slug gin_trgm_ops);

create index if not exists idx_products_active_price_asc
  on public.products (price asc, created_at desc)
  where active = true;

create index if not exists idx_products_active_price_desc
  on public.products (price desc, created_at desc)
  where active = true;

create index if not exists idx_products_active_cat_price_asc
  on public.products (category_id, price asc, created_at desc)
  where active = true;

create index if not exists idx_products_active_cat_price_desc
  on public.products (category_id, price desc, created_at desc)
  where active = true;

create index if not exists idx_products_active_featured_created
  on public.products (featured desc, created_at desc)
  where active = true;

create index if not exists idx_products_owner_active_created
  on public.products (created_by, active, created_at desc);

create index if not exists idx_products_owner_category_created
  on public.products (created_by, category_id, created_at desc);

create index if not exists idx_products_owner_price_asc
  on public.products (created_by, price asc, created_at desc);

create index if not exists idx_products_created_by_affiliate
  on public.products (created_by, (trim(affiliate_url) <> ''), created_at desc);

create or replace function public.get_public_category_product_counts()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $fn_public_category_counts$
  select coalesce(
    jsonb_object_agg(sub.category_id::text, sub.active_count),
    '{}'::jsonb
  )
  from (
    select p.category_id, count(*)::bigint as active_count
    from public.products p
    inner join public.categories c on c.id = p.category_id and c.active = true
    where p.active = true
    group by p.category_id
  ) sub;
$fn_public_category_counts$;

grant execute on function public.get_public_category_product_counts() to anon, authenticated;

create or replace function public.search_public_products_page(
  p_search text default '',
  p_category_slug text default null,
  p_sort text default 'featured',
  p_limit integer default 24,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $fn_search_public_products_page$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 48);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_sort text := lower(trim(coalesce(p_sort, 'featured')));
  v_raw_slug text := lower(trim(coalesce(p_category_slug, '')));
  v_norm_slug text;
  v_category_id uuid := null;
  v_q text := trim(coalesce(p_search, ''));
  v_like text := '';
  v_tsq tsquery := null;
  v_total bigint := 0;
  v_items jsonb := '[]'::jsonb;
begin
  v_norm_slug := case v_raw_slug
    when 'ethnic-wear' then 'women'
    when 'bags-accessories' then 'accessories'
    when 'home-decor' then 'home-living'
    when 'kitchen-dining' then 'home-living'
    when 'tech-audio' then 'electronics'
    else v_raw_slug
  end;

  if v_norm_slug <> '' and v_norm_slug <> 'all' then
    select c.id
    into v_category_id
    from public.categories c
    where c.active = true and lower(c.slug) = v_norm_slug
    limit 1;

    if v_category_id is null then
      return jsonb_build_object(
        'items', '[]'::jsonb,
        'totalCount', 0,
        'limit', v_limit,
        'offset', v_offset
      );
    end if;
  end if;

  if v_q <> '' then
    v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_tsq := nullif(websearch_to_tsquery('simple', v_q)::text, '')::tsquery;
  end if;

  select count(*)::bigint
  into v_total
  from public.products p
  inner join public.categories c on c.id = p.category_id and c.active = true
  where p.active = true
    and (v_category_id is null or p.category_id = v_category_id)
    and (
      v_q = ''
      or (v_tsq is not null and p.search_vector @@ v_tsq)
      or p.name ilike v_like
      or p.slug ilike v_like
      or c.name ilike v_like
    );

  if v_sort = 'price-asc' then
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
    into v_items
    from (
      select
        p.id, p.name, p.slug, p.price, p.original_price, p.image_url,
        p.category_id, p.affiliate_url, p.active, p.featured,
        p.carousel_enabled, p.carousel_order, p.created_at, p.updated_at,
        jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug) as categories
      from public.products p
      inner join public.categories c on c.id = p.category_id and c.active = true
      where p.active = true
        and (v_category_id is null or p.category_id = v_category_id)
        and (
          v_q = ''
          or (v_tsq is not null and p.search_vector @@ v_tsq)
          or p.name ilike v_like
          or p.slug ilike v_like
          or c.name ilike v_like
        )
      order by p.price asc, p.created_at desc
      limit v_limit offset v_offset
    ) r;
  elsif v_sort = 'price-desc' then
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
    into v_items
    from (
      select
        p.id, p.name, p.slug, p.price, p.original_price, p.image_url,
        p.category_id, p.affiliate_url, p.active, p.featured,
        p.carousel_enabled, p.carousel_order, p.created_at, p.updated_at,
        jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug) as categories
      from public.products p
      inner join public.categories c on c.id = p.category_id and c.active = true
      where p.active = true
        and (v_category_id is null or p.category_id = v_category_id)
        and (
          v_q = ''
          or (v_tsq is not null and p.search_vector @@ v_tsq)
          or p.name ilike v_like
          or p.slug ilike v_like
          or c.name ilike v_like
        )
      order by p.price desc, p.created_at desc
      limit v_limit offset v_offset
    ) r;
  elsif v_sort = 'newest' then
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
    into v_items
    from (
      select
        p.id, p.name, p.slug, p.price, p.original_price, p.image_url,
        p.category_id, p.affiliate_url, p.active, p.featured,
        p.carousel_enabled, p.carousel_order, p.created_at, p.updated_at,
        jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug) as categories
      from public.products p
      inner join public.categories c on c.id = p.category_id and c.active = true
      where p.active = true
        and (v_category_id is null or p.category_id = v_category_id)
        and (
          v_q = ''
          or (v_tsq is not null and p.search_vector @@ v_tsq)
          or p.name ilike v_like
          or p.slug ilike v_like
          or c.name ilike v_like
        )
      order by p.created_at desc
      limit v_limit offset v_offset
    ) r;
  else
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
    into v_items
    from (
      select
        p.id, p.name, p.slug, p.price, p.original_price, p.image_url,
        p.category_id, p.affiliate_url, p.active, p.featured,
        p.carousel_enabled, p.carousel_order, p.created_at, p.updated_at,
        jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug) as categories
      from public.products p
      inner join public.categories c on c.id = p.category_id and c.active = true
      where p.active = true
        and (v_category_id is null or p.category_id = v_category_id)
        and (
          v_q = ''
          or (v_tsq is not null and p.search_vector @@ v_tsq)
          or p.name ilike v_like
          or p.slug ilike v_like
          or c.name ilike v_like
        )
      order by p.featured desc, p.created_at desc
      limit v_limit offset v_offset
    ) r;
  end if;

  return jsonb_build_object(
    'items', coalesce(v_items, '[]'::jsonb),
    'totalCount', coalesce(v_total, 0),
    'limit', v_limit,
    'offset', v_offset
  );
end;
$fn_search_public_products_page$;

grant execute on function public.search_public_products_page(text, text, text, integer, integer) to anon, authenticated;

create or replace function public.search_admin_products_page(
  p_filter_admin_id uuid default null,
  p_search text default '',
  p_category_id uuid default null,
  p_status text default 'all',
  p_affiliate text default 'all',
  p_sort text default 'newest',
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn_search_admin_products_page$
declare
  v_uid uuid;
  v_scope_owner uuid;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_status text := lower(trim(coalesce(p_status, 'all')));
  v_affiliate text := lower(trim(coalesce(p_affiliate, 'all')));
  v_sort text := lower(trim(coalesce(p_sort, 'newest')));
  v_q text := trim(coalesce(p_search, ''));
  v_like text := '';
  v_tsq tsquery := null;
  v_total bigint := 0;
  v_items jsonb := '[]'::jsonb;
begin
  v_uid := auth.uid();
  if v_uid is null or not public.is_admin() then
    raise exception 'Authenticated Owner or approved Admin session required';
  end if;

  if public.is_owner() then
    v_scope_owner := p_filter_admin_id;
  else
    v_scope_owner := v_uid;
  end if;

  if v_q <> '' then
    v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_tsq := nullif(websearch_to_tsquery('simple', v_q)::text, '')::tsquery;
  end if;

  select count(*)::bigint
  into v_total
  from public.products p
  left join public.categories c on c.id = p.category_id
  where (v_scope_owner is null or p.created_by = v_scope_owner)
    and (p_category_id is null or p.category_id = p_category_id)
    and (
      v_status = 'all'
      or (v_status = 'active' and p.active = true)
      or (v_status = 'draft' and p.active = false)
    )
    and (
      v_affiliate = 'all'
      or (v_affiliate = 'configured' and trim(coalesce(p.affiliate_url, '')) <> '')
      or (v_affiliate = 'pending' and trim(coalesce(p.affiliate_url, '')) = '')
    )
    and (
      v_q = ''
      or (v_tsq is not null and p.search_vector @@ v_tsq)
      or p.name ilike v_like
      or p.slug ilike v_like
      or p.description ilike v_like
      or coalesce(c.name, '') ilike v_like
    );

  if v_sort = 'price-asc' then
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
    into v_items
    from (
      select
        p.id, p.name, p.slug, p.description, p.price, p.original_price,
        p.image_url, p.image_urls, p.category_id, p.affiliate_url,
        p.active, p.featured, p.carousel_enabled, p.carousel_order,
        p.highlights, p.created_by, p.created_at, p.updated_at,
        jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug) as categories
      from public.products p
      left join public.categories c on c.id = p.category_id
      where (v_scope_owner is null or p.created_by = v_scope_owner)
        and (p_category_id is null or p.category_id = p_category_id)
        and (
          v_status = 'all'
          or (v_status = 'active' and p.active = true)
          or (v_status = 'draft' and p.active = false)
        )
        and (
          v_affiliate = 'all'
          or (v_affiliate = 'configured' and trim(coalesce(p.affiliate_url, '')) <> '')
          or (v_affiliate = 'pending' and trim(coalesce(p.affiliate_url, '')) = '')
        )
        and (
          v_q = ''
          or (v_tsq is not null and p.search_vector @@ v_tsq)
          or p.name ilike v_like
          or p.slug ilike v_like
          or p.description ilike v_like
          or coalesce(c.name, '') ilike v_like
        )
      order by p.price asc, p.created_at desc
      limit v_limit offset v_offset
    ) r;
  elsif v_sort = 'price-desc' then
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
    into v_items
    from (
      select
        p.id, p.name, p.slug, p.description, p.price, p.original_price,
        p.image_url, p.image_urls, p.category_id, p.affiliate_url,
        p.active, p.featured, p.carousel_enabled, p.carousel_order,
        p.highlights, p.created_by, p.created_at, p.updated_at,
        jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug) as categories
      from public.products p
      left join public.categories c on c.id = p.category_id
      where (v_scope_owner is null or p.created_by = v_scope_owner)
        and (p_category_id is null or p.category_id = p_category_id)
        and (
          v_status = 'all'
          or (v_status = 'active' and p.active = true)
          or (v_status = 'draft' and p.active = false)
        )
        and (
          v_affiliate = 'all'
          or (v_affiliate = 'configured' and trim(coalesce(p.affiliate_url, '')) <> '')
          or (v_affiliate = 'pending' and trim(coalesce(p.affiliate_url, '')) = '')
        )
        and (
          v_q = ''
          or (v_tsq is not null and p.search_vector @@ v_tsq)
          or p.name ilike v_like
          or p.slug ilike v_like
          or p.description ilike v_like
          or coalesce(c.name, '') ilike v_like
        )
      order by p.price desc, p.created_at desc
      limit v_limit offset v_offset
    ) r;
  else
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
    into v_items
    from (
      select
        p.id, p.name, p.slug, p.description, p.price, p.original_price,
        p.image_url, p.image_urls, p.category_id, p.affiliate_url,
        p.active, p.featured, p.carousel_enabled, p.carousel_order,
        p.highlights, p.created_by, p.created_at, p.updated_at,
        jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug) as categories
      from public.products p
      left join public.categories c on c.id = p.category_id
      where (v_scope_owner is null or p.created_by = v_scope_owner)
        and (p_category_id is null or p.category_id = p_category_id)
        and (
          v_status = 'all'
          or (v_status = 'active' and p.active = true)
          or (v_status = 'draft' and p.active = false)
        )
        and (
          v_affiliate = 'all'
          or (v_affiliate = 'configured' and trim(coalesce(p.affiliate_url, '')) <> '')
          or (v_affiliate = 'pending' and trim(coalesce(p.affiliate_url, '')) = '')
        )
        and (
          v_q = ''
          or (v_tsq is not null and p.search_vector @@ v_tsq)
          or p.name ilike v_like
          or p.slug ilike v_like
          or p.description ilike v_like
          or coalesce(c.name, '') ilike v_like
        )
      order by p.created_at desc
      limit v_limit offset v_offset
    ) r;
  end if;

  return jsonb_build_object(
    'items', coalesce(v_items, '[]'::jsonb),
    'totalCount', coalesce(v_total, 0),
    'limit', v_limit,
    'offset', v_offset
  );
end;
$fn_search_admin_products_page$;

revoke all on function public.search_admin_products_page(uuid, text, uuid, text, text, text, integer, integer) from public, anon;
grant execute on function public.search_admin_products_page(uuid, text, uuid, text, text, text, integer, integer) to authenticated;

create or replace function public.bulk_upsert_products_json(
  p_items jsonb,
  p_mode text default 'create_or_skip'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn_bulk_upsert_products_json$
declare
  v_uid uuid;
  v_is_owner boolean;
  v_mode text := lower(trim(coalesce(p_mode, 'create_or_skip')));
  v_item jsonb;
  v_idx integer := 0;
  v_existing_id uuid;
  v_existing_owner uuid;
  v_name text;
  v_slug text;
  v_description text;
  v_price numeric(12, 2);
  v_original_price numeric(12, 2);
  v_category_id uuid;
  v_affiliate_url text;
  v_active boolean;
  v_featured boolean;
  v_image_urls text[];
  v_primary_image text;
  v_highlights text[];
  v_inserted integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_errors jsonb := '[]'::jsonb;
begin
  v_uid := auth.uid();
  if v_uid is null or not public.is_admin() then
    raise exception 'Authenticated Owner or approved Admin session required';
  end if;

  v_is_owner := public.is_owner();

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Bulk product payload must be a JSON array';
  end if;

  if jsonb_array_length(p_items) > 500 then
    raise exception 'Maximum 500 items per transactional bulk batch';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_idx := v_idx + 1;
    v_name := trim(coalesce(v_item->>'name', ''));
    v_slug := lower(trim(coalesce(v_item->>'slug', '')));
    v_description := trim(coalesce(v_item->>'description', ''));
    v_affiliate_url := trim(coalesce(v_item->>'affiliateUrl', ''));
    v_active := coalesce((v_item->>'active')::boolean, true);
    v_featured := coalesce((v_item->>'featured')::boolean, false);

    if v_name = '' or v_slug = '' then
      raise exception 'Bulk validation failed at item %: name and slug are required', v_idx;
    end if;

    v_price := (v_item->>'price')::numeric(12, 2);
    if v_price is null or v_price <= 0 then
      raise exception 'Bulk validation failed at item % (%): price must be > 0', v_idx, v_slug;
    end if;

    if nullif(trim(coalesce(v_item->>'originalPrice', '')), '') is not null then
      v_original_price := (v_item->>'originalPrice')::numeric(12, 2);
      if v_original_price <= v_price then
        raise exception 'Bulk validation failed at item % (%): original price must exceed selling price', v_idx, v_slug;
      end if;
    else
      v_original_price := null;
    end if;

    if v_affiliate_url <> '' and v_affiliate_url !~* '^https://[a-z0-9.-]+\.[a-z]{2,}(/|$|\?|#)' then
      raise exception 'Bulk validation failed at item % (%): invalid https affiliate URL', v_idx, v_slug;
    end if;

    v_category_id := (v_item->>'categoryId')::uuid;
    if v_category_id is null or not exists (select 1 from public.categories c where c.id = v_category_id) then
      raise exception 'Bulk validation failed at item % (%): categoryId not found', v_idx, v_slug;
    end if;

    select coalesce(array_agg(trim(val)), '{}')
    into v_image_urls
    from jsonb_array_elements_text(coalesce(v_item->'images', '[]'::jsonb)) as t(val)
    where trim(val) <> '';

    if coalesce(array_length(v_image_urls, 1), 0) = 0 then
      v_primary_image := trim(coalesce(v_item->>'imageUrl', ''));
      if v_primary_image <> '' then
        v_image_urls := array[v_primary_image];
      end if;
    else
      v_primary_image := v_image_urls[1];
    end if;

    select coalesce(array_agg(trim(val)), '{}')
    into v_highlights
    from jsonb_array_elements_text(coalesce(v_item->'highlights', '[]'::jsonb)) as t(val)
    where trim(val) <> '';

    select p.id, p.created_by
    into v_existing_id, v_existing_owner
    from public.products p
    where lower(p.slug) = v_slug
    limit 1;

    if v_existing_id is not null then
      if v_mode = 'create_or_skip' then
        v_skipped := v_skipped + 1;
        v_errors := v_errors || jsonb_build_object(
          'row', v_idx,
          'slug', v_slug,
          'status', 'skipped_duplicate'
        );
      else
        if not v_is_owner and v_existing_owner is distinct from v_uid then
          raise exception 'Access denied at item % (%): belongs to another Admin workspace', v_idx, v_slug;
        end if;

        update public.products
        set
          name = v_name,
          description = case when v_description <> '' then v_description else description end,
          price = v_price,
          original_price = v_original_price,
          category_id = v_category_id,
          affiliate_url = case when v_affiliate_url <> '' then v_affiliate_url else affiliate_url end,
          image_url = case when v_primary_image <> '' then v_primary_image else image_url end,
          image_urls = case when coalesce(array_length(v_image_urls, 1), 0) > 0 then v_image_urls else image_urls end,
          highlights = case when coalesce(array_length(v_highlights, 1), 0) > 0 then v_highlights else highlights end,
          active = v_active,
          featured = v_featured,
          updated_at = now()
        where id = v_existing_id;

        v_updated := v_updated + 1;
      end if;
    else
      insert into public.products (
        name, slug, description, price, original_price,
        image_url, image_urls, category_id, affiliate_url,
        active, featured, highlights, created_by
      ) values (
        v_name, v_slug, v_description, v_price, v_original_price,
        coalesce(v_primary_image, ''), coalesce(v_image_urls, '{}'),
        v_category_id, v_affiliate_url,
        v_active, v_featured, coalesce(v_highlights, '{}'), v_uid
      );
      v_inserted := v_inserted + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'insertedCount', v_inserted,
    'updatedCount', v_updated,
    'skippedCount', v_skipped,
    'details', v_errors
  );
end;
$fn_bulk_upsert_products_json$;

revoke all on function public.bulk_upsert_products_json(jsonb, text) from public, anon;
grant execute on function public.bulk_upsert_products_json(jsonb, text) to authenticated;

create or replace function public.bulk_update_products_json(
  p_product_ids uuid[],
  p_action text,
  p_category_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn_bulk_update_products_json$
declare
  v_uid uuid;
  v_is_owner boolean;
  v_action text := lower(trim(coalesce(p_action, '')));
  v_updated integer := 0;
begin
  v_uid := auth.uid();
  if v_uid is null or not public.is_admin() then
    raise exception 'Authenticated Owner or approved Admin session required';
  end if;

  if p_product_ids is null or coalesce(array_length(p_product_ids, 1), 0) = 0 then
    return jsonb_build_object('updatedCount', 0);
  end if;

  if array_length(p_product_ids, 1) > 1000 then
    raise exception 'Maximum 1000 product IDs per bulk update transaction';
  end if;

  v_is_owner := public.is_owner();

  if v_action = 'activate' then
    update public.products
    set active = true, updated_at = now()
    where id = any(p_product_ids)
      and (v_is_owner or created_by = v_uid);
    get diagnostics v_updated = row_count;
  elsif v_action = 'deactivate' then
    update public.products
    set active = false, updated_at = now()
    where id = any(p_product_ids)
      and (v_is_owner or created_by = v_uid);
    get diagnostics v_updated = row_count;
  elsif v_action = 'assign_category' then
    if p_category_id is null or not exists (select 1 from public.categories c where c.id = p_category_id) then
      raise exception 'Target category does not exist';
    end if;
    update public.products
    set category_id = p_category_id, updated_at = now()
    where id = any(p_product_ids)
      and (v_is_owner or created_by = v_uid);
    get diagnostics v_updated = row_count;
  else
    raise exception 'Unsupported bulk action: %', v_action;
  end if;

  return jsonb_build_object('updatedCount', v_updated);
end;
$fn_bulk_update_products_json$;

revoke all on function public.bulk_update_products_json(uuid[], text, uuid) from public, anon;
grant execute on function public.bulk_update_products_json(uuid[], text, uuid) to authenticated;

create or replace function public.export_workspace_products_batch(
  p_filter_admin_id uuid default null,
  p_search text default '',
  p_category_id uuid default null,
  p_status text default 'all',
  p_affiliate text default 'all',
  p_limit integer default 500,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn_export_workspace_products_batch$
declare
  v_uid uuid;
  v_scope_owner uuid;
  v_limit integer := least(greatest(coalesce(p_limit, 500), 1), 1000);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_status text := lower(trim(coalesce(p_status, 'all')));
  v_affiliate text := lower(trim(coalesce(p_affiliate, 'all')));
  v_q text := trim(coalesce(p_search, ''));
  v_like text := '';
  v_tsq tsquery := null;
  v_items jsonb := '[]'::jsonb;
begin
  v_uid := auth.uid();
  if v_uid is null or not public.is_admin() then
    raise exception 'Authenticated Owner or approved Admin session required';
  end if;

  if public.is_owner() then
    v_scope_owner := p_filter_admin_id;
  else
    v_scope_owner := v_uid;
  end if;

  if v_q <> '' then
    v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_tsq := nullif(websearch_to_tsquery('simple', v_q)::text, '')::tsquery;
  end if;

  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
  into v_items
  from (
    select
      p.id, p.name, p.slug, p.description, p.price, p.original_price,
      p.image_url, p.image_urls, p.category_id,
      coalesce(c.name, '') as category_name,
      coalesce(c.slug, '') as category_slug,
      p.affiliate_url, p.active, p.featured, p.highlights,
      p.created_by, p.created_at, p.updated_at
    from public.products p
    left join public.categories c on c.id = p.category_id
    where (v_scope_owner is null or p.created_by = v_scope_owner)
      and (p_category_id is null or p.category_id = p_category_id)
      and (
        v_status = 'all'
        or (v_status = 'active' and p.active = true)
        or (v_status = 'draft' and p.active = false)
      )
      and (
        v_affiliate = 'all'
        or (v_affiliate = 'configured' and trim(coalesce(p.affiliate_url, '')) <> '')
        or (v_affiliate = 'pending' and trim(coalesce(p.affiliate_url, '')) = '')
      )
      and (
        v_q = ''
        or (v_tsq is not null and p.search_vector @@ v_tsq)
        or p.name ilike v_like
        or p.slug ilike v_like
        or p.description ilike v_like
        or coalesce(c.name, '') ilike v_like
      )
    order by p.created_at desc, p.id desc
    limit v_limit offset v_offset
  ) r;

  return coalesce(v_items, '[]'::jsonb);
end;
$fn_export_workspace_products_batch$;

revoke all on function public.export_workspace_products_batch(uuid, text, uuid, text, text, integer, integer) from public, anon;
grant execute on function public.export_workspace_products_batch(uuid, text, uuid, text, text, integer, integer) to authenticated;

notify pgrst, 'reload schema';
