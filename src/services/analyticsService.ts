import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { isSupabaseConfigured, requireSupabaseClient } from '../lib/supabase.ts';
import type {
  ClickAnalyticsEvent,
  ClickAnalyticsSummary,
  DateClickReport,
  LiveClickSummaryCounts,
  Product,
  ProductClickStats,
} from '../types/catalog.ts';
import {
  computeClickTimeWindowBounds,
  mergeDeduplicatedClickEvents,
} from '../utils/clickAnalytics.ts';
import {
  dedupeInFlight,
  SlidingWindowRateLimiter,
  withRetryAndTimeout,
} from '../utils/requestResilience.ts';

export interface RecordAffiliateClickResult {
  ok: boolean;
  clickId?: string;
  event?: ClickAnalyticsEvent;
  deduplicated?: boolean;
  error?: string;
}

export const RECENT_CLICK_LOG_LIMIT = 500;
const CLICK_DEDUPE_WINDOW_MS = 750;
const recentClickLocks = new Map<string, number>();
const clientClickBurstLimiter = new SlidingWindowRateLimiter({
  maxRequests: 30,
  windowMs: 60_000,
});

export function clearClickDedupeLocks(): void {
  recentClickLocks.clear();
}

export function sanitizeClickSource(source?: string): string {
  const cleaned = (source ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || 'product_details';
}

export function summarizeClickEvents(
  events: ClickAnalyticsEvent[],
): ClickAnalyticsSummary {
  const deduped = mergeDeduplicatedClickEvents([], events);
  const byProduct: Record<string, ProductClickStats> = {};
  const byDateAccumulator: Record<string, { total: number; productIds: Set<string> }> = {};

  for (const event of deduped) {
    const existing = byProduct[event.productId];
    if (!existing) {
      byProduct[event.productId] = {
        productId: event.productId,
        productName: event.productName ?? event.productId,
        totalClicks: 1,
        lastClickedAt: event.clickedAt,
      };
    } else {
      existing.totalClicks += 1;
      if (event.clickedAt > existing.lastClickedAt) {
        existing.lastClickedAt = event.clickedAt;
      }
      if (!existing.productName && event.productName) {
        existing.productName = event.productName;
      }
    }

    const dateKey = (event.clickedAt || '').slice(0, 10) || 'Unknown';
    if (!byDateAccumulator[dateKey]) {
      byDateAccumulator[dateKey] = { total: 0, productIds: new Set() };
    }
    byDateAccumulator[dateKey].total += 1;
    byDateAccumulator[dateKey].productIds.add(event.productId);
  }

  let topProductId: string | null = null;
  let topProductName: string | null = null;
  let maxClicks = 0;

  for (const stats of Object.values(byProduct)) {
    if (stats.totalClicks > maxClicks) {
      maxClicks = stats.totalClicks;
      topProductId = stats.productId;
      topProductName = stats.productName;
    }
  }

  const byDate: DateClickReport[] = Object.entries(byDateAccumulator)
    .map(([date, info]) => ({
      date,
      totalClicks: info.total,
      uniqueProducts: info.productIds.size,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));

  const recentEvents = deduped.slice(0, 50);

  return {
    totalClicks: deduped.length,
    topProductId,
    topProductName,
    byProduct,
    byDate,
    recentEvents,
  };
}

/**
 * Records a single outbound affiliate click via the secure PostgreSQL RPC
 * `public.record_affiliate_click(uuid, text)` when Supabase is configured.
 * Guards against accidental rapid double-clicks and never uses insecure direct inserts.
 */
export async function recordAffiliateClick(
  productId: string,
  source = 'product_details',
  useSupabase?: boolean,
  options?: {
    client?: SupabaseClient;
    dedupeWindowMs?: number;
    skipDedupe?: boolean;
    productName?: string;
    affiliateUrl?: string;
  },
): Promise<RecordAffiliateClickResult> {
  const cleanProductId = productId.trim();
  const cleanSource = sanitizeClickSource(source);
  if (!cleanProductId) {
    return { ok: false, error: 'Missing product ID.' };
  }

  const lockWindow = options?.dedupeWindowMs ?? CLICK_DEDUPE_WINDOW_MS;
  const lockKey = `${cleanProductId}:${cleanSource}`;
  const now = Date.now();
  if (!options?.skipDedupe && lockWindow > 0) {
    const prevTs = recentClickLocks.get(lockKey);
    if (prevTs !== undefined && now - prevTs < lockWindow) {
      return { ok: true, deduplicated: true };
    }
    const burst = clientClickBurstLimiter.consume(cleanSource, now);
    if (!burst.allowed) {
      return { ok: true, deduplicated: true };
    }
    recentClickLocks.set(lockKey, now);
  }

  const shouldUseSupabase =
    useSupabase !== undefined ? useSupabase : isSupabaseConfigured();

  if (shouldUseSupabase) {
    try {
      const client = options?.client ?? requireSupabaseClient();
      const { data, error: rpcError } = await client.rpc('record_affiliate_click', {
        p_product_id: cleanProductId,
        p_source: cleanSource,
      });

      if (rpcError) {
        return {
          ok: false,
          error: rpcError.message,
        };
      }

      const clickId =
        typeof data === 'string' && data.trim().length > 0 ? data.trim() : undefined;
      return {
        ok: true,
        clickId,
        event: clickId
          ? {
              id: clickId,
              productId: cleanProductId,
              productName: options?.productName,
              clickedAt: new Date().toISOString(),
              source: cleanSource,
            }
          : undefined,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to record affiliate click.',
      };
    }
  }

  try {
    const res = await fetch('/api/analytics/click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: cleanProductId,
        source: cleanSource,
        productName: options?.productName,
        affiliateUrl: options?.affiliateUrl,
      }),
      keepalive: true,
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const json = (await res.json()) as {
      ok?: boolean;
      id?: string;
      event?: ClickAnalyticsEvent;
    };
    return {
      ok: Boolean(json?.ok ?? true),
      clickId: json?.id ?? json?.event?.id,
      event: json?.event,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error recording click.',
    };
  }
}

function parseWorkspaceClickSummaryRpc(
  raw: unknown,
): LiveClickSummaryCounts | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.totalClicks !== 'number' ||
    typeof obj.todayClicks !== 'number' ||
    typeof obj.last7DaysClicks !== 'number' ||
    typeof obj.last30DaysClicks !== 'number'
  ) {
    return null;
  }
  return {
    totalClicks: obj.totalClicks,
    todayClicks: obj.todayClicks,
    last7DaysClicks: obj.last7DaysClicks,
    last30DaysClicks: obj.last30DaysClicks,
  };
}

export async function fetchLiveClickAnalyticsFromSupabase(options?: {
  client?: SupabaseClient;
  referenceDate?: Date;
  ownerUserId?: string;
  isOwner?: boolean;
  allowedProductIds?: string[];
}): Promise<{
  events: ClickAnalyticsEvent[];
  exactCounts: LiveClickSummaryCounts;
}> {
  const client = options?.client ?? requireSupabaseClient();
  const bounds = computeClickTimeWindowBounds(options?.referenceDate);
  const scopeOwnerId = options?.ownerUserId?.trim() || null;

  if (options?.isOwner === false && !scopeOwnerId) {
    throw new Error(
      'Authenticated Admin user ID is required to read isolated click analytics.',
    );
  }

  const execute = async () => {
    const allowedSet =
      options?.allowedProductIds !== undefined
        ? new Set(options.allowedProductIds)
        : null;

    let rpcCounts: LiveClickSummaryCounts | null = null;
    if (
      !allowedSet &&
      typeof (client as unknown as { rpc?: unknown }).rpc === 'function'
    ) {
      try {
        const rpcRes = await client.rpc(
          'get_workspace_click_analytics_summary',
          {
            p_filter_admin_id: scopeOwnerId,
            p_today_start: bounds.todayStartIso,
            p_seven_days_start: bounds.sevenDaysStartIso,
            p_thirty_days_start: bounds.thirtyDaysStartIso,
          },
        );
        if (!rpcRes.error) {
          rpcCounts = parseWorkspaceClickSummaryRpc(rpcRes.data);
        }
      } catch {
        // Fall back to direct count queries when migration 009 is not yet applied
      }
    }

    let totalCount: number | null = null;
    let todayCount: number | null = null;
    let sevenDayCount: number | null = null;
    let thirtyDayCount: number | null = null;

    if (!rpcCounts) {
      let totalQuery = client
        .from('click_analytics')
        .select('id', { count: 'exact', head: true });
      let todayQuery = client
        .from('click_analytics')
        .select('id', { count: 'exact', head: true })
        .gte('clicked_at', bounds.todayStartIso);
      let sevenDayQuery = client
        .from('click_analytics')
        .select('id', { count: 'exact', head: true })
        .gte('clicked_at', bounds.sevenDaysStartIso);
      let thirtyDayQuery = client
        .from('click_analytics')
        .select('id', { count: 'exact', head: true })
        .gte('clicked_at', bounds.thirtyDaysStartIso);

      if (scopeOwnerId) {
        totalQuery = totalQuery.eq('product_owner_id', scopeOwnerId);
        todayQuery = todayQuery.eq('product_owner_id', scopeOwnerId);
        sevenDayQuery = sevenDayQuery.eq('product_owner_id', scopeOwnerId);
        thirtyDayQuery = thirtyDayQuery.eq('product_owner_id', scopeOwnerId);
      }

      const [totalRes, todayRes, sevenDayRes, thirtyDayRes] = await Promise.all([
        totalQuery,
        todayQuery,
        sevenDayQuery,
        thirtyDayQuery,
      ]);

      const countErr =
        totalRes.error ?? todayRes.error ?? sevenDayRes.error ?? thirtyDayRes.error;
      if (countErr) {
        throw new Error(
          `Failed to read click counts from public.click_analytics: ${countErr.code ? `${countErr.code}: ` : ''}${countErr.message}`,
        );
      }

      totalCount = typeof totalRes.count === 'number' ? totalRes.count : null;
      todayCount = typeof todayRes.count === 'number' ? todayRes.count : null;
      sevenDayCount = typeof sevenDayRes.count === 'number' ? sevenDayRes.count : null;
      thirtyDayCount = typeof thirtyDayRes.count === 'number' ? thirtyDayRes.count : null;
    }

    let pageQuery = scopeOwnerId
      ? client
          .from('click_analytics')
          .select('id, product_id, product_owner_id, clicked_at, source')
          .eq('product_owner_id', scopeOwnerId)
      : client
          .from('click_analytics')
          .select('id, product_id, clicked_at, source');

    const { data, error } = await pageQuery
      .order('clicked_at', { ascending: false })
      .range(0, RECENT_CLICK_LOG_LIMIT - 1);

    if (error) {
      throw new Error(
        `Failed to load click history from public.click_analytics: ${error.code ? `${error.code}: ` : ''}${error.message}`,
      );
    }

    const collected: ClickAnalyticsEvent[] = (
      (data ?? []) as unknown as Array<{
        id: unknown;
        product_id: unknown;
        product_owner_id?: unknown;
        clicked_at: unknown;
        source?: unknown;
      }>
    ).map((row) => ({
      id: String(row.id),
      productId: String(row.product_id),
      productOwnerId: row.product_owner_id ? String(row.product_owner_id) : null,
      clickedAt: String(row.clicked_at),
      source: String(row.source ?? 'product_details'),
    }));

    const scopedEvents = allowedSet
      ? collected.filter((ev) => allowedSet.has(ev.productId))
      : collected;

    const deduped = mergeDeduplicatedClickEvents([], scopedEvents);

    return {
      events: deduped,
      exactCounts: rpcCounts
        ? rpcCounts
        : {
            totalClicks:
              totalCount !== null && !allowedSet ? totalCount : deduped.length,
            todayClicks:
              todayCount !== null && !allowedSet
                ? todayCount
                : deduped.filter((e) => e.clickedAt >= bounds.todayStartIso).length,
            last7DaysClicks:
              sevenDayCount !== null && !allowedSet
                ? sevenDayCount
                : deduped.filter((e) => e.clickedAt >= bounds.sevenDaysStartIso).length,
            last30DaysClicks:
              thirtyDayCount !== null && !allowedSet
                ? thirtyDayCount
                : deduped.filter((e) => e.clickedAt >= bounds.thirtyDaysStartIso).length,
          },
    };
  };

  return options?.client
    ? execute()
    : dedupeInFlight(
        `admin:clicks:${options?.isOwner === false ? 'admin' : 'owner'}:${scopeOwnerId ?? 'all'}`,
        () => withRetryAndTimeout(execute),
      );
}

export async function fetchSessionClicksFromApi(): Promise<{
  events: ClickAnalyticsEvent[];
  error?: string;
}> {
  try {
    const res = await fetch('/api/analytics/clicks');
    if (!res.ok) {
      return { events: [], error: `HTTP ${res.status}` };
    }
    const json = (await res.json()) as { clickEvents?: ClickAnalyticsEvent[] };
    const events = Array.isArray(json?.clickEvents) ? json.clickEvents : [];
    return { events: mergeDeduplicatedClickEvents([], events) };
  } catch (err) {
    return {
      events: [],
      error: err instanceof Error ? err.message : 'Unable to reach analytics endpoint.',
    };
  }
}

export function subscribeToLiveAnalytics(
  client: SupabaseClient,
  handlers: {
    onClickInsert: (event: ClickAnalyticsEvent) => void;
    onClickRefreshNeeded: () => void;
    onProductsChanged: () => void;
    onStatusChange: (status: string) => void;
  },
): () => void {
  const channel: RealtimeChannel = client
    .channel(`tp-live-admin-analytics-${Date.now()}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'click_analytics' },
      (payload) => {
        const row = payload.new as
          | {
              id?: unknown;
              product_id?: unknown;
              product_owner_id?: unknown;
              clicked_at?: unknown;
              source?: unknown;
            }
          | undefined;
        if (!row?.id || !row?.product_id) return;
        handlers.onClickInsert({
          id: String(row.id),
          productId: String(row.product_id),
          productOwnerId: row.product_owner_id
            ? String(row.product_owner_id)
            : null,
          clickedAt: row.clicked_at
            ? String(row.clicked_at)
            : new Date().toISOString(),
          source: row.source ? String(row.source) : 'product_details',
        });
      },
    )
    .on(
      'postgres_changes',
      { event: 'DELETE', schema: 'public', table: 'click_analytics' },
      () => {
        handlers.onClickRefreshNeeded();
      },
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'products' },
      () => {
        handlers.onProductsChanged();
      },
    )
    .subscribe((status) => {
      handlers.onStatusChange(status);
    });

  return () => {
    void client.removeChannel(channel);
  };
}

export async function fetchClickAnalyticsSummary(
  products: Product[],
  useSupabase?: boolean,
): Promise<ClickAnalyticsSummary> {
  const nameMap = new Map(products.map((p) => [p.id, p.name]));

  const shouldUseSupabase =
    useSupabase !== undefined ? useSupabase : isSupabaseConfigured();

  if (shouldUseSupabase) {
    const { events } = await fetchLiveClickAnalyticsFromSupabase();
    return summarizeClickEvents(
      events.map((ev) => ({
        ...ev,
        productName: nameMap.get(ev.productId) ?? ev.productName ?? ev.productId,
      })),
    );
  }

  return summarizeClickEvents([]);
}
