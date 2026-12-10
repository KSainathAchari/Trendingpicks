import type { SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseClient } from '../lib/supabase.ts';
import type { Category } from '../types/catalog.ts';
import { dedupeInFlight, withRetryAndTimeout } from '../utils/requestResilience.ts';
import { isMissingColumnError } from './supabaseErrors.ts';

export interface CategoryRow {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  image_url?: string | null;
  active?: boolean | null;
  created_by?: string | null;
  created_at?: string | null;
}

const PUBLIC_CATEGORY_SELECT =
  'id, name, slug, description, image_url, active, created_at';
const ADMIN_CATEGORY_SELECT =
  'id, name, slug, description, image_url, active, created_by, created_at';

export function mapCategoryRow(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description ?? '',
    imageUrl: row.image_url ?? '',
    active: row.active ?? true,
    createdBy: row.created_by ?? null,
    createdAt: row.created_at ?? undefined,
  };
}

export async function fetchActiveCategories(
  clientOverride?: SupabaseClient,
): Promise<Category[]> {
  const execute = () =>
    withRetryAndTimeout(async () => {
      const client = clientOverride ?? requireSupabaseClient();
      const { data, error } = await client
        .from('categories')
        .select(PUBLIC_CATEGORY_SELECT)
        .eq('active', true)
        .order('created_at', { ascending: true });

      if (error) {
        throw new Error(`${error.code ? `${error.code}: ` : ''}${error.message}`);
      }
      return (data ?? []).map((row) => mapCategoryRow(row as CategoryRow));
    });

  return clientOverride ? execute() : dedupeInFlight('categories:active', execute);
}

export async function fetchAllCategoriesForAdmin(
  clientOverride?: SupabaseClient,
): Promise<Category[]> {
  const execute = () =>
    withRetryAndTimeout(async () => {
      const client = clientOverride ?? requireSupabaseClient();
      let { data, error } = await client
        .from('categories')
        .select(ADMIN_CATEGORY_SELECT)
        .order('created_at', { ascending: true });

      if (error && isMissingColumnError(error, 'created_by')) {
        const fallback = await client
          .from('categories')
          .select(PUBLIC_CATEGORY_SELECT)
          .order('created_at', { ascending: true });
        data = fallback.data as unknown as typeof data;
        error = fallback.error;
      }

      if (error) {
        throw new Error(`${error.code ? `${error.code}: ` : ''}${error.message}`);
      }
      return (data ?? []).map((row) => mapCategoryRow(row as CategoryRow));
    });

  return clientOverride ? execute() : dedupeInFlight('categories:admin', execute);
}

export async function createCategoryInSupabase(
  input: {
    name: string;
    slug: string;
    description: string;
    imageUrl?: string;
    active?: boolean;
  },
  clientOverride?: SupabaseClient,
): Promise<Category> {
  const client = clientOverride ?? requireSupabaseClient();
  const payload = {
    name: input.name.trim(),
    slug: input.slug.trim(),
    description: input.description.trim(),
    image_url: (input.imageUrl ?? '').trim(),
    active: input.active ?? true,
  };

  let { data, error } = await client
    .from('categories')
    .insert(payload)
    .select(ADMIN_CATEGORY_SELECT)
    .single();

  if (error && isMissingColumnError(error, 'created_by')) {
    const fallback = await client
      .from('categories')
      .insert(payload)
      .select(PUBLIC_CATEGORY_SELECT)
      .single();
    data = fallback.data as unknown as typeof data;
    error = fallback.error;
  }

  if (error) {
    throw new Error(error.message);
  }
  return mapCategoryRow(data as CategoryRow);
}

export async function updateCategoryInSupabase(
  categoryId: string,
  input: {
    name: string;
    slug: string;
    description: string;
    imageUrl?: string;
    active?: boolean;
  },
  options?: {
    client?: SupabaseClient;
    scopeUserId?: string;
    isOwner?: boolean;
  },
): Promise<Category> {
  const client = options?.client ?? requireSupabaseClient();
  const payload = {
    name: input.name.trim(),
    slug: input.slug.trim(),
    description: input.description.trim(),
    image_url: (input.imageUrl ?? '').trim(),
    active: input.active ?? true,
  };

  const buildQuery = (selectCols: string) => {
    let query = client.from('categories').update(payload).eq('id', categoryId);
    if (options?.isOwner === false && options.scopeUserId) {
      query = query.eq('created_by', options.scopeUserId);
    }
    return query.select(selectCols).maybeSingle();
  };

  let { data, error } = await buildQuery(ADMIN_CATEGORY_SELECT);
  if (error && isMissingColumnError(error, 'created_by')) {
    const fallback = await client
      .from('categories')
      .update(payload)
      .eq('id', categoryId)
      .select(PUBLIC_CATEGORY_SELECT)
      .maybeSingle();
    data = fallback.data as unknown as typeof data;
    error = fallback.error;
  }

  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new Error(
      'Access denied: you can only update categories created inside your own workspace.',
    );
  }
  return mapCategoryRow(data as unknown as CategoryRow);
}

export async function deleteCategoryInSupabase(
  categoryId: string,
  options?: {
    client?: SupabaseClient;
    scopeUserId?: string;
    isOwner?: boolean;
  },
): Promise<void> {
  const client = options?.client ?? requireSupabaseClient();
  let query = client.from('categories').delete().eq('id', categoryId);
  if (options?.isOwner === false && options.scopeUserId) {
    query = query.eq('created_by', options.scopeUserId);
  }
  const { data, error } = await query.select('id').maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new Error(
      'Access denied: you can only remove categories created inside your own workspace.',
    );
  }
}
