-- Trending Picks — Migration 009: High-Scale Performance Indexes & Summary RPCs
-- Non-destructive, idempotent SQL migration for Supabase PostgreSQL.
-- Preserves all existing tables, rows, RLS policies, Owner/Admin/User roles,
-- per-Admin workspace isolation, and per-Customer wishlist isolation.

create extension if not exists pg_trgm;

-- ============================================================================
-- 1. PARTIAL, COMPOSITE & TRIGRAM SEARCH INDEXES
-- ============================================================================

-- Fast newest-first active product browsing without scanning inactive drafts
create index if not exists idx_products_active_only_created_at
  on public.products (created_at desc)
  where active = true;

-- Fast category-filtered active storefront product queries
create index if not exists idx_products_active_category_created
  on public.products (category_id, created_at desc)
  where active = true;

-- Fast slug lookup for direct product detail links
create index if not exists idx_products_active_slug
  on public.products (slug)
  where active = true;

-- Fast trigram search across thousands of products and categories
create index if not exists idx_products_name_trgm
  on public.products using gin (name gin_trgm_ops);

create index if not exists idx_products_description_trgm
  on public.products using gin (description gin_trgm_ops);

create index if not exists idx_categories_name_trgm
  on public.categories using gin (name gin_trgm_ops);

-- Fast per-product and per-workspace click analytics aggregation
create index if not exists idx_click_analytics_product_clicked
  on public.click_analytics (product_id, clicked_at desc);

create index if not exists idx_click_analytics_owner_product_clicked
  on public.click_analytics (product_owner_id, product_id, clicked_at desc);

-- Fast actor-scoped audit log queries for per-Admin workspaces
create index if not exists idx_admin_activity_logs_actor_created
  on public.admin_activity_logs (actor_user_id, created_at desc);

-- ============================================================================
-- 2. SINGLE-ROUNDTRIP WORKSPACE AGGREGATION RPCS (STRICTLY RLS/ROLE SCOPED)
-- ============================================================================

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

notify pgrst, 'reload schema';
