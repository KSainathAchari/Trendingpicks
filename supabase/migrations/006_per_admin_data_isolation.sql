-- Trending Picks — Migration 006: Strict Per-Admin Data Isolation & Owner Oversight
-- Non-destructive upgrade: preserves all existing categories, products, images, clicks, logs, and accounts.
-- Role & Workspace Model:
--   owner : Permanent website owner — views/manages ALL Admin workspaces, sees product creators, filters by Admin, retains exclusive approvals/revocations.
--   admin : Owner-approved Admin — strict workspace isolation; can read/create/edit/delete ONLY their own products, images, affiliate URLs, logs, and click analytics.
--   user  : Storefront customer — browses active storefront picks and uses Meesho affiliate links; zero access to private Admin data.

-- ============================================================================
-- 1. OWNER HELPER & ADDITIVE OWNERSHIP COLUMNS
-- ============================================================================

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

alter table public.categories
  add column if not exists created_by uuid references auth.users (id) on delete set null;

create index if not exists idx_categories_created_by
  on public.categories (created_by);

alter table public.products
  add column if not exists created_by uuid references auth.users (id) on delete set null;

create index if not exists idx_products_created_by
  on public.products (created_by, created_at desc);

alter table public.click_analytics
  add column if not exists product_owner_id uuid references auth.users (id) on delete set null;

create index if not exists idx_click_analytics_product_owner_id
  on public.click_analytics (product_owner_id, clicked_at desc);

-- ============================================================================
-- 2. SAFE NON-DESTRUCTIVE BACKFILL OF EXISTING LEGACY DATA TO OWNER
-- ============================================================================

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
  else
    update public.click_analytics ca
    set product_owner_id = p.created_by
    from public.products p
    where ca.product_id = p.id
      and ca.product_owner_id is null
      and p.created_by is not null;
  end if;
end
$blk_backfill_isolation_ownership$;

-- ============================================================================
-- 3. DATABASE-LEVEL OWNERSHIP TRIGGERS & ATTRIBUTION SYNC
-- ============================================================================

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

  -- UPDATE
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

  -- UPDATE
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

-- ============================================================================
-- 4. WORKSPACE-SCOPED ADMIN QUERY RPCS
-- ============================================================================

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

-- ============================================================================
-- 5. STRICT ROW LEVEL SECURITY (RLS) ISOLATION POLICIES
-- ============================================================================

-- 5A. Products RLS
drop policy if exists "Admins can read all products" on public.products;
drop policy if exists "Admins can insert products" on public.products;
drop policy if exists "Admins can update products" on public.products;
drop policy if exists "Admins can delete products" on public.products;
drop policy if exists "Owner or product creator can read products" on public.products;
drop policy if exists "Owner or product creator can insert products" on public.products;
drop policy if exists "Owner or product creator can update own products" on public.products;
drop policy if exists "Owner or product creator can delete own products" on public.products;

-- Public storefront reads active products across all Admins (without exposing Admin PII)
drop policy if exists "Public can read active products" on public.products;
create policy "Public can read active products"
  on public.products
  for select
  to anon, authenticated
  using (active = true);

create policy "Owner or product creator can read products"
  on public.products
  for select
  to authenticated
  using (
    public.is_owner()
    or (public.is_admin() and created_by = auth.uid())
  );

create policy "Owner or product creator can insert products"
  on public.products
  for insert
  to authenticated
  with check (
    public.is_owner()
    or (
      public.is_admin()
      and (created_by is null or created_by = auth.uid())
    )
  );

create policy "Owner or product creator can update own products"
  on public.products
  for update
  to authenticated
  using (
    public.is_owner()
    or (public.is_admin() and created_by = auth.uid())
  )
  with check (
    public.is_owner()
    or (public.is_admin() and created_by = auth.uid())
  );

create policy "Owner or product creator can delete own products"
  on public.products
  for delete
  to authenticated
  using (
    public.is_owner()
    or (public.is_admin() and created_by = auth.uid())
  );

-- 5B. Categories RLS
drop policy if exists "Admins can read all categories" on public.categories;
drop policy if exists "Admins can insert categories" on public.categories;
drop policy if exists "Admins can update categories" on public.categories;
drop policy if exists "Admins can delete categories" on public.categories;
drop policy if exists "Owner or category creator can read categories" on public.categories;
drop policy if exists "Owner or category creator can insert categories" on public.categories;
drop policy if exists "Owner or category creator can update own categories" on public.categories;
drop policy if exists "Owner or category creator can delete own categories" on public.categories;

create policy "Owner or category creator can read categories"
  on public.categories
  for select
  to authenticated
  using (
    public.is_owner()
    or (public.is_admin() and created_by = auth.uid())
  );

create policy "Owner or category creator can insert categories"
  on public.categories
  for insert
  to authenticated
  with check (
    public.is_owner()
    or (
      public.is_admin()
      and (created_by is null or created_by = auth.uid())
    )
  );

create policy "Owner or category creator can update own categories"
  on public.categories
  for update
  to authenticated
  using (
    public.is_owner()
    or (public.is_admin() and created_by = auth.uid())
  )
  with check (
    public.is_owner()
    or (public.is_admin() and created_by = auth.uid())
  );

create policy "Owner or category creator can delete own categories"
  on public.categories
  for delete
  to authenticated
  using (
    public.is_owner()
    or (public.is_admin() and created_by = auth.uid())
  );

-- 5C. Click Analytics RLS (strictly isolated to Owner or owning Admin)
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

-- 5D. Admin Activity Logs RLS (Owner reads all; Admin reads strictly own actor_user_id)
drop policy if exists "Admins can view admin activity logs" on public.admin_activity_logs;
drop policy if exists "Owner or actor can view admin activity logs" on public.admin_activity_logs;

create policy "Owner or actor can view admin activity logs"
  on public.admin_activity_logs
  for select
  to authenticated
  using (
    public.is_owner()
    or (public.is_admin() and actor_user_id = auth.uid())
  );

-- 5E. Admin Users & User Profiles RLS (strictly own row or Owner oversight; prevent Admin 1 inspecting Admin 2/customers)
drop policy if exists "Authenticated user can view own profile" on public.user_profiles;
drop policy if exists "User can view own profile and Owner views all" on public.user_profiles;

create policy "User can view own profile and Owner views all"
  on public.user_profiles
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_owner());

drop policy if exists "Authenticated user can view own or admin records" on public.admin_users;
drop policy if exists "User can view own admin record and Owner views all" on public.admin_users;

create policy "User can view own admin record and Owner views all"
  on public.admin_users
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_owner());

-- 5F. Storage Bucket RLS (public image reads preserved; Admin writes/deletes isolated to own uploads/folder)
do $blk_storage_isolation_policies$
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
$blk_storage_isolation_policies$;

notify pgrst, 'reload schema';
