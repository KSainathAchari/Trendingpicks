-- Trending Picks — Step 4 Initial Supabase Schema
-- Safe, idempotent, non-destructive PostgreSQL migration.
-- No existing tables are dropped, and no fake products or fake affiliate URLs are inserted.

create extension if not exists pgcrypto;

-- 1. CATEGORIES TABLE
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text not null default '',
  image_url text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_categories_active
  on public.categories (active);

-- 2. PRODUCTS TABLE
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text not null default '',
  price numeric(12, 2) not null check (price > 0),
  original_price numeric(12, 2) check (original_price is null or original_price > price),
  image_url text not null default '',
  category_id uuid not null references public.categories (id) on delete restrict,
  affiliate_url text not null check (affiliate_url = '' or affiliate_url ~* '^https://'),
  active boolean not null default true,
  featured boolean not null default true,
  highlights text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_products_category_id
  on public.products (category_id);

create index if not exists idx_products_active_created_at
  on public.products (active, created_at desc);

-- Automatically maintain updated_at on product (and profile) updates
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

drop trigger if exists trg_products_set_updated_at on public.products;
create trigger trg_products_set_updated_at
  before update on public.products
  for each row
  execute function public.set_updated_at();

-- 3. ADMIN_USERS TABLE (linked to Supabase Auth users; never stores plain-text passwords)
create table if not exists public.admin_users (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  role text not null default 'admin' check (role in ('admin', 'super_admin')),
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_users_user_id
  on public.admin_users (user_id);

-- Helper used by RLS policies to verify an authenticated administrator
create or replace function public.is_admin()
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
      and au.role in ('admin', 'super_admin')
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 4. CLICK_ANALYTICS TABLE
create table if not exists public.click_analytics (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  clicked_at timestamptz not null default now(),
  source text not null default 'product_details' check (length(trim(source)) between 1 and 64)
);

create index if not exists idx_click_analytics_product_id
  on public.click_analytics (product_id);

create index if not exists idx_click_analytics_clicked_at
  on public.click_analytics (clicked_at desc);

-- Controlled RPC for recording Buy on Meesho clicks without exposing direct table inserts or reads
create or replace function public.record_affiliate_click(
  p_product_id uuid,
  p_source text default 'product_details'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_click_id uuid;
  v_clean_source text;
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

  if not exists (
    select 1
    from public.products p
    where p.id = p_product_id
      and p.active = true
  ) then
    raise exception 'Active product not found for affiliate click tracking';
  end if;

  insert into public.click_analytics (product_id, source)
  values (p_product_id, v_clean_source)
  returning id into v_click_id;

  return v_click_id;
end;
$$;

revoke all on function public.record_affiliate_click(uuid, text) from public;
grant execute on function public.record_affiliate_click(uuid, text) to anon, authenticated;

-- 5. ROW LEVEL SECURITY (RLS)
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.admin_users enable row level security;
alter table public.click_analytics enable row level security;

-- Categories RLS & table privileges
grant usage on schema public to anon, authenticated;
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
create policy "Admins can read all categories"
  on public.categories
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admins can insert categories" on public.categories;
create policy "Admins can insert categories"
  on public.categories
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "Admins can update categories" on public.categories;
create policy "Admins can update categories"
  on public.categories
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins can delete categories" on public.categories;
create policy "Admins can delete categories"
  on public.categories
  for delete
  to authenticated
  using (public.is_admin());

-- Products RLS & table privileges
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
create policy "Admins can read all products"
  on public.products
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admins can insert products" on public.products;
create policy "Admins can insert products"
  on public.products
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "Admins can update products" on public.products;
create policy "Admins can update products"
  on public.products
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins can delete products" on public.products;
create policy "Admins can delete products"
  on public.products
  for delete
  to authenticated
  using (public.is_admin());

-- Admin users RLS policies (users can only verify their own membership; cannot self-promote)
revoke all on table public.admin_users from public, anon;
grant select on table public.admin_users to authenticated;

drop policy if exists "Authenticated user can view own admin record" on public.admin_users;
create policy "Authenticated user can view own admin record"
  on public.admin_users
  for select
  to authenticated
  using (user_id = auth.uid());

-- Click analytics RLS & table privileges (admins read only; all public writes go strictly through record_affiliate_click RPC)
revoke all on table public.click_analytics from public, anon;
revoke insert, update, delete on table public.click_analytics from authenticated;
grant select on table public.click_analytics to authenticated;

drop policy if exists "Public can record clicks for active products" on public.click_analytics;
drop policy if exists "Admins can read click analytics" on public.click_analytics;
create policy "Admins can read click analytics"
  on public.click_analytics
  for select
  to authenticated
  using (public.is_admin());

-- 6. SAFE DEPARTMENT CATEGORIES SEED (no fake products or fake affiliate links)
insert into public.categories (name, slug, description, image_url, active)
values
  ('Women', 'women', 'Handloom kurtis, festive ethnic ensembles, and everyday silhouettes curated for effortless style.', '', true),
  ('Men', 'men', 'Tailored cotton-linen shirts, casual staples, and smart everyday wardrobe essentials.', '', true),
  ('Kids', 'kids', 'Soft organic cotton co-ords, playful everyday outfits, and comfortable children’s wear.', '', true),
  ('Beauty', 'beauty', 'Botanical skincare serums, daily moisturizers, and minimalist self-care essentials.', '', true),
  ('Electronics', 'electronics', 'Compact wireless audio, smart desk gear, and practical everyday tech accessories.', '', true),
  ('Home & Living', 'home-living', 'Warm ceramic lighting, stoneware tabletop vases, and space-saving kitchen organizers.', '', true),
  ('Footwear', 'footwear', 'Suede loafers, daily flats, and comfortable slip-ons suited for work and weekends.', '', true),
  ('Accessories', 'accessories', 'Structured crossbody bags, totes, eyewear, and everyday carry essentials.', '', true)
on conflict (slug) do nothing;
