import type {
  ClickAnalyticsEvent,
  LiveClickSummaryCounts,
  LiveProductCounts,
  Product,
  ProductClickAnalyticsRow,
} from '../types/catalog.ts';
import { getPrimaryProductImage } from './productImages.ts';

export interface ClickTimeWindowBounds {
  todayStartMs: number;
  sevenDaysStartMs: number;
  thirtyDaysStartMs: number;
  nowMs: number;
  todayStartIso: string;
  sevenDaysStartIso: string;
  thirtyDaysStartIso: string;
}

/**
 * Computes local-day boundaries for Today, Last 7 Days (today + 6 prior days),
 * and Last 30 Days (today + 29 prior days).
 */
export function computeClickTimeWindowBounds(
  referenceDate = new Date(),
): ClickTimeWindowBounds {
  const todayStart = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
    0,
    0,
    0,
    0,
  );
  const sevenDaysStart = new Date(todayStart);
  sevenDaysStart.setDate(sevenDaysStart.getDate() - 6);

  const thirtyDaysStart = new Date(todayStart);
  thirtyDaysStart.setDate(thirtyDaysStart.getDate() - 29);

  return {
    todayStartMs: todayStart.getTime(),
    sevenDaysStartMs: sevenDaysStart.getTime(),
    thirtyDaysStartMs: thirtyDaysStart.getTime(),
    nowMs: referenceDate.getTime(),
    todayStartIso: todayStart.toISOString(),
    sevenDaysStartIso: sevenDaysStart.toISOString(),
    thirtyDaysStartIso: thirtyDaysStart.toISOString(),
  };
}

/**
 * Merges and deduplicates click analytics events strictly by `id` so
 * Realtime inserts, focus refreshes, and 15-second polls never double-count clicks.
 */
export function mergeDeduplicatedClickEvents(
  existing: ClickAnalyticsEvent[],
  incoming: ClickAnalyticsEvent[],
): ClickAnalyticsEvent[] {
  const byId = new Map<string, ClickAnalyticsEvent>();

  for (const ev of existing) {
    if (!ev.id) continue;
    byId.set(ev.id, ev);
  }
  for (const ev of incoming) {
    if (!ev.id) continue;
    const prev = byId.get(ev.id);
    byId.set(ev.id, prev ? { ...prev, ...ev } : ev);
  }

  return Array.from(byId.values()).sort((a, b) => {
    const timeCmp = (b.clickedAt || '').localeCompare(a.clickedAt || '');
    if (timeCmp !== 0) return timeCmp;
    return b.id.localeCompare(a.id);
  });
}

export function computeProductCounts(products: Product[]): LiveProductCounts {
  let active = 0;
  let inactive = 0;
  for (const product of products) {
    if (product.active) {
      active += 1;
    } else {
      inactive += 1;
    }
  }
  return {
    total: products.length,
    active,
    inactive,
  };
}

export function computeLiveClickAnalytics(params: {
  products: Product[];
  clickEvents: ClickAnalyticsEvent[];
  referenceDate?: Date;
  explicitProductCounts?: LiveProductCounts;
  explicitClickCounts?: Partial<LiveClickSummaryCounts>;
}): {
  productCounts: LiveProductCounts;
  clickCounts: LiveClickSummaryCounts;
  productRows: ProductClickAnalyticsRow[];
} {
  const {
    products,
    clickEvents,
    referenceDate = new Date(),
    explicitProductCounts,
    explicitClickCounts,
  } = params;

  const deduplicated = mergeDeduplicatedClickEvents([], clickEvents);
  const bounds = computeClickTimeWindowBounds(referenceDate);
  const productCounts = explicitProductCounts ?? computeProductCounts(products);

  let todayClicks = 0;
  let last7DaysClicks = 0;
  let last30DaysClicks = 0;

  const productMap = new Map(products.map((p) => [p.id, p]));
  const rowsByProduct = new Map<string, ProductClickAnalyticsRow>();

  for (const product of products) {
    rowsByProduct.set(product.id, {
      productId: product.id,
      productSlug: product.slug,
      productName: product.name,
      productImage: getPrimaryProductImage(product),
      fallbackIllustration: product.fallbackIllustration,
      category: product.category,
      active: product.active,
      affiliateUrl: product.affiliateUrl,
      totalClicks: 0,
      todayClicks: 0,
      lastClickedAt: null,
    });
  }

  for (const ev of deduplicated) {
    const parsedMs = Date.parse(ev.clickedAt);
    const hasValidMs = Number.isFinite(parsedMs);
    const isToday = hasValidMs && parsedMs >= bounds.todayStartMs;
    const is7d = hasValidMs && parsedMs >= bounds.sevenDaysStartMs;
    const is30d = hasValidMs && parsedMs >= bounds.thirtyDaysStartMs;

    if (isToday) todayClicks += 1;
    if (is7d) last7DaysClicks += 1;
    if (is30d) last30DaysClicks += 1;

    let row = rowsByProduct.get(ev.productId);
    if (!row) {
      const matched = productMap.get(ev.productId);
      row = {
        productId: ev.productId,
        productSlug: matched?.slug,
        productName: matched?.name ?? ev.productName ?? ev.productId,
        productImage: matched ? getPrimaryProductImage(matched) : '',
        fallbackIllustration: matched?.fallbackIllustration,
        category: matched?.category ?? 'Catalog Item',
        active: matched?.active ?? true,
        affiliateUrl: matched?.affiliateUrl ?? '',
        totalClicks: 0,
        todayClicks: 0,
        lastClickedAt: null,
      };
      rowsByProduct.set(ev.productId, row);
    }

    row.totalClicks += 1;
    if (isToday) {
      row.todayClicks += 1;
    }
    if (
      ev.clickedAt &&
      (!row.lastClickedAt || ev.clickedAt > row.lastClickedAt)
    ) {
      row.lastClickedAt = ev.clickedAt;
    }
  }

  const productRows = Array.from(rowsByProduct.values()).sort((a, b) => {
    if (b.totalClicks !== a.totalClicks) {
      return b.totalClicks - a.totalClicks;
    }
    if (b.todayClicks !== a.todayClicks) {
      return b.todayClicks - a.todayClicks;
    }
    const lastCmp = (b.lastClickedAt ?? '').localeCompare(a.lastClickedAt ?? '');
    if (lastCmp !== 0) return lastCmp;
    return a.productName.localeCompare(b.productName);
  });

  const clickCounts: LiveClickSummaryCounts = {
    totalClicks: Math.max(
      deduplicated.length,
      explicitClickCounts?.totalClicks ?? 0,
    ),
    todayClicks: Math.max(
      todayClicks,
      explicitClickCounts?.todayClicks ?? 0,
    ),
    last7DaysClicks: Math.max(
      last7DaysClicks,
      explicitClickCounts?.last7DaysClicks ?? 0,
    ),
    last30DaysClicks: Math.max(
      last30DaysClicks,
      explicitClickCounts?.last30DaysClicks ?? 0,
    ),
  };

  return {
    productCounts,
    clickCounts,
    productRows,
  };
}

export function formatClickTimestamp(isoTimestamp: string | null): string {
  if (!isoTimestamp) return 'No clicks yet';
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return 'No clicks yet';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(parsed);
}
