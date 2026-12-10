const inFlightRequests = new Map<string, Promise<unknown>>();

export function dedupeInFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key);
  if (existing) {
    return existing as Promise<T>;
  }
  const promise = Promise.resolve()
    .then(fn)
    .finally(() => {
      if (inFlightRequests.get(key) === promise) {
        inFlightRequests.delete(key);
      }
    });
  inFlightRequests.set(key, promise);
  return promise;
}

export function clearInFlightRequests(): void {
  inFlightRequests.clear();
}

export function isTransientError(error: unknown): boolean {
  if (!error) return false;
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error);
  const lower = message.toLowerCase();

  // Never retry authorization, RLS, validation, or missing-schema errors.
  if (
    /\b(400|401|403|404|409|422)\b/.test(lower) ||
    lower.includes('row-level security') ||
    lower.includes('permission denied') ||
    lower.includes('access denied') ||
    lower.includes('unauthorized') ||
    lower.includes('jwt') ||
    lower.includes('pgrst') ||
    lower.includes('violates') ||
    lower.includes('does not exist')
  ) {
    return false;
  }

  return (
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('eai_again') ||
    lower.includes('429') ||
    lower.includes('too many requests') ||
    /\b50[0234]\b/.test(lower) ||
    lower.includes('service unavailable') ||
    lower.includes('gateway')
  );
}

export async function withTimeout<T>(
  fn: () => Promise<T>,
  timeoutMs = 10_000,
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return fn();
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race<T>([
      fn(),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Request timed out after ${timeoutMs}ms.`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export async function withRetryAndTimeout<T>(
  fn: () => Promise<T>,
  options?: {
    timeoutMs?: number;
    maxRetries?: number;
    baseDelayMs?: number;
    shouldRetry?: (error: unknown) => boolean;
  },
): Promise<T> {
  const timeoutMs = options?.timeoutMs ?? 12_000;
  const maxRetries = Math.max(0, options?.maxRetries ?? 2);
  const baseDelayMs = Math.max(25, options?.baseDelayMs ?? 250);
  const shouldRetry = options?.shouldRetry ?? isTransientError;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await withTimeout(fn, timeoutMs);
    } catch (err) {
      lastError = err;
      if (attempt >= maxRetries || !shouldRetry(err)) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 80);
      const waitMs = Math.min(3_000, baseDelayMs * 2 ** attempt + jitter);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  throw lastError;
}

export interface CacheEnvelope<T> {
  data: T;
  savedAt: number;
}

export class SWRStorefrontCache {
  private readonly memory = new Map<string, CacheEnvelope<unknown>>();
  private readonly prefix: string;
  private readonly maxMemoryEntries: number;
  readonly freshTtlMs: number;
  readonly staleTtlMs: number;

  constructor(options?: {
    prefix?: string;
    freshTtlMs?: number;
    staleTtlMs?: number;
    maxMemoryEntries?: number;
  }) {
    this.prefix = options?.prefix ?? 'tp_swr_';
    this.freshTtlMs = options?.freshTtlMs ?? 60_000;
    this.staleTtlMs = options?.staleTtlMs ?? 300_000;
    this.maxMemoryEntries = Math.max(16, options?.maxMemoryEntries ?? 120);
  }

  get<T>(
    key: string,
    now = Date.now(),
  ): { data: T; isFresh: boolean } | null {
    let envelope = this.memory.get(key) as CacheEnvelope<T> | undefined;
    if (!envelope && typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(`${this.prefix}${key}`);
        if (raw) {
          const parsed = JSON.parse(raw) as CacheEnvelope<T>;
          if (
            parsed &&
            typeof parsed.savedAt === 'number' &&
            'data' in parsed
          ) {
            envelope = parsed;
            this.memory.set(key, envelope);
          }
        }
      } catch {
        // Ignore storage read errors in restricted iframes/private tabs.
      }
    }

    if (!envelope) return null;
    const ageMs = now - envelope.savedAt;
    if (ageMs < 0 || ageMs > this.staleTtlMs) {
      this.delete(key);
      return null;
    }

    // Refresh insertion order for bounded memory LRU behavior
    this.memory.delete(key);
    this.memory.set(key, envelope);

    return {
      data: envelope.data,
      isFresh: ageMs <= this.freshTtlMs,
    };
  }

  set<T>(key: string, data: T, now = Date.now()): void {
    const envelope: CacheEnvelope<T> = { data, savedAt: now };
    this.memory.delete(key);
    this.memory.set(key, envelope);
    while (this.memory.size > this.maxMemoryEntries) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey === undefined) break;
      this.memory.delete(oldestKey);
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          `${this.prefix}${key}`,
          JSON.stringify(envelope),
        );
      } catch {
        // Ignore storage quota / security restrictions cleanly.
      }
    }
  }

  delete(key: string): void {
    this.memory.delete(key);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(`${this.prefix}${key}`);
      } catch {
        // Ignore storage restrictions.
      }
    }
  }

  deleteByPrefix(keyPrefix: string): void {
    for (const key of Array.from(this.memory.keys())) {
      if (key.startsWith(keyPrefix)) {
        this.memory.delete(key);
      }
    }
    if (typeof window !== 'undefined') {
      try {
        const fullPrefix = `${this.prefix}${keyPrefix}`;
        const keysToRemove: string[] = [];
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const k = window.localStorage.key(i);
          if (k && k.startsWith(fullPrefix)) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach((k) => window.localStorage.removeItem(k));
      } catch {
        // Ignore storage restrictions.
      }
    }
  }

  clear(): void {
    this.memory.clear();
    if (typeof window !== 'undefined') {
      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const k = window.localStorage.key(i);
          if (k && k.startsWith(this.prefix)) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach((k) => window.localStorage.removeItem(k));
      } catch {
        // Ignore storage restrictions.
      }
    }
  }
}

export const storefrontCache = new SWRStorefrontCache({
  prefix: 'tp_swr_v1_',
  freshTtlMs: 60_000,
  staleTtlMs: 300_000,
});

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;

  constructor(options: {
    maxRequests: number;
    windowMs: number;
    maxKeys?: number;
  }) {
    this.maxRequests = Math.max(1, options.maxRequests);
    this.windowMs = Math.max(100, options.windowMs);
    this.maxKeys = Math.max(100, options.maxKeys ?? 10_000);
  }

  consume(
    key: string,
    now = Date.now(),
  ): { allowed: boolean; remaining: number; retryAfterMs: number } {
    const cutoff = now - this.windowMs;
    const prev = this.hits.get(key) ?? [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= this.maxRequests) {
      const oldest = active[0] ?? now;
      const retryAfterMs = Math.max(50, oldest + this.windowMs - now);
      this.hits.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs,
      };
    }

    active.push(now);
    this.hits.set(key, active);

    if (this.hits.size > this.maxKeys) {
      this.prune(now);
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterMs: 0,
    };
  }

  prune(now = Date.now()): void {
    const cutoff = now - this.windowMs;
    for (const [key, timestamps] of this.hits.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        this.hits.delete(key);
      } else {
        this.hits.set(key, active);
      }
    }
  }

  clear(): void {
    this.hits.clear();
  }
}
