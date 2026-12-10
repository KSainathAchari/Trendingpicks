import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  addCustomerWishlistItem,
  clearCustomerWishlistInSupabase,
  fetchCustomerWishlistIds,
  isValidUuid,
  mergeCustomerWishlistItems,
  removeCustomerWishlistItem,
  subscribeToCustomerWishlist,
  WishlistSchemaMissingError,
} from '../services/customerService';
import { SlidingWindowRateLimiter } from '../utils/requestResilience';
import { useCatalog } from './CatalogContext';

export const WISHLIST_STORAGE_KEY = 'trending_picks_wishlist_v1';
const WISHLIST_BROADCAST_CHANNEL = 'trending_picks_wishlist_sync';
const FOCUS_SYNC_THROTTLE_MS = 30_000;
const wishlistBurstLimiter = new SlidingWindowRateLimiter({
  maxRequests: 25,
  windowMs: 10_000,
});

interface WishlistContextValue {
  wishlistIds: string[];
  isWishlisted: (productId: string) => boolean;
  toggleWishlist: (productId: string) => void;
  removeFromWishlist: (productId: string) => void;
  clearWishlist: () => void;
  isLoadingWishlist: boolean;
  wishlistError: string | null;
  clearWishlistError: () => void;
  isDrawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
}

const WishlistContext = createContext<WishlistContextValue | undefined>(undefined);

function deduplicateIds(ids: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const rawId of ids) {
    if (typeof rawId !== 'string') continue;
    const trimmed = rawId.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function loadGuestWishlistIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(WISHLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? deduplicateIds(parsed) : [];
  } catch {
    return [];
  }
}

function saveGuestWishlistIds(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function clearGuestWishlistStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(WISHLIST_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function WishlistProvider({ children }: { children: ReactNode }) {
  const { dataMode, authUser, isCheckingAdmin } = useCatalog();
  const authenticatedUserId =
    dataMode === 'supabase' && authUser?.id ? authUser.id : null;

  const [wishlistIds, setWishlistIds] = useState<string[]>(() =>
    loadGuestWishlistIds(),
  );
  const [isLoadingWishlist, setIsLoadingWishlist] = useState<boolean>(
    () => dataMode === 'supabase' && isCheckingAdmin,
  );
  const [wishlistError, setWishlistError] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const wishlistIdsRef = useRef<string[]>(wishlistIds);
  const previousUserIdRef = useRef<string | null>(authenticatedUserId);
  const syncGenerationRef = useRef<number>(0);
  const lastFocusSyncAtRef = useRef<number>(0);
  const authenticatedUserIdRef = useRef<string | null>(authenticatedUserId);
  authenticatedUserIdRef.current = authenticatedUserId;

  const commitWishlistIds = useCallback((nextIds: string[]) => {
    const deduped = deduplicateIds(nextIds);
    wishlistIdsRef.current = deduped;
    setWishlistIds(deduped);
    return deduped;
  }, []);

  const broadcastWishlistSync = useCallback((userId: string) => {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      const bc = new BroadcastChannel(WISHLIST_BROADCAST_CHANNEL);
      bc.postMessage({ userId, updatedAt: Date.now() });
      bc.close();
    } catch {
      // Ignore BroadcastChannel errors in restricted browsers
    }
  }, []);

  const refreshSignedInWishlist = useCallback(
    async (userId: string) => {
      const requestGeneration = ++syncGenerationRef.current;
      try {
        const remoteIds = await fetchCustomerWishlistIds(userId);
        if (
          syncGenerationRef.current !== requestGeneration ||
          authenticatedUserIdRef.current !== userId
        ) {
          return;
        }
        commitWishlistIds(remoteIds);
        setWishlistError(null);
      } catch (err) {
        if (
          syncGenerationRef.current !== requestGeneration ||
          authenticatedUserIdRef.current !== userId
        ) {
          return;
        }
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to load your saved wishlist from the server.';
        setWishlistError(message);
      }
    },
    [commitWishlistIds],
  );

  // Synchronize wishlist with Supabase customer_wishlists for signed-in users:
  // - Never delete DB rows on sign-out (only clear in-memory state)
  // - On sign-in, merge guest localStorage UUID items without overwriting saved DB items,
  //   then clear temporary guest localStorage so another user on the same browser stays isolated
  // - Keep User A, User B, and Guest states completely separated
  useEffect(() => {
    let active = true;

    if (!authenticatedUserId) {
      if (isCheckingAdmin && dataMode === 'supabase') {
        setIsLoadingWishlist(true);
        return () => {
          active = false;
        };
      }

      if (previousUserIdRef.current !== null) {
        // Signed out: clear in-memory user wishlist without touching DB rows
        syncGenerationRef.current += 1;
        commitWishlistIds(loadGuestWishlistIds());
      } else {
        commitWishlistIds(loadGuestWishlistIds());
      }
      previousUserIdRef.current = null;
      setIsLoadingWishlist(false);
      setWishlistError(null);
      return () => {
        active = false;
      };
    }

    const requestGeneration = ++syncGenerationRef.current;
    const guestIds = loadGuestWishlistIds();
    const guestUuidIds = guestIds.filter(isValidUuid);

    // Clear in-memory state before loading to avoid cross-account leakage
    previousUserIdRef.current = authenticatedUserId;
    commitWishlistIds([]);
    setIsLoadingWishlist(true);
    setWishlistError(null);

    const syncPromise =
      guestUuidIds.length > 0
        ? mergeCustomerWishlistItems(authenticatedUserId, guestUuidIds)
        : fetchCustomerWishlistIds(authenticatedUserId);

    void syncPromise
      .then((remoteIds) => {
        if (
          !active ||
          syncGenerationRef.current !== requestGeneration ||
          authenticatedUserIdRef.current !== authenticatedUserId
        ) {
          return;
        }
        commitWishlistIds(remoteIds);
        clearGuestWishlistStorage();
        setWishlistError(null);
      })
      .catch((err) => {
        if (
          !active ||
          syncGenerationRef.current !== requestGeneration ||
          authenticatedUserIdRef.current !== authenticatedUserId
        ) {
          return;
        }
        if (err instanceof WishlistSchemaMissingError && guestIds.length > 0) {
          commitWishlistIds(guestIds);
        } else {
          commitWishlistIds([]);
        }
        setWishlistError(
          err instanceof Error
            ? err.message
            : 'Unable to sync your saved wishlist right now.',
        );
      })
      .finally(() => {
        if (
          active &&
          syncGenerationRef.current === requestGeneration &&
          authenticatedUserIdRef.current === authenticatedUserId
        ) {
          setIsLoadingWishlist(false);
        }
      });

    return () => {
      active = false;
    };
  }, [authenticatedUserId, commitWishlistIds, dataMode, isCheckingAdmin]);

  // Cross-tab BroadcastChannel + focus refresh + on-demand Realtime while drawer is open
  // (avoids 1000+ idle persistent WebSockets across concurrent storefront shoppers).
  useEffect(() => {
    if (!authenticatedUserId || !isSupabaseConfigured() || !supabase) {
      return;
    }

    const unsubscribe = isDrawerOpen
      ? subscribeToCustomerWishlist(supabase, authenticatedUserId, () => {
          void refreshSignedInWishlist(authenticatedUserId);
        })
      : () => undefined;

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(WISHLIST_BROADCAST_CHANNEL);
        channel.onmessage = (ev) => {
          if (ev?.data?.userId === authenticatedUserId) {
            void refreshSignedInWishlist(authenticatedUserId);
          }
        };
      } catch {
        channel = null;
      }
    }

    const handleVisibilityOrFocus = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      const now = Date.now();
      if (now - lastFocusSyncAtRef.current < FOCUS_SYNC_THROTTLE_MS) {
        return;
      }
      lastFocusSyncAtRef.current = now;
      void refreshSignedInWishlist(authenticatedUserId);
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      unsubscribe();
      channel?.close();
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [authenticatedUserId, isDrawerOpen, refreshSignedInWishlist]);

  // Persist temporary guest wishlist only when browsing signed out (never overwrite during auth boot)
  useEffect(() => {
    if (authenticatedUserId || (dataMode === 'supabase' && isCheckingAdmin)) {
      return;
    }
    saveGuestWishlistIds(wishlistIds);
  }, [authenticatedUserId, dataMode, isCheckingAdmin, wishlistIds]);

  const isWishlisted = useCallback(
    (productId: string) => wishlistIds.includes(productId),
    [wishlistIds],
  );

  const toggleWishlist = useCallback(
    (productId: string) => {
      const userId = authenticatedUserIdRef.current;
      if (userId) {
        const rateCheck = wishlistBurstLimiter.consume(userId);
        if (!rateCheck.allowed) {
          setWishlistError(
            'Too many wishlist updates at once. Please wait a few seconds and try again.',
          );
          return;
        }
      }

      const current = wishlistIdsRef.current;
      const currentlySaved = current.includes(productId);
      const next = currentlySaved
        ? current.filter((id) => id !== productId)
        : [productId, ...current.filter((id) => id !== productId)];

      syncGenerationRef.current += 1;
      commitWishlistIds(next);

      if (userId) {
        setWishlistError(null);
        const op = currentlySaved
          ? removeCustomerWishlistItem(userId, productId)
          : addCustomerWishlistItem(userId, productId);

        void op
          .then(() => {
            broadcastWishlistSync(userId);
          })
          .catch((err) => {
            if (authenticatedUserIdRef.current !== userId) return;
            const message =
              err instanceof Error
                ? err.message
                : 'Unable to save wishlist change.';
            setWishlistError(message);

            if (!(err instanceof WishlistSchemaMissingError)) {
              void refreshSignedInWishlist(userId);
            }
          });
      }
    },
    [broadcastWishlistSync, commitWishlistIds, refreshSignedInWishlist],
  );

  const removeFromWishlist = useCallback(
    (productId: string) => {
      const current = wishlistIdsRef.current;
      const next = current.filter((id) => id !== productId);
      syncGenerationRef.current += 1;
      commitWishlistIds(next);

      const userId = authenticatedUserIdRef.current;
      if (userId) {
        setWishlistError(null);
        void removeCustomerWishlistItem(userId, productId)
          .then(() => {
            broadcastWishlistSync(userId);
          })
          .catch((err) => {
            if (authenticatedUserIdRef.current !== userId) return;
            const message =
              err instanceof Error
                ? err.message
                : 'Unable to remove wishlist item.';
            setWishlistError(message);
            if (!(err instanceof WishlistSchemaMissingError)) {
              void refreshSignedInWishlist(userId);
            }
          });
      }
    },
    [broadcastWishlistSync, commitWishlistIds, refreshSignedInWishlist],
  );

  const clearWishlist = useCallback(() => {
    syncGenerationRef.current += 1;
    commitWishlistIds([]);

    const userId = authenticatedUserIdRef.current;
    if (userId) {
      setWishlistError(null);
      void clearCustomerWishlistInSupabase(userId)
        .then(() => {
          broadcastWishlistSync(userId);
        })
        .catch((err) => {
          if (authenticatedUserIdRef.current !== userId) return;
          const message =
            err instanceof Error
              ? err.message
              : 'Unable to clear saved wishlist.';
          setWishlistError(message);
          if (!(err instanceof WishlistSchemaMissingError)) {
            void refreshSignedInWishlist(userId);
          }
        });
    }
  }, [broadcastWishlistSync, commitWishlistIds, refreshSignedInWishlist]);

  const clearWishlistError = useCallback(() => setWishlistError(null), []);
  const openDrawer = useCallback(() => setIsDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setIsDrawerOpen(false), []);

  const value = useMemo(
    () => ({
      wishlistIds,
      isWishlisted,
      toggleWishlist,
      removeFromWishlist,
      clearWishlist,
      isLoadingWishlist,
      wishlistError,
      clearWishlistError,
      isDrawerOpen,
      openDrawer,
      closeDrawer,
    }),
    [
      wishlistIds,
      isWishlisted,
      toggleWishlist,
      removeFromWishlist,
      clearWishlist,
      isLoadingWishlist,
      wishlistError,
      clearWishlistError,
      isDrawerOpen,
      openDrawer,
      closeDrawer,
    ],
  );

  return (
    <WishlistContext.Provider value={value}>
      {children}
    </WishlistContext.Provider>
  );
}

export function useWishlist(): WishlistContextValue {
  const ctx = useContext(WishlistContext);
  if (!ctx) {
    throw new Error('useWishlist must be used inside WishlistProvider');
  }
  return ctx;
}
