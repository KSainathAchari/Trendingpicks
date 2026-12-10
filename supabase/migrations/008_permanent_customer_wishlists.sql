-- Trending Picks — Migration 008: Permanent User-Specific Wishlist Persistence
-- Safe, idempotent, non-destructive PostgreSQL migration.
-- Preserves all existing tables, products, categories, wishlists, approvals, and workspaces.
--
-- Features:
--   1. Ensures public.customer_wishlists exists with id, user_id (auth.users FK), product_id (products FK), created_at.
--   2. Enforces unique (user_id, product_id) to prevent duplicates.
--   3. Enforces trigger + RLS so each user manages only their own rows, cannot reassign user_id, and Owner retains full oversight.
--   4. Enables REPLICA IDENTITY FULL and supabase_realtime on public.customer_wishlists for multi-device/multi-tab sync.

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

-- Enforce authenticated user ownership and block user_id spoofing or reassignment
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

-- Strict Row Level Security (Users isolated; Owner retains full admin access; UPDATE revoked)
alter table public.customer_wishlists enable row level security;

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

-- Support multi-device & multi-tab Realtime sync (including DELETE events)
alter table public.customer_wishlists replica identity full;

do $blk_wishlist_realtime$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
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
$blk_wishlist_realtime$;

notify pgrst, 'reload schema';
