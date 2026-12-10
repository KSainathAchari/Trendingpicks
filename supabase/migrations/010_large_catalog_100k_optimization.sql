-- Trending Picks — Migration 010: Large Catalog (10k-100k+) Indexes, FTS Search, Pagination & Transactional Bulk RPCs
-- Non-destructive, idempotent SQL migration for Supabase PostgreSQL.
-- Preserves all existing tables, rows, RLS policies, Owner/Admin/User roles,
-- affiliate URLs, per-Admin workspace isolation, and customer wishlists.

create extension if not exists pg_trgm;

-- ============================================================================
-- 1. WEIGHTED FULL-TEXT SEARCH VECTOR & TRIGGER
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

-- ============================================================================
-- 2. HIGH-SCALE INDEXES (10,000 - 100,000+ PRODUCTS)
-- ============================================================================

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

-- ============================================================================
-- 3. PUBLIC CATEGORY COUNTS & PAGINATED STOREFRONT SEARCH RPCs
-- ============================================================================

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
  -- Resolve legacy slug aliases identically to client normalizeCategorySlug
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
    -- 'featured' & 'rating-desc' both sort featured/newest deterministically using partial index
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

-- ============================================================================
-- 4. ADMIN WORKSPACE PAGINATED SEARCH & FILTERING RPC (STRICTLY ISOLATED)
-- ============================================================================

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

-- ============================================================================
-- 5. TRANSACTIONAL BULK IMPORT / UPDATE / EXPORT RPCs (OWNER & ADMIN SCOPED)
-- ============================================================================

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
