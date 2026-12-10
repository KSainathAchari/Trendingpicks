import type { DataMode } from '../types/catalog.ts';

export interface CatalogApiPayload {
  categories?: unknown[];
  products?: unknown[];
}

/**
 * Validates that a `/api/products` fetch actually returned JSON (and not an SPA HTML fallback
 * such as Netlify's `/* -> /index.html` 200 rewrite) with at least one product or category.
 */
export function isValidJsonCatalogPayload(
  contentType: string | null | undefined,
  payload: unknown,
): payload is CatalogApiPayload {
  const ct = (contentType ?? '').toLowerCase();
  if (!ct.includes('application/json')) {
    return false;
  }
  if (!payload || typeof payload !== 'object') {
    return false;
  }
  const obj = payload as CatalogApiPayload;
  return Array.isArray(obj.products) && Array.isArray(obj.categories);
}

/**
 * Determines whether the storefront should display the bundled preview catalog
 * (clearly labelled as sample content) when no live products exist or no Supabase database is ready.
 *
 * - In `preview` mode (no Supabase credentials), both dev and production (Netlify) serve the bundled preview catalog.
 * - When Supabase credentials exist but schema/tables/RLS or network fail (e.g., deleted or uninitialized DB),
 *   the public storefront still renders the clearly labelled sample catalog identically on Preview and Netlify
 *   while Admin Dashboard counts and login still enforce real database verification.
 */
export function shouldServeBundledPreviewCatalog(params: {
  dataMode: DataMode;
  isProd: boolean;
  reason: 'initial' | 'api_unavailable' | 'supabase_schema_or_rls_fallback';
}): boolean {
  if (params.dataMode === 'preview') {
    return true;
  }
  if (
    params.reason === 'supabase_schema_or_rls_fallback' ||
    params.reason === 'api_unavailable'
  ) {
    return true;
  }
  return false;
}
