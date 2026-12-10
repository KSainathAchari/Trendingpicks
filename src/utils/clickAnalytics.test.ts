import test from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_PRODUCTS } from '../data/sampleCatalog.ts';
import type { ClickAnalyticsEvent, Product } from '../types/catalog.ts';
import {
  computeClickTimeWindowBounds,
  computeLiveClickAnalytics,
  computeProductCounts,
  mergeDeduplicatedClickEvents,
} from './clickAnalytics.ts';

test('mergeDeduplicatedClickEvents deduplicates identical click IDs across Realtime and polling', () => {
  const initial: ClickAnalyticsEvent[] = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      productId: 'prod-1',
      clickedAt: '2026-12-04T09:00:00.000Z',
      source: 'product_details',
    },
  ];
  const pollOrRealtime: ClickAnalyticsEvent[] = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      productId: 'prod-1',
      clickedAt: '2026-12-04T09:00:00.000Z',
      source: 'product_details',
    },
    {
      id: '22222222-2222-2222-2222-222222222222',
      productId: 'prod-2',
      clickedAt: '2026-12-04T10:00:00.000Z',
      source: 'product_card',
    },
  ];

  const merged = mergeDeduplicatedClickEvents(initial, pollOrRealtime);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, '22222222-2222-2222-2222-222222222222');
  assert.equal(merged[1].id, '11111111-1111-1111-1111-111111111111');
});

test('computeProductCounts counts total, active, and inactive products accurately including zero state', () => {
  assert.deepEqual(computeProductCounts([]), {
    total: 0,
    active: 0,
    inactive: 0,
  });

  const subset: Product[] = [
    { ...SAMPLE_PRODUCTS[0], active: true },
    { ...SAMPLE_PRODUCTS[1], active: false },
    { ...SAMPLE_PRODUCTS[2], active: true },
  ];
  assert.deepEqual(computeProductCounts(subset), {
    total: 3,
    active: 2,
    inactive: 1,
  });
});

test('computeLiveClickAnalytics computes Today, 7d, 30d, Total clicks and sorts Product-Wise rows by highest clicks', () => {
  const ref = new Date(2026, 11, 4, 15, 30, 0, 0); // Dec 4, 2026 15:30 local
  const bounds = computeClickTimeWindowBounds(ref);

  const isoAtDaysAgo = (daysAgo: number, hour = 10) => {
    const d = new Date(
      ref.getFullYear(),
      ref.getMonth(),
      ref.getDate() - daysAgo,
      hour,
      0,
      0,
      0,
    );
    return d.toISOString();
  };

  assert.ok(Date.parse(isoAtDaysAgo(0, 9)) >= bounds.todayStartMs);

  const products: Product[] = [
    { ...SAMPLE_PRODUCTS[0], id: 'p-a', name: 'Kurti Alpha', active: true },
    { ...SAMPLE_PRODUCTS[1], id: 'p-b', name: 'Lamp Beta', active: true },
    { ...SAMPLE_PRODUCTS[2], id: 'p-c', name: 'Bag Gamma', active: false },
  ];

  const clickEvents: ClickAnalyticsEvent[] = [
    // Today (Dec 4): 2 for p-b, 1 for p-a
    { id: 'c1', productId: 'p-b', clickedAt: isoAtDaysAgo(0, 11), source: 'product_details' },
    { id: 'c2', productId: 'p-b', clickedAt: isoAtDaysAgo(0, 14), source: 'product_card' },
    { id: 'c3', productId: 'p-a', clickedAt: isoAtDaysAgo(0, 9), source: 'product_details' },
    // 3 days ago (within 7d and 30d): 2 for p-a
    { id: 'c4', productId: 'p-a', clickedAt: isoAtDaysAgo(3, 12), source: 'hero_carousel' },
    { id: 'c5', productId: 'p-a', clickedAt: isoAtDaysAgo(3, 13), source: 'wishlist' },
    // 15 days ago (within 30d only): 1 for p-c
    { id: 'c6', productId: 'p-c', clickedAt: isoAtDaysAgo(15, 16), source: 'category' },
    // 45 days ago (Total only, outside 30d): 1 for p-b
    { id: 'c7', productId: 'p-b', clickedAt: isoAtDaysAgo(45, 10), source: 'product_details' },
  ];

  const result = computeLiveClickAnalytics({
    products,
    clickEvents,
    referenceDate: ref,
  });

  assert.deepEqual(result.productCounts, {
    total: 3,
    active: 2,
    inactive: 1,
  });

  assert.deepEqual(result.clickCounts, {
    totalClicks: 7,
    todayClicks: 3,
    last7DaysClicks: 5,
    last30DaysClicks: 6,
  });

  // Sorted by highest totalClicks descending: p-a (3, today 1) vs p-b (3, today 2) -> p-b first due to higher todayClicks tie-break!
  assert.equal(result.productRows.length, 3);
  assert.equal(result.productRows[0].productId, 'p-b');
  assert.equal(result.productRows[0].totalClicks, 3);
  assert.equal(result.productRows[0].todayClicks, 2);
  assert.equal(result.productRows[0].lastClickedAt, isoAtDaysAgo(0, 14));

  assert.equal(result.productRows[1].productId, 'p-a');
  assert.equal(result.productRows[1].totalClicks, 3);
  assert.equal(result.productRows[1].todayClicks, 1);

  assert.equal(result.productRows[2].productId, 'p-c');
  assert.equal(result.productRows[2].totalClicks, 1);
  assert.equal(result.productRows[2].todayClicks, 0);
  assert.equal(result.productRows[2].active, false);
});
