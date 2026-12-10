import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearInFlightRequests,
  dedupeInFlight,
  isTransientError,
  SlidingWindowRateLimiter,
  SWRStorefrontCache,
  withRetryAndTimeout,
  withTimeout,
} from './requestResilience.ts';

test('dedupeInFlight coalesces concurrent calls with the same key and clears after completion', async () => {
  clearInFlightRequests();
  let calls = 0;

  const task = () =>
    new Promise<number>((resolve) => {
      calls += 1;
      setTimeout(() => resolve(42), 20);
    });

  const [a, b, c] = await Promise.all([
    dedupeInFlight('catalog:active', task),
    dedupeInFlight('catalog:active', task),
    dedupeInFlight('catalog:active', task),
  ]);

  assert.equal(calls, 1);
  assert.deepEqual([a, b, c], [42, 42, 42]);

  const d = await dedupeInFlight('catalog:active', task);
  assert.equal(d, 42);
  assert.equal(calls, 2);
});

test('isTransientError retries transient failures and never retries RLS/auth/4xx errors', () => {
  assert.equal(isTransientError(new Error('Request timed out after 5000ms')), true);
  assert.equal(isTransientError(new Error('503 Service Unavailable')), true);
  assert.equal(isTransientError(new Error('429 Too Many Requests')), true);
  assert.equal(isTransientError(new Error('Failed to fetch')), true);

  assert.equal(isTransientError(new Error('401 Unauthorized')), false);
  assert.equal(isTransientError(new Error('403 Forbidden')), false);
  assert.equal(
    isTransientError(new Error('new row violates row-level security policy')),
    false,
  );
  assert.equal(isTransientError(new Error('42501: permission denied')), false);
  assert.equal(isTransientError(new Error('PGRST116: 0 rows')), false);
});

test('withRetryAndTimeout retries transient errors up to maxRetries and succeeds', async () => {
  let attempt = 0;
  const result = await withRetryAndTimeout(
    async () => {
      attempt += 1;
      if (attempt < 3) {
        throw new Error('503 Service Unavailable');
      }
      return 'ok';
    },
    { maxRetries: 2, baseDelayMs: 25, timeoutMs: 1000 },
  );

  assert.equal(result, 'ok');
  assert.equal(attempt, 3);

  let nonRetryAttempts = 0;
  await assert.rejects(
    () =>
      withRetryAndTimeout(
        async () => {
          nonRetryAttempts += 1;
          throw new Error('42501: permission denied');
        },
        { maxRetries: 3, baseDelayMs: 25 },
      ),
    /permission denied/,
  );
  assert.equal(nonRetryAttempts, 1);
});

test('withTimeout rejects slow operations cleanly', async () => {
  await assert.rejects(
    () =>
      withTimeout(
        () => new Promise((resolve) => setTimeout(resolve, 250)),
        25,
      ),
    /timed out after 25ms/,
  );
});

test('SWRStorefrontCache distinguishes fresh, stale, and expired entries', () => {
  const cache = new SWRStorefrontCache({
    prefix: 'test_swr_',
    freshTtlMs: 1_000,
    staleTtlMs: 5_000,
  });

  cache.set('k1', { items: [1, 2, 3] }, 10_000);
  const fresh = cache.get<{ items: number[] }>('k1', 10_500);
  assert.ok(fresh);
  assert.equal(fresh.isFresh, true);
  assert.deepEqual(fresh.data.items, [1, 2, 3]);

  const stale = cache.get<{ items: number[] }>('k1', 12_500);
  assert.ok(stale);
  assert.equal(stale.isFresh, false);

  const expired = cache.get<{ items: number[] }>('k1', 16_000);
  assert.equal(expired, null);
});

test('SlidingWindowRateLimiter enforces request ceiling and recovers after window elapses', () => {
  const limiter = new SlidingWindowRateLimiter({
    maxRequests: 3,
    windowMs: 1_000,
  });

  assert.equal(limiter.consume('ip-1', 1000).allowed, true);
  assert.equal(limiter.consume('ip-1', 1100).allowed, true);
  assert.equal(limiter.consume('ip-1', 1200).allowed, true);

  const blocked = limiter.consume('ip-1', 1300);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterMs > 0);

  // Separate user/IP key stays unaffected
  assert.equal(limiter.consume('ip-2', 1300).allowed, true);

  // Original key recovers after sliding window advances past earliest hit
  assert.equal(limiter.consume('ip-1', 2100).allowed, true);
});

test('SWRStorefrontCache supports deleteByPrefix invalidation and bounded LRU memory eviction', () => {
  const cache = new SWRStorefrontCache({
    prefix: 'test_lru_',
    freshTtlMs: 60_000,
    staleTtlMs: 300_000,
    maxMemoryEntries: 16,
  });

  for (let i = 0; i < 20; i += 1) {
    cache.set(`catalog:page:women:${i}`, { i }, 10_000 + i);
  }
  cache.set('other:settings', { theme: 'clean' }, 10_050);

  // Oldest evicted due to maxMemoryEntries=16 while newest entries stay cached
  assert.equal(cache.get('catalog:page:women:0', 10_100), null);
  assert.ok(cache.get('catalog:page:women:19', 10_100));
  assert.ok(cache.get('other:settings', 10_100));

  cache.deleteByPrefix('catalog:');
  assert.equal(cache.get('catalog:page:women:19', 10_100), null);
  assert.ok(cache.get('other:settings', 10_100));
});

test('getCardThumbnailUrl and getFullResolutionImageUrl preserve legacy URLs and map sibling WebP variants cleanly', async () => {
  const { getCardThumbnailUrl, getFullResolutionImageUrl } = await import(
    './productImages.ts'
  );
  assert.equal(
    getCardThumbnailUrl('https://cdn.example.com/item-full.webp'),
    'https://cdn.example.com/item-thumb.webp',
  );
  assert.equal(
    getFullResolutionImageUrl('https://cdn.example.com/item-thumb.webp'),
    'https://cdn.example.com/item-full.webp',
  );
  assert.equal(
    getCardThumbnailUrl('https://cdn.example.com/legacy-photo.jpg'),
    'https://cdn.example.com/legacy-photo.jpg',
  );
});

