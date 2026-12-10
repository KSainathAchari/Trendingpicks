-- Trending Picks — Multi-Image Gallery, Persistent Carousel, Admin Activity Logs & Storage
-- Safe, idempotent, non-destructive PostgreSQL migration for new Supabase databases.
-- Run AFTER 001_initial_schema.sql and 002_admin_profiles_and_roles.sql.

-- 1. MULTI-IMAGE GALLERY & HOMEPAGE CAROUSEL COLUMNS ON PUBLIC.PRODUCTS
alter table public.products
  add column if not exists image_urls text[] not null default '{}',
  add column if not exists carousel_enabled boolean not null default false,
  add column if not exists carousel_order integer;

update public.products
set image_urls = array[image_url]
where coalesce(array_length(image_urls, 1), 0) = 0
  and trim(coalesce(image_url, '')) <> '';

create index if not exists idx_products_carousel
  on public.products (active, carousel_enabled, carousel_order asc nulls last, created_at desc);

-- 2. ADMIN ACTIVITY LOGS TABLE (append-only audit trail for Admin Dashboard actions)
create table if not exists public.admin_activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users (id) on delete set null,
  actor_name text not null default '',
  actor_email text not null default '',
  actor_role text not null check (actor_role in ('admin', 'super_admin')),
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

-- Enforce authenticated actor identity and verified role from public.admin_users on insert
create or replace function public.enforce_admin_activity_log_actor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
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
    and au.role in ('admin', 'super_admin')
  limit 1;

  if v_role is null then
    raise exception 'Only authorized administrators can write activity logs';
  end if;

  select up.full_name, up.email
  into v_full_name, v_email
  from public.user_profiles up
  where up.user_id = v_uid
  limit 1;

  new.actor_user_id := v_uid;
  new.actor_role := v_role;
  new.actor_name := coalesce(nullif(trim(new.actor_name), ''), nullif(trim(v_full_name), ''), nullif(trim(v_email), ''), 'Administrator');
  new.actor_email := coalesce(nullif(trim(new.actor_email), ''), nullif(trim(v_email), ''), '');
  new.action := left(trim(coalesce(new.action, '')), 160);
  new.target_name := left(trim(coalesce(new.target_name, '')), 240);
  new.details := left(trim(coalesce(new.details, '')), 500);

  return new;
end;
$$;

revoke all on function public.enforce_admin_activity_log_actor() from public, anon, authenticated;

drop trigger if exists trg_admin_activity_logs_actor on public.admin_activity_logs;
create trigger trg_admin_activity_logs_actor
  before insert on public.admin_activity_logs
  for each row
  execute function public.enforce_admin_activity_log_actor();

alter table public.admin_activity_logs enable row level security;

revoke all on table public.admin_activity_logs from public, anon;
grant select, insert on table public.admin_activity_logs to authenticated;

drop policy if exists "Admins can view admin activity logs" on public.admin_activity_logs;
create policy "Admins can view admin activity logs"
  on public.admin_activity_logs
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admins can append own activity logs" on public.admin_activity_logs;
create policy "Admins can append own activity logs"
  on public.admin_activity_logs
  for insert
  to authenticated
  with check (public.is_admin());

-- 3. SUPABASE STORAGE BUCKET FOR PRODUCT GALLERY & CATEGORY IMAGES
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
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
end $$;

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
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
      with check (bucket_id = 'product-images' and public.is_admin());

    drop policy if exists "Admins can update product images" on storage.objects;
    create policy "Admins can update product images"
      on storage.objects
      for update
      to authenticated
      using (bucket_id = 'product-images' and public.is_admin())
      with check (bucket_id = 'product-images' and public.is_admin());

    drop policy if exists "Admins can delete product images" on storage.objects;
    create policy "Admins can delete product images"
      on storage.objects
      for delete
      to authenticated
      using (bucket_id = 'product-images' and public.is_admin());
  end if;
exception
  when insufficient_privilege then
    null;
end $$;

-- 4. ENABLE SUPABASE REALTIME FOR LIVE ANALYTICS & CATALOG UPDATES
do $$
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
  end if;
exception
  when others then
    null;
end $$;
