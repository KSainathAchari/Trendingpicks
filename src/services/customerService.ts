import type { SupabaseClient } from '@supabase/supabase-js';
import { isSupabaseConfigured, requireSupabaseClient } from '../lib/supabase.ts';
import type { CustomerPreferences, OwnerCustomerSummary } from '../types/catalog.ts';
import { isMissingSupabaseSchemaError } from './supabaseErrors.ts';

interface CustomerWishlistRow {
  id: string;
  user_id: string;
  product_id: string;
  created_at: string;
}

interface CustomerPreferencesRow {
  user_id: string;
  product_alerts_enabled: boolean;
  wishlist_alerts_enabled: boolean;
  preferred_category_slugs?: string[] | null;
  created_at?: string | null;
  updated_at?: string | null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value.trim());
}

export class WishlistSchemaMissingError extends Error {
  constructor() {
    super(
      'Database table public.customer_wishlists is not set up yet. Run supabase/migrations/008_permanent_customer_wishlists.sql (or supabase/setup_complete.sql) in Supabase SQL Editor to enable permanent account wishlists.',
    );
    this.name = 'WishlistSchemaMissingError';
  }
}

const DEFAULT_PREFERENCES = (userId: string): CustomerPreferences => ({
  userId,
  productAlertsEnabled: true,
  wishlistAlertsEnabled: true,
  preferredCategorySlugs: [],
});

export function mapCustomerPreferencesRow(
  row: CustomerPreferencesRow,
): CustomerPreferences {
  return {
    userId: String(row.user_id),
    productAlertsEnabled: Boolean(row.product_alerts_enabled),
    wishlistAlertsEnabled: Boolean(row.wishlist_alerts_enabled),
    preferredCategorySlugs: Array.isArray(row.preferred_category_slugs)
      ? row.preferred_category_slugs.filter((s): s is string => typeof s === 'string')
      : [],
    createdAt: row.created_at ?? undefined,
    updatedAt: row.updated_at ?? undefined,
  };
}

export async function fetchCustomerWishlistIds(
  userId: string,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<string[]> {
  if (!userId || (!clientOverride && !isSupabaseConfigured())) {
    return [];
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { data, error } = await client
    .from('customer_wishlists')
    .select('id, user_id, product_id, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingSupabaseSchemaError(error)) {
      throw new WishlistSchemaMissingError();
    }
    throw new Error(error.message);
  }

  const seen = new Set<string>();
  const orderedIds: string[] = [];
  for (const row of (data ?? []) as CustomerWishlistRow[]) {
    const pid = String(row.product_id);
    if (!seen.has(pid)) {
      seen.add(pid);
      orderedIds.push(pid);
    }
  }
  return orderedIds;
}

export async function addCustomerWishlistItem(
  userId: string,
  productId: string,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<void> {
  if (!userId || !productId || (!clientOverride && !isSupabaseConfigured())) {
    return;
  }
  if (!isValidUuid(productId)) {
    throw new Error(
      'This preview item does not have a live database product ID yet and cannot be synced to your account wishlist.',
    );
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { error } = await client.from('customer_wishlists').upsert(
    {
      user_id: userId,
      product_id: productId,
    },
    { onConflict: 'user_id,product_id', ignoreDuplicates: true },
  );

  if (error) {
    if (isMissingSupabaseSchemaError(error)) {
      throw new WishlistSchemaMissingError();
    }
    if (!/23505|duplicate key/i.test(error.message ?? '')) {
      throw new Error(error.message);
    }
  }
}

export async function removeCustomerWishlistItem(
  userId: string,
  productId: string,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<void> {
  if (!userId || !productId || (!clientOverride && !isSupabaseConfigured())) {
    return;
  }
  if (!isValidUuid(productId)) {
    return;
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { error } = await client
    .from('customer_wishlists')
    .delete()
    .eq('user_id', userId)
    .eq('product_id', productId);

  if (error) {
    if (isMissingSupabaseSchemaError(error)) {
      throw new WishlistSchemaMissingError();
    }
    throw new Error(error.message);
  }
}

export async function clearCustomerWishlistInSupabase(
  userId: string,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<void> {
  if (!userId || (!clientOverride && !isSupabaseConfigured())) {
    return;
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { error } = await client
    .from('customer_wishlists')
    .delete()
    .eq('user_id', userId);

  if (error) {
    if (isMissingSupabaseSchemaError(error)) {
      throw new WishlistSchemaMissingError();
    }
    throw new Error(error.message);
  }
}

/**
 * Merges temporary guest wishlist product IDs into the signed-in user's permanent
 * Supabase wishlist without duplicating or overwriting existing saved account items.
 */
export async function mergeCustomerWishlistItems(
  userId: string,
  guestProductIds: string[],
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<string[]> {
  if (!userId || (!clientOverride && !isSupabaseConfigured())) {
    return [];
  }

  const existingIds = await fetchCustomerWishlistIds(userId, clientOverride);
  const existingSet = new Set(existingIds);

  const candidateIds: string[] = [];
  const candidateSeen = new Set<string>();
  for (const rawId of guestProductIds) {
    if (typeof rawId !== 'string') continue;
    const trimmed = rawId.trim();
    if (!isValidUuid(trimmed)) continue;
    if (existingSet.has(trimmed) || candidateSeen.has(trimmed)) continue;
    candidateSeen.add(trimmed);
    candidateIds.push(trimmed);
  }

  if (candidateIds.length === 0) {
    return existingIds;
  }

  const client = clientOverride ?? requireSupabaseClient();

  // Filter candidates to active database products so deleted/draft guest items do not fail the batch
  let validToInsert = candidateIds;
  try {
    const activeRes = await client
      .from('products')
      .select('id')
      .in('id', candidateIds)
      .eq('active', true);
    if (!activeRes.error && Array.isArray(activeRes.data)) {
      const activeSet = new Set(
        (activeRes.data as Array<{ id: string }>).map((row) => String(row.id)),
      );
      validToInsert = candidateIds.filter((id) => activeSet.has(id));
    }
  } catch {
    // Proceed with per-item safe upsert fallback below if products lookup fails
  }

  if (validToInsert.length > 0) {
    const payload = validToInsert.map((productId) => ({
      user_id: userId,
      product_id: productId,
    }));
    const { error } = await client
      .from('customer_wishlists')
      .upsert(payload, { onConflict: 'user_id,product_id', ignoreDuplicates: true });

    if (error) {
      if (isMissingSupabaseSchemaError(error)) {
        throw new WishlistSchemaMissingError();
      }
      // Fallback: insert valid items individually so one stale item never blocks others
      for (const productId of validToInsert) {
        await addCustomerWishlistItem(userId, productId, client).catch(() => undefined);
      }
    }
  }

  return fetchCustomerWishlistIds(userId, clientOverride);
}

export function subscribeToCustomerWishlist(
  client: SupabaseClient,
  userId: string,
  onChange: () => void,
): () => void {
  const channel = client
    .channel(`customer-wishlist-${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'customer_wishlists',
      },
      (payload) => {
        const nextRow = payload.new as { user_id?: string } | null;
        const oldRow = payload.old as { user_id?: string } | null;
        const affectedUserId = nextRow?.user_id ?? oldRow?.user_id;
        if (affectedUserId && affectedUserId !== userId) {
          return;
        }
        onChange();
      },
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

export async function fetchCustomerPreferences(
  userId: string,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<CustomerPreferences> {
  if (!userId || (!clientOverride && !isSupabaseConfigured())) {
    return DEFAULT_PREFERENCES(userId);
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { data, error } = await client
    .from('customer_preferences')
    .select(
      'user_id, product_alerts_enabled, wishlist_alerts_enabled, preferred_category_slugs, created_at, updated_at',
    )
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    if (isMissingSupabaseSchemaError(error)) {
      return DEFAULT_PREFERENCES(userId);
    }
    throw new Error(error.message);
  }

  if (!data) {
    return DEFAULT_PREFERENCES(userId);
  }

  return mapCustomerPreferencesRow(data as CustomerPreferencesRow);
}

export async function upsertCustomerPreferences(
  userId: string,
  patch: Partial<
    Pick<
      CustomerPreferences,
      'productAlertsEnabled' | 'wishlistAlertsEnabled' | 'preferredCategorySlugs'
    >
  >,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<CustomerPreferences> {
  if (!userId) {
    throw new Error('Sign in required to update customer preferences.');
  }
  if (!clientOverride && !isSupabaseConfigured()) {
    return {
      ...DEFAULT_PREFERENCES(userId),
      ...patch,
    };
  }

  const current = await fetchCustomerPreferences(userId, clientOverride);
  const nextProductAlerts =
    patch.productAlertsEnabled ?? current.productAlertsEnabled;
  const nextWishlistAlerts =
    patch.wishlistAlertsEnabled ?? current.wishlistAlertsEnabled;
  const nextPreferredSlugs =
    patch.preferredCategorySlugs ?? current.preferredCategorySlugs;

  const client = clientOverride ?? requireSupabaseClient();
  const { data, error } = await client
    .from('customer_preferences')
    .upsert(
      {
        user_id: userId,
        product_alerts_enabled: nextProductAlerts,
        wishlist_alerts_enabled: nextWishlistAlerts,
        preferred_category_slugs: nextPreferredSlugs,
      },
      { onConflict: 'user_id' },
    )
    .select(
      'user_id, product_alerts_enabled, wishlist_alerts_enabled, preferred_category_slugs, created_at, updated_at',
    )
    .single();

  if (error) {
    if (isMissingSupabaseSchemaError(error)) {
      return {
        userId,
        productAlertsEnabled: nextProductAlerts,
        wishlistAlertsEnabled: nextWishlistAlerts,
        preferredCategorySlugs: nextPreferredSlugs,
      };
    }
    throw new Error(error.message);
  }

  return mapCustomerPreferencesRow(data as CustomerPreferencesRow);
}

export async function fetchOwnProfileFullName(
  userId: string,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<string | null> {
  if (!userId || (!clientOverride && !isSupabaseConfigured())) {
    return null;
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { data, error } = await client
    .from('user_profiles')
    .select('full_name')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    if (isMissingSupabaseSchemaError(error)) {
      return null;
    }
    return null;
  }

  const rawName = (data as { full_name?: string | null } | null)?.full_name;
  const trimmed = typeof rawName === 'string' ? rawName.trim() : '';
  return trimmed || null;
}

export async function updateOwnProfileFullName(
  userId: string,
  fullName: string,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<string> {
  const cleanName = fullName.trim().slice(0, 120);
  if (!cleanName) {
    throw new Error('Display name cannot be empty.');
  }
  if (!userId || (!clientOverride && !isSupabaseConfigured())) {
    return cleanName;
  }
  const client = clientOverride ?? requireSupabaseClient();

  const { error: profileError } = await client
    .from('user_profiles')
    .update({ full_name: cleanName })
    .eq('user_id', userId);

  if (profileError && !isMissingSupabaseSchemaError(profileError)) {
    throw new Error(profileError.message);
  }

  const { error: authError } = await client.auth.updateUser({
    data: { full_name: cleanName },
  });
  if (authError) {
    throw new Error(authError.message);
  }

  return cleanName;
}

export async function fetchOwnerCustomerSummaries(
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<Record<string, OwnerCustomerSummary>> {
  if (!clientOverride && !isSupabaseConfigured()) {
    return {};
  }
  const client = clientOverride ?? requireSupabaseClient();
  const [wishlistsRes, prefsRes] = await Promise.all([
    client.from('customer_wishlists').select('user_id'),
    client
      .from('customer_preferences')
      .select('user_id, product_alerts_enabled, wishlist_alerts_enabled'),
  ]);

  if (wishlistsRes.error && !isMissingSupabaseSchemaError(wishlistsRes.error)) {
    throw new Error(wishlistsRes.error.message);
  }
  if (prefsRes.error && !isMissingSupabaseSchemaError(prefsRes.error)) {
    throw new Error(prefsRes.error.message);
  }

  const summaries: Record<string, OwnerCustomerSummary> = {};
  const ensureEntry = (userId: string) => {
    if (!summaries[userId]) {
      summaries[userId] = {
        userId,
        wishlistCount: 0,
        productAlertsEnabled: true,
        wishlistAlertsEnabled: true,
      };
    }
    return summaries[userId];
  };

  for (const row of (wishlistsRes.data ?? []) as Array<{ user_id: string }>) {
    if (!row?.user_id) continue;
    ensureEntry(String(row.user_id)).wishlistCount += 1;
  }

  for (const row of (prefsRes.data ?? []) as Array<{
    user_id: string;
    product_alerts_enabled?: boolean;
    wishlist_alerts_enabled?: boolean;
  }>) {
    if (!row?.user_id) continue;
    const entry = ensureEntry(String(row.user_id));
    entry.productAlertsEnabled = row.product_alerts_enabled ?? true;
    entry.wishlistAlertsEnabled = row.wishlist_alerts_enabled ?? true;
  }

  return summaries;
}
