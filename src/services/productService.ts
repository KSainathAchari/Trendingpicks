import type { SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseClient } from '../lib/supabase.ts';
import type { LiveProductCounts, Product, SortOption } from '../types/catalog.ts';
import { getHeroCarouselProducts, normalizeCategorySlug } from '../utils/catalog.ts';
import {
  getCardThumbnailUrl,
  MAX_PRODUCT_IMAGES,
  normalizeProductImages,
} from '../utils/productImages.ts';
import {
  dedupeInFlight,
  storefrontCache,
  withRetryAndTimeout,
} from '../utils/requestResilience.ts';
import { isMissingColumnError } from './supabaseErrors.ts';

export interface ProductRow {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  price: number | string;
  original_price?: number | string | null;
  image_url?: string | null;
  image_urls?: string[] | null;
  category_id: string;
  affiliate_url: string;
  active?: boolean | null;
  featured?: boolean | null;
  carousel_enabled?: boolean | null;
  carousel_order?: number | null;
  highlights?: string[] | null;
  created_by?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  categories?:
    | { id?: string; name?: string; slug?: string }
    | Array<{ id?: string; name?: string; slug?: string }>
    | null;
}

export interface ProductWriteInput {
  name: string;
  slug: string;
  description: string;
  price: number;
  originalPrice?: number;
  images: string[];
  categoryId: string;
  affiliateUrl: string;
  active: boolean;
  featured: boolean;
  carouselEnabled?: boolean;
  carouselOrder?: number | null;
  highlights: string[];
}

export interface PaginatedProductsResult {
  items: Product[];
  totalCount: number;
  limit: number;
  offset: number;
}

export interface BulkImportItemPayload {
  name: string;
  slug: string;
  description: string;
  price: number;
  originalPrice?: number;
  categoryId: string;
  affiliateUrl: string;
  images: string[];
  highlights: string[];
  active: boolean;
  featured: boolean;
}

export interface BulkUpsertResult {
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  details: Array<{ row?: number; slug?: string; status?: string }>;
}

export type BulkUpdateAction = 'activate' | 'deactivate' | 'assign_category';

export interface WorkspaceExportRow {
  id: string;
  name: string;
  slug: string;
  description: string;
  price: number;
  originalPrice?: number;
  categoryId: string;
  categoryName: string;
  categorySlug: string;
  affiliateUrl: string;
  active: boolean;
  featured: boolean;
  images: string[];
  highlights: string[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export function mapProductRow(row: ProductRow): Product {
  const categoryRel = Array.isArray(row.categories)
    ? row.categories[0]
    : row.categories;
  const price = Math.round(Number(row.price) || 0);
  const parsedOriginal =
    row.original_price !== null && row.original_price !== undefined
      ? Math.round(Number(row.original_price))
      : undefined;
  const affiliateUrl = (row.affiliate_url ?? '').trim();
  const createdAt = row.created_at ?? new Date().toISOString();
  const updatedAtRaw = row.updated_at ?? createdAt;

  const images = normalizeProductImages(row.image_url, row.image_urls, MAX_PRODUCT_IMAGES);
  const primaryImage = images[0] ?? '';

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description ?? '',
    price,
    originalPrice:
      parsedOriginal && parsedOriginal > price ? parsedOriginal : undefined,
    image: primaryImage,
    images,
    imageAlt: row.name,
    category: categoryRel?.name ?? 'Curated Pick',
    categoryId: row.category_id,
    affiliateUrl,
    active: row.active ?? true,
    rating: 4.6,
    reviewCount: 0,
    highlights: Array.isArray(row.highlights) ? row.highlights : [],
    fallbackIllustration: 'ceramic-vase',
    isSample: affiliateUrl.length === 0,
    featured: row.featured ?? true,
    carouselEnabled: row.carousel_enabled ?? false,
    carouselOrder:
      typeof row.carousel_order === 'number' ? row.carousel_order : null,
    createdBy: row.created_by ?? null,
    createdAt,
    updatedAt: updatedAtRaw.slice(0, 10),
  };
}

// Lightweight card projection for 10k-100k storefront listings (omits description, highlights, image_urls, created_by).
export const PUBLIC_PRODUCT_CARD_SELECT =
  'id, name, slug, price, original_price, image_url, category_id, affiliate_url, active, featured, carousel_enabled, carousel_order, created_at, updated_at, categories(id, name, slug)';

// Lightweight 5-slide hero carousel projection includes description for slide copy while omitting image_urls, highlights, and created_by.
export const HERO_CAROUSEL_PRODUCT_SELECT =
  'id, name, slug, description, price, original_price, image_url, category_id, affiliate_url, active, featured, created_at, updated_at, categories(id, name, slug)';

// Full product detail projection omits created_by so visitor responses carry zero internal Admin metadata.
export const PUBLIC_PRODUCT_SELECT =
  'id, name, slug, description, price, original_price, image_url, image_urls, category_id, affiliate_url, active, featured, carousel_enabled, carousel_order, highlights, created_at, updated_at, categories(id, name, slug)';

// Admin/Owner query includes created_by for strict per-Admin workspace isolation & Owner attribution.
const ADMIN_PRODUCT_SELECT =
  'id, name, slug, description, price, original_price, image_url, image_urls, category_id, affiliate_url, active, featured, carousel_enabled, carousel_order, highlights, created_by, created_at, updated_at, categories(id, name, slug)';

// Preserved for fallback compatibility when reading legacy pre-003 rows on the public storefront.
const LEGACY_PRODUCT_SELECT =
  'id, name, slug, description, price, original_price, image_url, category_id, affiliate_url, active, featured, highlights, created_at, updated_at, categories(id, name, slug)';

export const PRODUCT_SELECT = ADMIN_PRODUCT_SELECT;

const STOREFRONT_BATCH_SIZE = 500;
const STOREFRONT_MAX_ROWS = 2500;
const PAGE_CACHE_TTL_MS = 60_000;

function isMissingRpcFunctionError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const msg = (error.message ?? '').toLowerCase();
  return (
    error.code === 'PGRST202' ||
    error.code === '42883' ||
    msg.includes('could not find the function') ||
    (msg.includes('function') && msg.includes('does not exist'))
  );
}

function escapePostgrestFilterTerm(raw: string): string {
  return raw.replace(/[,()%\\*]/g, ' ').trim();
}

async function runProductSelect(options: {
  activeOnly?: boolean;
  limit?: number;
  offset?: number;
  clientOverride?: SupabaseClient;
  includeCreatedBy?: boolean;
  cardOnly?: boolean;
}): Promise<Product[]> {
  const client = options.clientOverride ?? requireSupabaseClient();
  const primarySelect = options.includeCreatedBy
    ? ADMIN_PRODUCT_SELECT
    : options.cardOnly
      ? PUBLIC_PRODUCT_CARD_SELECT
      : PUBLIC_PRODUCT_SELECT;

  const buildQuery = (selectCols: string) => {
    let query = client.from('products').select(selectCols);
    if (options.activeOnly) {
      query = query.eq('active', true);
    }
    query = query.order('created_at', { ascending: false });
    if (typeof options.offset === 'number' && typeof options.limit === 'number') {
      query = query.range(options.offset, options.offset + options.limit - 1);
    } else if (options.limit) {
      query = query.limit(options.limit);
    }
    return query;
  };

  let { data, error } = await buildQuery(primarySelect);
  if (error && isMissingColumnError(error)) {
    const fallback = await buildQuery(LEGACY_PRODUCT_SELECT);
    data = fallback.data;
    error = fallback.error;
  }

  if (error) {
    throw new Error(`${error.code ? `${error.code}: ` : ''}${error.message}`);
  }
  return (data ?? []).map((row) => mapProductRow(row as unknown as ProductRow));
}

export async function fetchActiveProductsPage(options?: {
  limit?: number;
  offset?: number;
  clientOverride?: SupabaseClient;
}): Promise<Product[]> {
  const limit = Math.min(Math.max(1, options?.limit ?? 24), 200);
  const offset = Math.max(0, options?.offset ?? 0);
  return withRetryAndTimeout(() =>
    runProductSelect({
      activeOnly: true,
      limit,
      offset,
      clientOverride: options?.clientOverride,
      includeCreatedBy: false,
      cardOnly: true,
    }),
  );
}

/**
 * Dynamically fetches the latest up to 5 published/active products across all workspaces
 * (Owner + approved Admins) ordered newest-first by created_at DESC for the automatic Homepage Carousel.
 */
export async function fetchLatestHeroCarouselProducts(
  limit = 5,
  clientOverride?: SupabaseClient,
): Promise<Product[]> {
  const safeLimit = Math.min(Math.max(1, Math.floor(limit || 5)), 5);
  const execute = () =>
    withRetryAndTimeout(async () => {
      const client = clientOverride ?? requireSupabaseClient();
      const buildQuery = (selectCols: string) =>
        client
          .from('products')
          .select(selectCols)
          .eq('active', true)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(safeLimit);

      let { data, error } = await buildQuery(HERO_CAROUSEL_PRODUCT_SELECT);
      if (error && isMissingColumnError(error)) {
        const fallback = await buildQuery(LEGACY_PRODUCT_SELECT);
        data = fallback.data;
        error = fallback.error;
      }

      if (error) {
        throw new Error(`${error.code ? `${error.code}: ` : ''}${error.message}`);
      }

      const mapped = ((data ?? []) as unknown as ProductRow[]).map(mapProductRow);
      return getHeroCarouselProducts(mapped, safeLimit);
    });

  return clientOverride
    ? execute()
    : dedupeInFlight(`products:hero_carousel:${safeLimit}`, execute);
}

/**
 * Fetches lightweight homepage showcase products (newest 48 active card items across all workspaces)
 * so initial homepage visits avoid loading tens of thousands of catalog records into memory.
 */
export async function fetchStorefrontShowcaseProducts(
  limit = 48,
  clientOverride?: SupabaseClient,
): Promise<Product[]> {
  const safeLimit = Math.min(Math.max(12, limit), 100);
  const execute = () =>
    withRetryAndTimeout(async () => {
      const client = clientOverride ?? requireSupabaseClient();
      const buildQuery = (selectCols: string) =>
        client
          .from('products')
          .select(selectCols)
          .eq('active', true)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(0, safeLimit - 1);

      let { data, error } = await buildQuery(PUBLIC_PRODUCT_CARD_SELECT);
      if (error && isMissingColumnError(error)) {
        const legacyRetry = await buildQuery(LEGACY_PRODUCT_SELECT);
        data = legacyRetry.data;
        error = legacyRetry.error;
      }

      if (error) {
        throw new Error(
          `${error.code ? `${error.code}: ` : ''}${error.message}`,
        );
      }

      return ((data ?? []) as unknown as ProductRow[]).map(mapProductRow);
    });

  return clientOverride
    ? execute()
    : dedupeInFlight(`products:showcase:${safeLimit}`, execute);
}

export async function fetchPublicCategoryProductCounts(
  clientOverride?: SupabaseClient,
): Promise<Record<string, number>> {
  const execute = async (): Promise<Record<string, number>> => {
    const client = clientOverride ?? requireSupabaseClient();
    if (typeof (client as unknown as { rpc?: unknown }).rpc !== 'function') {
      return {};
    }
    try {
      const { data, error } = await client.rpc('get_public_category_product_counts');
      if (error || !data || typeof data !== 'object') {
        return {};
      }
      const counts: Record<string, number> = {};
      for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
        const num = Number(v);
        if (Number.isFinite(num) && num >= 0) {
          counts[k] = num;
        }
      }
      return counts;
    } catch {
      return {};
    }
  };

  return clientOverride
    ? execute()
    : dedupeInFlight('public:category_counts', execute);
}

function normalizeSortForPublicSearch(sortBy?: SortOption): SortOption {
  if (
    sortBy === 'price-asc' ||
    sortBy === 'price-desc' ||
    sortBy === 'newest' ||
    sortBy === 'rating-desc' ||
    sortBy === 'featured'
  ) {
    return sortBy;
  }
  return 'featured';
}

export async function searchPublicProductsPage(options: {
  searchQuery?: string;
  categorySlug?: string;
  sortBy?: SortOption;
  limit?: number;
  offset?: number;
  clientOverride?: SupabaseClient;
}): Promise<PaginatedProductsResult> {
  const limit = Math.min(Math.max(1, options.limit ?? 24), 48);
  const offset = Math.max(0, options.offset ?? 0);
  const sort = normalizeSortForPublicSearch(options.sortBy);
  const rawSlug = (options.categorySlug ?? 'all').trim().toLowerCase() || 'all';
  const normSlug = rawSlug === 'all' ? 'all' : normalizeCategorySlug(rawSlug);
  const rawQuery = (options.searchQuery ?? '').trim();
  const normQuery = rawQuery.toLowerCase();

  const cacheKey = `catalog:page:${normSlug}:${sort}:${normQuery}:${limit}:${offset}`;
  if (!options.clientOverride) {
    const cached = storefrontCache.get<PaginatedProductsResult>(cacheKey);
    if (cached && cached.isFresh) {
      return cached.data;
    }
  }

  const execute = () =>
    withRetryAndTimeout(async (): Promise<PaginatedProductsResult> => {
      const client = options.clientOverride ?? requireSupabaseClient();

      if (typeof (client as unknown as { rpc?: unknown }).rpc === 'function') {
        const { data, error } = await client.rpc('search_public_products_page', {
          p_search: rawQuery,
          p_category_slug: normSlug === 'all' ? null : normSlug,
          p_sort: sort,
          p_limit: limit,
          p_offset: offset,
        });

        if (!error && data && typeof data === 'object') {
          const payload = data as {
            items?: ProductRow[];
            totalCount?: number;
            limit?: number;
            offset?: number;
          };
          const result: PaginatedProductsResult = {
            items: Array.isArray(payload.items)
              ? payload.items.map(mapProductRow)
              : [],
            totalCount: Number(payload.totalCount) || 0,
            limit: Number(payload.limit) || limit,
            offset: Number(payload.offset) || offset,
          };
          if (!options.clientOverride) {
            storefrontCache.set(cacheKey, result);
          }
          return result;
        }

        if (error && !isMissingRpcFunctionError(error)) {
          throw new Error(`${error.code ? `${error.code}: ` : ''}${error.message}`);
        }
      }

      // Legacy PostgREST fallback if migration 010 RPC is not deployed yet
      let targetCategoryId: string | null = null;
      if (normSlug !== 'all') {
        const catRes = await client
          .from('categories')
          .select('id')
          .eq('active', true)
          .eq('slug', normSlug)
          .maybeSingle();
        if (catRes.error) {
          throw new Error(
            `${catRes.error.code ? `${catRes.error.code}: ` : ''}${catRes.error.message}`,
          );
        }
        targetCategoryId = (catRes.data as { id?: string } | null)?.id ?? null;
        if (!targetCategoryId) {
          return { items: [], totalCount: 0, limit, offset };
        }
      }

      const buildFallbackQuery = (selectCols: string) => {
        let q = client
          .from('products')
          .select(selectCols, { count: 'exact' })
          .eq('active', true);

        if (targetCategoryId) {
          q = q.eq('category_id', targetCategoryId);
        }

        if (rawQuery) {
          const escaped = escapePostgrestFilterTerm(rawQuery);
          if (escaped) {
            q = q.or(
              `name.ilike.%${escaped}%,slug.ilike.%${escaped}%,description.ilike.%${escaped}%`,
            );
          }
        }

        if (sort === 'price-asc') {
          q = q.order('price', { ascending: true }).order('created_at', { ascending: false });
        } else if (sort === 'price-desc') {
          q = q.order('price', { ascending: false }).order('created_at', { ascending: false });
        } else if (sort === 'newest') {
          q = q.order('created_at', { ascending: false });
        } else {
          q = q.order('featured', { ascending: false }).order('created_at', { ascending: false });
        }

        return q.range(offset, offset + limit - 1);
      };

      let res = await buildFallbackQuery(PUBLIC_PRODUCT_CARD_SELECT);
      if (res.error && isMissingColumnError(res.error)) {
        res = await buildFallbackQuery(LEGACY_PRODUCT_SELECT);
      }

      if (res.error) {
        throw new Error(
          `${res.error.code ? `${res.error.code}: ` : ''}${res.error.message}`,
        );
      }

      const result: PaginatedProductsResult = {
        items: ((res.data ?? []) as unknown as ProductRow[]).map(mapProductRow),
        totalCount: typeof res.count === 'number' ? res.count : (res.data ?? []).length,
        limit,
        offset,
      };
      if (!options.clientOverride) {
        storefrontCache.set(cacheKey, result);
      }
      return result;
    });

  return options.clientOverride ? execute() : dedupeInFlight(cacheKey, execute);
}

export async function fetchActiveProductsByIds(
  productIds: ReadonlyArray<string>,
  clientOverride?: SupabaseClient,
): Promise<Product[]> {
  const uniqueIds = Array.from(
    new Set(productIds.map((id) => id.trim()).filter(Boolean)),
  ).slice(0, 100);
  if (uniqueIds.length === 0) return [];

  const execute = () =>
    withRetryAndTimeout(async () => {
      const client = clientOverride ?? requireSupabaseClient();
      let { data, error } = await client
        .from('products')
        .select(PUBLIC_PRODUCT_CARD_SELECT)
        .eq('active', true)
        .in('id', uniqueIds);

      if (error && isMissingColumnError(error)) {
        const retry = await client
          .from('products')
          .select(LEGACY_PRODUCT_SELECT)
          .eq('active', true)
          .in('id', uniqueIds);
        data = retry.data as unknown as typeof data;
        error = retry.error;
      }

      if (error) {
        throw new Error(`${error.code ? `${error.code}: ` : ''}${error.message}`);
      }
      return ((data ?? []) as unknown as ProductRow[]).map(mapProductRow);
    });

  return clientOverride
    ? execute()
    : dedupeInFlight(`products:ids:${uniqueIds.slice().sort().join(',')}`, execute);
}

export async function fetchActiveProductBySlug(
  slug: string,
  clientOverride?: SupabaseClient,
): Promise<Product | null> {
  const cleanSlug = slug.trim();
  if (!cleanSlug) return null;

  const cacheKey = `catalog:slug:${cleanSlug}`;
  if (!clientOverride) {
    const cached = storefrontCache.get<Product | null>(cacheKey);
    if (cached && cached.isFresh) {
      return cached.data;
    }
  }

  const execute = () =>
    withRetryAndTimeout(async () => {
      const client = clientOverride ?? requireSupabaseClient();
      let { data, error } = await client
        .from('products')
        .select(PUBLIC_PRODUCT_SELECT)
        .eq('active', true)
        .eq('slug', cleanSlug)
        .maybeSingle();

      if (error && isMissingColumnError(error)) {
        const retry = await client
          .from('products')
          .select(LEGACY_PRODUCT_SELECT)
          .eq('active', true)
          .eq('slug', cleanSlug)
          .maybeSingle();
        data = retry.data as unknown as typeof data;
        error = retry.error;
      }

      if (error) {
        throw new Error(`${error.code ? `${error.code}: ` : ''}${error.message}`);
      }
      const mapped = data ? mapProductRow(data as unknown as ProductRow) : null;
      if (!clientOverride && mapped) {
        storefrontCache.set(cacheKey, mapped);
      }
      return mapped;
    });

  return clientOverride
    ? execute()
    : dedupeInFlight(`product:slug:${cleanSlug}`, execute);
}

export async function fetchActiveProducts(
  clientOverride?: SupabaseClient,
): Promise<Product[]> {
  const execute = () =>
    withRetryAndTimeout(async () => {
      const client = clientOverride ?? requireSupabaseClient();
      const collected: ProductRow[] = [];
      let from = 0;
      let activeSelect = PUBLIC_PRODUCT_CARD_SELECT;

      while (true) {
        const buildBatchQuery = (selectCols: string) =>
          client
            .from('products')
            .select(selectCols)
            .eq('active', true)
            .order('created_at', { ascending: false })
            .range(from, from + STOREFRONT_BATCH_SIZE - 1);

        const firstTry = await buildBatchQuery(activeSelect);
        let data = firstTry.data;
        let error = firstTry.error;

        if (
          error &&
          isMissingColumnError(error) &&
          activeSelect !== LEGACY_PRODUCT_SELECT
        ) {
          activeSelect = LEGACY_PRODUCT_SELECT;
          const retry = await buildBatchQuery(activeSelect);
          data = retry.data;
          error = retry.error;
        }

        if (error) {
          throw new Error(`${error.code ? `${error.code}: ` : ''}${error.message}`);
        }

        const batch = (data ?? []) as unknown as ProductRow[];
        collected.push(...batch);
        if (
          batch.length < STOREFRONT_BATCH_SIZE ||
          collected.length >= STOREFRONT_MAX_ROWS
        ) {
          break;
        }
        from += STOREFRONT_BATCH_SIZE;
      }

      return collected.map(mapProductRow);
    });

  return clientOverride ? execute() : dedupeInFlight('products:active', execute);
}

export async function fetchAllProductsForAdmin(
  clientOverride?: SupabaseClient,
): Promise<Product[]> {
  return runProductSelect({
    activeOnly: false,
    limit: 50,
    offset: 0,
    clientOverride,
    includeCreatedBy: true,
  });
}

export interface FetchAdminProductsOptions {
  client?: SupabaseClient;
  scopeUserId?: string;
  isOwner?: boolean;
  filterByAdminId?: string | null;
  maxRows?: number;
}

function isSupabaseClientLike(
  value: SupabaseClient | FetchAdminProductsOptions | undefined,
): value is SupabaseClient {
  return Boolean(value && typeof (value as SupabaseClient).from === 'function');
}

function parseWorkspaceProductCountsRpc(
  raw: unknown,
): LiveProductCounts | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.total !== 'number' ||
    typeof obj.active !== 'number' ||
    typeof obj.inactive !== 'number'
  ) {
    return null;
  }
  return {
    total: obj.total,
    active: obj.active,
    inactive: obj.inactive,
  };
}

export async function fetchAdminProductsAndCounts(
  clientOrOptions?: SupabaseClient | FetchAdminProductsOptions,
): Promise<{ products: Product[]; counts: LiveProductCounts }> {
  const options: FetchAdminProductsOptions = isSupabaseClientLike(clientOrOptions)
    ? { client: clientOrOptions }
    : (clientOrOptions ?? {});

  const client = options.client ?? requireSupabaseClient();
  const maxRows = Math.min(Math.max(1, options.maxRows ?? 50), 2500);
  const ownerFilterId =
    options.isOwner === false
      ? options.scopeUserId ?? null
      : options.filterByAdminId && options.filterByAdminId !== 'all'
        ? options.filterByAdminId
        : null;

  if (options.isOwner === false && !ownerFilterId) {
    throw new Error(
      'Authenticated Admin user ID is required to access isolated workspace products.',
    );
  }

  const execute = async (): Promise<{
    products: Product[];
    counts: LiveProductCounts;
  }> => {
    let rpcCounts: LiveProductCounts | null = null;
    if (typeof (client as unknown as { rpc?: unknown }).rpc === 'function') {
      try {
        const rpcRes = await client.rpc('get_workspace_product_counts', {
          p_filter_admin_id: ownerFilterId,
        });
        if (!rpcRes.error) {
          rpcCounts = parseWorkspaceProductCountsRpc(rpcRes.data);
        }
      } catch {
        // Fallback to head count queries on legacy schemas without 009 RPC
      }
    }

    let fallbackTotalCount: number | null = null;
    let fallbackActiveCount: number | null = null;
    let fallbackInactiveCount: number | null = null;

    if (!rpcCounts) {
      let totalQuery = client
        .from('products')
        .select('id', { count: 'exact', head: true });
      let activeQuery = client
        .from('products')
        .select('id', { count: 'exact', head: true })
        .eq('active', true);
      let inactiveQuery = client
        .from('products')
        .select('id', { count: 'exact', head: true })
        .eq('active', false);

      if (ownerFilterId) {
        totalQuery = totalQuery.eq('created_by', ownerFilterId);
        activeQuery = activeQuery.eq('created_by', ownerFilterId);
        inactiveQuery = inactiveQuery.eq('created_by', ownerFilterId);
      }

      const [totalRes, activeRes, inactiveRes] = await Promise.all([
        totalQuery,
        activeQuery,
        inactiveQuery,
      ]);

      const countError = totalRes.error ?? activeRes.error ?? inactiveRes.error;
      if (countError) {
        if (isMissingColumnError(countError, 'created_by') && ownerFilterId) {
          throw new Error(
            'Database migration 006_per_admin_data_isolation.sql is required before per-Admin workspaces can be loaded.',
          );
        }
        throw new Error(
          `Failed to read product counts from public.products: ${countError.code ? `${countError.code}: ` : ''}${countError.message}`,
        );
      }
      fallbackTotalCount = typeof totalRes.count === 'number' ? totalRes.count : null;
      fallbackActiveCount = typeof activeRes.count === 'number' ? activeRes.count : null;
      fallbackInactiveCount = typeof inactiveRes.count === 'number' ? inactiveRes.count : null;
    }

    const pageSize = Math.min(1000, maxRows);
    const allRows: ProductRow[] = [];
    let from = 0;
    let activeSelect = ADMIN_PRODUCT_SELECT;

    while (true) {
      const remaining = maxRows - allRows.length;
      if (remaining <= 0) break;
      const chunkSize = Math.min(pageSize, remaining);

      const buildPageQuery = (selectCols: string) => {
        let query = client.from('products').select(selectCols);
        if (ownerFilterId) {
          query = query.eq('created_by', ownerFilterId);
        }
        return query
          .order('created_at', { ascending: false })
          .range(from, from + chunkSize - 1);
      };

      let { data, error } = await buildPageQuery(activeSelect);

      if (error && isMissingColumnError(error) && activeSelect !== LEGACY_PRODUCT_SELECT) {
        if (isMissingColumnError(error, 'created_by') && options.isOwner === false) {
          throw new Error(
            'Database migration 006_per_admin_data_isolation.sql is required before per-Admin workspaces can be loaded.',
          );
        }
        activeSelect = LEGACY_PRODUCT_SELECT;
        const retry = await buildPageQuery(activeSelect);
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        throw new Error(
          `Failed to load products from public.products: ${error.code ? `${error.code}: ` : ''}${error.message}`,
        );
      }

      const batch = (data ?? []) as unknown as ProductRow[];
      allRows.push(...batch);
      if (batch.length < chunkSize || allRows.length >= maxRows) {
        break;
      }
      from += chunkSize;
    }

    const products = allRows.map(mapProductRow);
    const total = rpcCounts
      ? rpcCounts.total
      : (fallbackTotalCount ?? products.length);
    const active = rpcCounts
      ? rpcCounts.active
      : (fallbackActiveCount ?? products.filter((p) => p.active).length);
    const inactive = rpcCounts
      ? rpcCounts.inactive
      : (fallbackInactiveCount ?? Math.max(0, total - active));

    return {
      products,
      counts: { total, active, inactive },
    };
  };

  return options.client
    ? execute()
    : dedupeInFlight(
        `admin:products:${options.isOwner === false ? 'admin' : 'owner'}:${ownerFilterId ?? 'all'}:${maxRows}`,
        () => withRetryAndTimeout(execute),
      );
}

export async function searchAdminProductsPage(options: {
  client?: SupabaseClient;
  scopeUserId?: string;
  isOwner?: boolean;
  filterByAdminId?: string | null;
  searchQuery?: string;
  categoryId?: string;
  status?: 'all' | 'active' | 'draft';
  affiliate?: 'all' | 'configured' | 'pending';
  sortBy?: 'newest' | 'price-asc' | 'price-desc';
  limit?: number;
  offset?: number;
}): Promise<PaginatedProductsResult> {
  const client = options.client ?? requireSupabaseClient();
  const limit = Math.min(Math.max(1, options.limit ?? 25), 100);
  const offset = Math.max(0, options.offset ?? 0);
  const status = options.status ?? 'all';
  const affiliate = options.affiliate ?? 'all';
  const sort = options.sortBy ?? 'newest';
  const search = (options.searchQuery ?? '').trim();
  const categoryId =
    options.categoryId && options.categoryId !== 'all' ? options.categoryId : null;

  const ownerFilterId =
    options.isOwner === false
      ? options.scopeUserId ?? null
      : options.filterByAdminId && options.filterByAdminId !== 'all'
        ? options.filterByAdminId
        : null;

  if (options.isOwner === false && !ownerFilterId) {
    throw new Error(
      'Authenticated Admin user ID is required to search isolated workspace products.',
    );
  }

  const execute = () =>
    withRetryAndTimeout(async (): Promise<PaginatedProductsResult> => {
      if (typeof (client as unknown as { rpc?: unknown }).rpc === 'function') {
        const { data, error } = await client.rpc('search_admin_products_page', {
          p_filter_admin_id: ownerFilterId,
          p_search: search,
          p_category_id: categoryId,
          p_status: status,
          p_affiliate: affiliate,
          p_sort: sort,
          p_limit: limit,
          p_offset: offset,
        });

        if (!error && data && typeof data === 'object') {
          const payload = data as {
            items?: ProductRow[];
            totalCount?: number;
            limit?: number;
            offset?: number;
          };
          return {
            items: Array.isArray(payload.items)
              ? payload.items.map(mapProductRow)
              : [],
            totalCount: Number(payload.totalCount) || 0,
            limit: Number(payload.limit) || limit,
            offset: Number(payload.offset) || offset,
          };
        }

        if (error && !isMissingRpcFunctionError(error)) {
          throw new Error(`${error.code ? `${error.code}: ` : ''}${error.message}`);
        }
      }

      // PostgREST fallback when 010 RPC isn't installed yet
      const buildQuery = (selectCols: string) => {
        let query = client.from('products').select(selectCols, { count: 'exact' });
        if (ownerFilterId) {
          query = query.eq('created_by', ownerFilterId);
        }
        if (categoryId) {
          query = query.eq('category_id', categoryId);
        }
        if (status === 'active') {
          query = query.eq('active', true);
        } else if (status === 'draft') {
          query = query.eq('active', false);
        }
        if (affiliate === 'configured') {
          query = query.neq('affiliate_url', '');
        } else if (affiliate === 'pending') {
          query = query.eq('affiliate_url', '');
        }
        if (search) {
          const escaped = escapePostgrestFilterTerm(search);
          if (escaped) {
            query = query.or(
              `name.ilike.%${escaped}%,slug.ilike.%${escaped}%,description.ilike.%${escaped}%`,
            );
          }
        }
        if (sort === 'price-asc') {
          query = query.order('price', { ascending: true }).order('created_at', { ascending: false });
        } else if (sort === 'price-desc') {
          query = query.order('price', { ascending: false }).order('created_at', { ascending: false });
        } else {
          query = query.order('created_at', { ascending: false });
        }
        return query.range(offset, offset + limit - 1);
      };

      let res = await buildQuery(ADMIN_PRODUCT_SELECT);
      if (res.error && isMissingColumnError(res.error)) {
        res = await buildQuery(LEGACY_PRODUCT_SELECT);
      }
      if (res.error) {
        throw new Error(`${res.error.code ? `${res.error.code}: ` : ''}${res.error.message}`);
      }
      return {
        items: ((res.data ?? []) as unknown as ProductRow[]).map(mapProductRow),
        totalCount: typeof res.count === 'number' ? res.count : (res.data ?? []).length,
        limit,
        offset,
      };
    });

  return options.client
    ? execute()
    : dedupeInFlight(
        `admin:search:${ownerFilterId ?? 'all'}:${categoryId ?? 'all'}:${status}:${affiliate}:${sort}:${search.toLowerCase()}:${limit}:${offset}`,
        execute,
      );
}

export async function bulkUpsertProductsInSupabase(
  items: ReadonlyArray<BulkImportItemPayload>,
  mode: 'create_or_skip' | 'upsert_existing' = 'create_or_skip',
  options?: {
    client?: SupabaseClient;
    scopeUserId?: string;
    isOwner?: boolean;
    batchSize?: number;
    onBatchProgress?: (completed: number, total: number) => void;
  },
): Promise<BulkUpsertResult> {
  if (items.length === 0) {
    return { insertedCount: 0, updatedCount: 0, skippedCount: 0, details: [] };
  }
  const client = options?.client ?? requireSupabaseClient();
  const batchSize = Math.min(Math.max(1, options?.batchSize ?? 100), 500);

  let insertedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const details: BulkUpsertResult['details'] = [];

  for (let start = 0; start < items.length; start += batchSize) {
    const chunk = items.slice(start, start + batchSize).map((item) => {
      const normalized = normalizeProductImages(null, item.images, MAX_PRODUCT_IMAGES);
      const cardThumb = normalized[0] ? getCardThumbnailUrl(normalized[0]) : '';
      return {
        ...item,
        imageUrl: cardThumb,
        images: normalized,
      };
    });

    let handledByRpc = false;
    if (typeof (client as unknown as { rpc?: unknown }).rpc === 'function') {
      const { data, error } = await client.rpc('bulk_upsert_products_json', {
        p_items: chunk,
        p_mode: mode,
      });

      if (!error && data && typeof data === 'object') {
        const res = data as Partial<BulkUpsertResult>;
        insertedCount += Number(res.insertedCount) || 0;
        updatedCount += Number(res.updatedCount) || 0;
        skippedCount += Number(res.skippedCount) || 0;
        if (Array.isArray(res.details)) {
          details.push(...res.details);
        }
        handledByRpc = true;
      } else if (error && !isMissingRpcFunctionError(error)) {
        throw new Error(error.message);
      }
    }

    if (!handledByRpc) {
      // Safe per-row guarded fallback if migration 010 isn't applied yet
      for (let i = 0; i < chunk.length; i += 1) {
        const item = chunk[i];
        const existingRes = await client
          .from('products')
          .select('id, created_by')
          .eq('slug', item.slug)
          .maybeSingle();
        if (existingRes.error) {
          throw new Error(existingRes.error.message);
        }
        const existing = existingRes.data as { id?: string; created_by?: string | null } | null;
        if (existing?.id) {
          if (mode === 'create_or_skip') {
            skippedCount += 1;
            details.push({ row: start + i + 1, slug: item.slug, status: 'skipped_duplicate' });
          } else {
            if (
              options?.isOwner === false &&
              options.scopeUserId &&
              existing.created_by !== options.scopeUserId
            ) {
              throw new Error(
                `Access denied at item ${start + i + 1} (${item.slug}): belongs to another Admin workspace.`,
              );
            }
            await updateProductInSupabase(
              existing.id,
              {
                name: item.name,
                slug: item.slug,
                description: item.description,
                price: item.price,
                originalPrice: item.originalPrice,
                images: item.images,
                categoryId: item.categoryId,
                affiliateUrl: item.affiliateUrl,
                active: item.active,
                featured: item.featured,
                highlights: item.highlights,
              },
              {
                client,
                scopeUserId: options?.scopeUserId,
                isOwner: options?.isOwner,
              },
            );
            updatedCount += 1;
          }
        } else {
          await createProductInSupabase(
            {
              name: item.name,
              slug: item.slug,
              description: item.description,
              price: item.price,
              originalPrice: item.originalPrice,
              images: item.images,
              categoryId: item.categoryId,
              affiliateUrl: item.affiliateUrl,
              active: item.active,
              featured: item.featured,
              highlights: item.highlights,
            },
            client,
          );
          insertedCount += 1;
        }
      }
    }

    options?.onBatchProgress?.(Math.min(start + chunk.length, items.length), items.length);
  }

  return { insertedCount, updatedCount, skippedCount, details };
}

export async function bulkUpdateProductsInSupabase(
  productIds: ReadonlyArray<string>,
  action: BulkUpdateAction,
  categoryId?: string | null,
  options?: {
    client?: SupabaseClient;
    scopeUserId?: string;
    isOwner?: boolean;
  },
): Promise<{ updatedCount: number }> {
  const uniqueIds = Array.from(new Set(productIds.filter(Boolean)));
  if (uniqueIds.length === 0) return { updatedCount: 0 };

  if (options?.isOwner === false && !options.scopeUserId) {
    throw new Error(
      'Access denied: authenticated workspace owner ID required for bulk updates.',
    );
  }

  const client = options?.client ?? requireSupabaseClient();

  if (typeof (client as unknown as { rpc?: unknown }).rpc === 'function') {
    const { data, error } = await client.rpc('bulk_update_products_json', {
      p_product_ids: uniqueIds,
      p_action: action,
      p_category_id: categoryId ?? null,
    });
    if (!error && data && typeof data === 'object') {
      return { updatedCount: Number((data as { updatedCount?: number }).updatedCount) || 0 };
    }
    if (error && !isMissingRpcFunctionError(error)) {
      throw new Error(error.message);
    }
  }

  // Fallback owner-scoped PostgREST bulk update
  const patch =
    action === 'activate'
      ? { active: true }
      : action === 'deactivate'
        ? { active: false }
        : { category_id: categoryId };

  let query = client.from('products').update(patch).in('id', uniqueIds);
  if (options?.isOwner === false && options.scopeUserId) {
    query = query.eq('created_by', options.scopeUserId);
  }
  const { data, error } = await query.select('id');
  if (error) {
    throw new Error(error.message);
  }
  return { updatedCount: Array.isArray(data) ? data.length : 0 };
}

export async function exportWorkspaceProductsAllBatches(options: {
  client?: SupabaseClient;
  scopeUserId?: string;
  isOwner?: boolean;
  filterByAdminId?: string | null;
  searchQuery?: string;
  categoryId?: string;
  status?: 'all' | 'active' | 'draft';
  affiliate?: 'all' | 'configured' | 'pending';
  onBatchProgress?: (fetched: number) => void;
}): Promise<WorkspaceExportRow[]> {
  const client = options.client ?? requireSupabaseClient();
  const ownerFilterId =
    options.isOwner === false
      ? options.scopeUserId ?? null
      : options.filterByAdminId && options.filterByAdminId !== 'all'
        ? options.filterByAdminId
        : null;

  if (options.isOwner === false && !ownerFilterId) {
    throw new Error(
      'Authenticated Admin user ID is required to export workspace products.',
    );
  }

  const search = (options.searchQuery ?? '').trim();
  const categoryId =
    options.categoryId && options.categoryId !== 'all' ? options.categoryId : null;
  const status = options.status ?? 'all';
  const affiliate = options.affiliate ?? 'all';
  const batchSize = 500;
  const collected: WorkspaceExportRow[] = [];
  let offset = 0;

  while (true) {
    let batchRows: WorkspaceExportRow[] | null = null;
    if (typeof (client as unknown as { rpc?: unknown }).rpc === 'function') {
      const { data, error } = await client.rpc('export_workspace_products_batch', {
        p_filter_admin_id: ownerFilterId,
        p_search: search,
        p_category_id: categoryId,
        p_status: status,
        p_affiliate: affiliate,
        p_limit: batchSize,
        p_offset: offset,
      });
      if (!error && Array.isArray(data)) {
        batchRows = (data as Array<Record<string, unknown>>).map((row) => ({
          id: String(row.id ?? ''),
          name: String(row.name ?? ''),
          slug: String(row.slug ?? ''),
          description: String(row.description ?? ''),
          price: Math.round(Number(row.price) || 0),
          originalPrice:
            row.original_price !== null && row.original_price !== undefined
              ? Math.round(Number(row.original_price))
              : undefined,
          categoryId: String(row.category_id ?? ''),
          categoryName: String(row.category_name ?? ''),
          categorySlug: String(row.category_slug ?? ''),
          affiliateUrl: String(row.affiliate_url ?? ''),
          active: Boolean(row.active),
          featured: Boolean(row.featured),
          images: normalizeProductImages(
            row.image_url as string | null,
            row.image_urls as string[] | null,
            MAX_PRODUCT_IMAGES,
          ),
          highlights: Array.isArray(row.highlights)
            ? (row.highlights as unknown[]).map((h) => String(h))
            : [],
          createdBy: (row.created_by as string | null) ?? null,
          createdAt: String(row.created_at ?? ''),
          updatedAt: String(row.updated_at ?? ''),
        }));
      } else if (error && !isMissingRpcFunctionError(error)) {
        throw new Error(error.message);
      }
    }

    if (batchRows === null) {
      const pageRes = await searchAdminProductsPage({
        client,
        scopeUserId: options.scopeUserId,
        isOwner: options.isOwner,
        filterByAdminId: options.filterByAdminId,
        searchQuery: search,
        categoryId: categoryId ?? undefined,
        status,
        affiliate,
        sortBy: 'newest',
        limit: batchSize,
        offset,
      });
      batchRows = pageRes.items.map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        description: p.description,
        price: p.price,
        originalPrice: p.originalPrice,
        categoryId: p.categoryId,
        categoryName: p.category,
        categorySlug: '',
        affiliateUrl: p.affiliateUrl,
        active: p.active,
        featured: p.featured,
        images: p.images,
        highlights: p.highlights,
        createdBy: p.createdBy ?? null,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      }));
    }

    collected.push(...batchRows);
    options.onBatchProgress?.(collected.length);

    if (batchRows.length < batchSize) {
      break;
    }
    offset += batchSize;
  }

  return collected;
}

export async function fetchLatestActiveProducts(limit = 5): Promise<Product[]> {
  return withRetryAndTimeout(() =>
    runProductSelect({ activeOnly: true, limit, includeCreatedBy: false, cardOnly: true }),
  );
}

export async function createProductInSupabase(
  input: ProductWriteInput,
  clientOverride?: SupabaseClient,
): Promise<Product> {
  const client = clientOverride ?? requireSupabaseClient();
  const cleanImages = normalizeProductImages(null, input.images, MAX_PRODUCT_IMAGES);
  const primaryImage = cleanImages[0] ?? '';
  const primaryCardThumbnail = primaryImage
    ? getCardThumbnailUrl(primaryImage)
    : '';

  // Never trust client-supplied ownership IDs; PostgreSQL enforces created_by = auth.uid().
  const basePayload = {
    name: input.name.trim(),
    slug: input.slug.trim(),
    description: input.description.trim(),
    price: input.price,
    original_price: input.originalPrice ?? null,
    image_url: primaryCardThumbnail,
    category_id: input.categoryId,
    affiliate_url: input.affiliateUrl.trim(),
    active: input.active,
    featured: input.featured,
    highlights: input.highlights.map((h) => h.trim()).filter(Boolean),
  };

  const fullPayload = {
    ...basePayload,
    image_urls: cleanImages,
    carousel_enabled: input.carouselEnabled ?? false,
    carousel_order: input.carouselOrder ?? null,
  };

  const primaryRes = await client
    .from('products')
    .insert(fullPayload)
    .select(ADMIN_PRODUCT_SELECT)
    .single();

  let rowData: ProductRow | null = primaryRes.data as ProductRow | null;
  let error = primaryRes.error;

  if (error && isMissingColumnError(error)) {
    const retry = await client
      .from('products')
      .insert(basePayload)
      .select(LEGACY_PRODUCT_SELECT)
      .single();
    rowData = retry.data as ProductRow | null;
    error = retry.error;
  }

  if (error) {
    throw new Error(error.message);
  }

  const mapped = mapProductRow(rowData as ProductRow);
  return {
    ...mapped,
    image: primaryImage || mapped.image,
    images: cleanImages.length > 0 ? cleanImages : mapped.images,
  };
}

export async function updateProductInSupabase(
  productId: string,
  input: ProductWriteInput,
  options?: {
    client?: SupabaseClient;
    scopeUserId?: string;
    isOwner?: boolean;
  },
): Promise<Product> {
  const client = options?.client ?? requireSupabaseClient();
  const cleanImages = normalizeProductImages(null, input.images, MAX_PRODUCT_IMAGES);
  const primaryImage = cleanImages[0] ?? '';
  const primaryCardThumbnail = primaryImage
    ? getCardThumbnailUrl(primaryImage)
    : '';

  const basePayload = {
    name: input.name.trim(),
    slug: input.slug.trim(),
    description: input.description.trim(),
    price: input.price,
    original_price: input.originalPrice ?? null,
    image_url: primaryCardThumbnail,
    category_id: input.categoryId,
    affiliate_url: input.affiliateUrl.trim(),
    active: input.active,
    featured: input.featured,
    highlights: input.highlights.map((h) => h.trim()).filter(Boolean),
  };

  const fullPayload = {
    ...basePayload,
    image_urls: cleanImages,
    ...(input.carouselEnabled !== undefined
      ? { carousel_enabled: input.carouselEnabled }
      : {}),
    ...(input.carouselOrder !== undefined
      ? { carousel_order: input.carouselOrder }
      : {}),
  };

  const buildUpdateQuery = (
    payload: Record<string, unknown>,
    selectCols: string,
  ) => {
    let query = client.from('products').update(payload).eq('id', productId);
    if (options?.isOwner === false && options.scopeUserId) {
      query = query.eq('created_by', options.scopeUserId);
    }
    return query.select(selectCols).maybeSingle();
  };

  const primaryRes = await buildUpdateQuery(fullPayload, ADMIN_PRODUCT_SELECT);

  let rowData: ProductRow | null = primaryRes.data as ProductRow | null;
  let error = primaryRes.error;

  if (error && isMissingColumnError(error)) {
    const retry = await buildUpdateQuery(basePayload, LEGACY_PRODUCT_SELECT);
    rowData = retry.data as ProductRow | null;
    error = retry.error;
  }

  if (error) {
    throw new Error(error.message);
  }
  if (!rowData) {
    throw new Error(
      'Access denied: you can only edit products that belong to your own workspace.',
    );
  }

  const mapped = mapProductRow(rowData);
  return {
    ...mapped,
    image: primaryImage || mapped.image,
    images: cleanImages.length > 0 ? cleanImages : mapped.images,
  };
}

export async function updateProductCarouselStatesInSupabase(
  updates: Array<{
    productId: string;
    carouselEnabled: boolean;
    carouselOrder: number | null;
  }>,
  options?: {
    client?: SupabaseClient;
    scopeUserId?: string;
    isOwner?: boolean;
  },
): Promise<void> {
  if (updates.length === 0) return;
  const client = options?.client ?? requireSupabaseClient();
  await Promise.all(
    updates.map(async (item) => {
      let query = client
        .from('products')
        .update({
          carousel_enabled: item.carouselEnabled,
          carousel_order: item.carouselOrder,
        })
        .eq('id', item.productId);
      if (options?.isOwner === false && options.scopeUserId) {
        query = query.eq('created_by', options.scopeUserId);
      }
      const { error } = await query;
      if (error && !isMissingColumnError(error)) {
        throw new Error(error.message);
      }
    }),
  );
}

export async function deleteProductInSupabase(
  productId: string,
  options?: {
    client?: SupabaseClient;
    scopeUserId?: string;
    isOwner?: boolean;
  },
): Promise<void> {
  const client = options?.client ?? requireSupabaseClient();
  let query = client.from('products').delete().eq('id', productId);
  if (options?.isOwner === false && options.scopeUserId) {
    query = query.eq('created_by', options.scopeUserId);
  }
  const { data, error } = await query.select('id').maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new Error(
      'Access denied: you can only delete products that belong to your own workspace.',
    );
  }
}
