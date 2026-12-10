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
import {
  resolveBundledCategoryAssets,
  resolveBundledProductAssets,
} from '../data/bundledSampleImages';
import { SAMPLE_CATEGORIES, SAMPLE_PRODUCTS } from '../data/sampleCatalog';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  fetchAdminActivityLogs,
  insertAdminActivityLog,
} from '../services/activityLogService';
import type { User } from '@supabase/supabase-js';
import {
  approveAdminRequestAsOwner,
  fetchAllAdminRequestsForOwner,
  fetchMyAdminRequests,
  fetchTeamDirectory,
  getCurrentAdminSession,
  getCurrentAuthSession,
  markAdminRequestNotificationRead,
  onAdminAuthStateChange,
  promoteUserToAdminAsOwner,
  rejectAdminRequestAsOwner,
  revokeAdminAccessAsOwner,
  submitAdminAccessRequest,
} from '../services/adminAuthService';
import {
  fetchLiveClickAnalyticsFromSupabase,
  recordAffiliateClick,
  sanitizeClickSource,
  subscribeToLiveAnalytics,
  summarizeClickEvents,
} from '../services/analyticsService';
import {
  createCategoryInSupabase,
  deleteCategoryInSupabase,
  fetchActiveCategories,
  fetchAllCategoriesForAdmin,
  updateCategoryInSupabase,
} from '../services/categoryService';
import {
  bulkUpdateProductsInSupabase,
  bulkUpsertProductsInSupabase,
  createProductInSupabase,
  deleteProductInSupabase,
  fetchAdminProductsAndCounts,
  fetchLatestHeroCarouselProducts,
  fetchPublicCategoryProductCounts,
  fetchStorefrontShowcaseProducts,
  updateProductInSupabase,
  type BulkImportItemPayload,
  type BulkUpdateAction,
  type BulkUpsertResult,
} from '../services/productService';
import {
  isMissingSupabaseSchemaError,
  isSupabasePermissionError,
} from '../services/supabaseErrors';
import { notifySubscribersOnProductUpdate } from '../services/subscriptionService';
import type {
  AdminAccessRequest,
  AdminActivityEntry,
  AdminProfile,
  AdminRole,
  AffiliateOrderRecord,
  Category,
  ClickAnalyticsEvent,
  ClickAnalyticsSummary,
  CsvImportParseResult,
  DataMode,
  DemoAdminAccount,
  LiveClickSummaryCounts,
  LiveProductCounts,
  Product,
  RegisteredUserProfile,
  VerifiedManualReportEntry,
} from '../types/catalog';
import {
  createInitialDemoAffiliateOrders,
  parseAffiliateOrdersCsv,
  validateManualVerifiedReportInput,
  type ManualVerifiedReportInput,
} from '../utils/affiliateSalesAnalytics';
import { getHeroCarouselProducts } from '../utils/catalog';
import { mergeDeduplicatedClickEvents } from '../utils/clickAnalytics';
import {
  isValidJsonCatalogPayload,
  shouldServeBundledPreviewCatalog,
} from '../utils/previewCatalogFallback';
import { normalizeProductImages } from '../utils/productImages';
import { storefrontCache } from '../utils/requestResilience';

const CATALOG_BROADCAST_CHANNEL = 'trending_picks_catalog_v1';

export interface ProductMutationInput {
  name: string;
  slug?: string;
  description: string;
  price: number;
  originalPrice?: number;
  images: string[];
  categoryId: string;
  affiliateUrl: string;
  highlights: string[];
  featured?: boolean;
  active?: boolean;
}

export interface CategoryMutationInput {
  name: string;
  slug?: string;
  description: string;
  imageUrl?: string;
  active?: boolean;
}

interface CatalogContextValue {
  dataMode: DataMode;
  supabaseSchemaMissing: boolean;
  /** Public storefront active products (never includes private Admin metadata). */
  products: Product[];
  /** Active categories (used by storefront navigation, tiles, and footer). */
  categories: Category[];
  /** Active public product counts keyed by categoryId across the entire DB. */
  categoryProductCounts: Record<string, number>;
  /** All non-deleted categories (active + disabled) for Admin Dashboard. */
  allCategories: Category[];
  /** Strictly workspace-scoped products for the signed-in Admin (or Owner filtered workspace). */
  adminProducts: Product[];
  /** Workspace-scoped categories for Admin Dashboard. */
  adminAllCategories: Category[];
  /** Owner-only list of Admin/Owner workspace accounts for filtering and creator attribution. */
  ownerWorkspaceAdmins: RegisteredUserProfile[];
  /** Selected Admin userId filter when Owner views workspaces ('all' = all workspaces). */
  ownerSelectedAdminId: string;
  setOwnerSelectedAdminId: (adminUserId: string) => void;
  isLoadingCatalog: boolean;
  catalogError: string | null;
  authUser: User | null;
  adminProfile: AdminProfile | null;
  isOwner: boolean;
  isAdminAuthenticated: boolean;
  isCheckingAdmin: boolean;
  sessionGalleryOverrides: Record<string, string[]>;

  // Product actions (Supabase-backed when authenticated, session state in preview)
  addProductInState: (input: ProductMutationInput) => Promise<Product>;
  updateProductInState: (
    productId: string,
    patch: Partial<ProductMutationInput>,
  ) => Promise<void>;
  deleteProductInState: (productId: string) => Promise<void>;
  bulkImportProductsInState: (
    items: ReadonlyArray<BulkImportItemPayload>,
    mode: 'create_or_skip' | 'upsert_existing',
    onProgress?: (completed: number, total: number) => void,
  ) => Promise<BulkUpsertResult>;
  bulkUpdateProductsInState: (
    productIds: ReadonlyArray<string>,
    action: BulkUpdateAction,
    categoryId?: string | null,
  ) => Promise<{ updatedCount: number }>;
  invalidatePublicCatalogCache: () => void;
  saveProductImagesLocally: (productId: string, images: string[]) => void;
  updateProductLocally: (productId: string, patch: Partial<Product>) => void;
  addPrototypeProductLocally: (input: ProductMutationInput) => Product;

  // Category actions
  addCategoryInState: (input: CategoryMutationInput) => Promise<Category>;
  updateCategoryInState: (
    categoryId: string,
    patch: Partial<CategoryMutationInput>,
  ) => Promise<void>;
  removeCategoryInState: (categoryId: string) => Promise<{
    ok: boolean;
    reason?: string;
  }>;

  // Homepage carousel manager state (public storefront + workspace-scoped admin manager)
  heroCarouselSlides: Array<{ product: Product; enabled: boolean }>;
  heroCarouselProducts: Product[];
  adminHeroCarouselSlides: Array<{ product: Product; enabled: boolean }>;
  adminHeroCarouselProducts: Product[];
  setProductInCarousel: (productId: string, selected: boolean) => void;
  toggleCarouselSlideEnabled: (productId: string) => void;
  reorderCarouselSlides: (fromIndex: number, toIndex: number) => void;
  resetCarouselToDefault: () => void;

  // Affiliate click analytics & frontend sales report orders
  clickEvents: ClickAnalyticsEvent[];
  analyticsSummary: ClickAnalyticsSummary;
  adminClickEvents: ClickAnalyticsEvent[];
  adminAnalyticsSummary: ClickAnalyticsSummary;
  liveProductCounts: LiveProductCounts | null;
  liveClickCounts: LiveClickSummaryCounts | null;
  analyticsLastUpdatedAt: string | null;
  isRefreshingAnalytics: boolean;
  recordSessionAffiliateClick: (productId: string, source?: string) => void;
  affiliateOrders: AffiliateOrderRecord[];
  importAffiliateOrdersCsv: (csvText: string) => CsvImportParseResult;
  clearDemoAffiliateOrders: () => void;
  resetDemoAffiliateOrders: () => void;
  verifiedManualReports: VerifiedManualReportEntry[];
  addVerifiedManualReport: (
    input: ManualVerifiedReportInput,
  ) => { ok: boolean; reason?: string };
  clearVerifiedReports: () => void;

  // Admin users, owner-controlled approvals & activity log
  myAdminRequests: AdminAccessRequest[];
  unreadRequestNotifications: AdminAccessRequest[];
  ownerAdminRequests: AdminAccessRequest[];
  refreshMyAdminRequests: () => Promise<void>;
  refreshOwnerAdminRequests: () => Promise<void>;
  submitMyAdminRequest: (requestNote: string) => Promise<void>;
  dismissRequestNotification: (requestId: string) => Promise<void>;
  approveAdminRequest: (requestId: string, decisionNote?: string) => Promise<void>;
  rejectAdminRequest: (requestId: string, decisionNote?: string) => Promise<void>;
  promoteUserToAdmin: (targetUserId: string, note?: string) => Promise<void>;
  revokeAdminAccess: (targetUserId: string, note?: string) => Promise<void>;
  demoAdminUsers: DemoAdminAccount[];
  demoPreviewRole: AdminRole;
  setDemoPreviewRole: (role: AdminRole) => void;
  inviteDemoAdmin: (input: {
    fullName: string;
    email: string;
    role: AdminRole;
  }) => { ok: boolean; reason?: string };
  updateDemoAdminRole: (
    adminId: string,
    nextRole: AdminRole,
  ) => { ok: boolean; reason?: string };
  activityLog: AdminActivityEntry[];
  recordAdminActivity: (entry: {
    action: string;
    targetType: AdminActivityEntry['targetType'];
    targetId?: string;
    targetName: string;
    details?: string;
  }) => Promise<void>;
  refreshAdminActivityLogs: () => Promise<void>;

  refreshCatalog: () => Promise<void>;
  refreshAdminData: () => Promise<void>;
  refreshAdminSession: (options?: { silent?: boolean }) => Promise<void>;
}

const CatalogContext = createContext<CatalogContextValue | undefined>(undefined);

async function safeJson<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function hydrateProductImages(product: Product): Product {
  const bundled = resolveBundledProductAssets(product);
  const images = normalizeProductImages(bundled.image, bundled.images);
  return {
    ...bundled,
    image: images[0] ?? '',
    images,
  };
}

function buildPreviewFallbackProducts(): Product[] {
  return SAMPLE_PRODUCTS.map(hydrateProductImages);
}

function buildPreviewFallbackCategories(): Category[] {
  return SAMPLE_CATEGORIES.map(resolveBundledCategoryAssets);
}

function buildSafeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function isoDaysAgo(days: number, hourOffset = 11): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  date.setUTCHours(hourOffset, 20, 0, 0);
  return date.toISOString();
}

const INITIAL_DEMO_ADMINS: DemoAdminAccount[] = [
  {
    id: 'demo-admin-owner',
    fullName: 'Website Owner (Preview)',
    email: 'owner.preview@trendingpicks.demo',
    role: 'owner',
    status: 'Owner · Permanent Full Access & Approvals',
    lastActive: 'Active in current preview session',
    isCurrentSession: true,
  },
  {
    id: 'demo-user-1',
    fullName: 'Aarav Mehta (Customer)',
    email: 'aarav.customer@trendingpicks.demo',
    role: 'user',
    status: 'User · Storefront Only',
    lastActive: 'Registered customer',
  },
  {
    id: 'demo-user-2',
    fullName: 'Priya Nair (Customer)',
    email: 'priya.customer@trendingpicks.demo',
    role: 'user',
    status: 'User · Storefront Only',
    lastActive: 'Registered customer',
  },
];

const INITIAL_ACTIVITY_LOG: AdminActivityEntry[] = [
  {
    id: 'act-init-1',
    actorName: 'Website Owner (Preview)',
    actorEmail: 'owner.preview@trendingpicks.demo',
    actorRole: 'owner',
    action: 'Configured multi-image gallery',
    targetType: 'product',
    targetName: 'Ochre & Ivory Handloom Cotton Kurti (4 photos)',
    timestamp: isoDaysAgo(0, 8),
  },
  {
    id: 'act-init-2',
    actorName: 'Website Owner (Preview)',
    actorEmail: 'owner.preview@trendingpicks.demo',
    actorRole: 'owner',
    action: 'Updated category metadata',
    targetType: 'category',
    targetName: 'Home & Living',
    timestamp: isoDaysAgo(1, 15),
  },
];

export function CatalogProvider({ children }: { children: ReactNode }) {
  const dataMode: DataMode = isSupabaseConfigured() ? 'supabase' : 'preview';

  const initialSwrEntry =
    dataMode === 'supabase'
      ? storefrontCache.get<{
          categories: Category[];
          products: Product[];
          categoryProductCounts?: Record<string, number>;
        }>('public_catalog')
      : null;

  const initialHeroSwrEntry =
    dataMode === 'supabase'
      ? storefrontCache.get<Product[]>('public_hero_carousel')
      : null;

  const [supabaseSchemaMissing, setSupabaseSchemaMissing] = useState(false);
  const [baseProducts, setBaseProducts] = useState<Product[]>(() =>
    dataMode === 'supabase'
      ? (initialSwrEntry?.data.products ?? []).map(hydrateProductImages)
      : buildPreviewFallbackProducts(),
  );
  const [liveHeroProducts, setLiveHeroProducts] = useState<Product[] | null>(() =>
    dataMode === 'supabase' && Array.isArray(initialHeroSwrEntry?.data)
      ? getHeroCarouselProducts(
          initialHeroSwrEntry.data.map(hydrateProductImages),
          5,
        )
      : null,
  );
  const [baseCategories, setBaseCategories] = useState<Category[]>(() =>
    dataMode === 'supabase'
      ? (initialSwrEntry?.data.categories ?? []).map(resolveBundledCategoryAssets)
      : buildPreviewFallbackCategories(),
  );
  const [categoryProductCounts, setCategoryProductCounts] = useState<
    Record<string, number>
  >(() =>
    dataMode === 'supabase'
      ? (initialSwrEntry?.data.categoryProductCounts ?? {})
      : {},
  );
  // Isolated Admin workspace collections (strictly scoped in Supabase mode)
  const [adminBaseProducts, setAdminBaseProducts] = useState<Product[]>([]);
  const [adminBaseCategories, setAdminBaseCategories] = useState<Category[]>([]);
  const [adminRawClickEvents, setAdminRawClickEvents] = useState<
    ClickAnalyticsEvent[]
  >([]);
  const [ownerWorkspaceAdmins, setOwnerWorkspaceAdmins] = useState<
    RegisteredUserProfile[]
  >([]);
  const [ownerSelectedAdminId, setOwnerSelectedAdminId] =
    useState<string>('all');
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(
    dataMode === 'supabase' && !initialSwrEntry,
  );
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Frontend-only product state
  const [sessionGalleryOverrides, setSessionGalleryOverrides] = useState<
    Record<string, string[]>
  >({});
  const [sessionProductEdits, setSessionProductEdits] = useState<
    Record<string, Partial<Product>>
  >({});
  const [sessionAddedProducts, setSessionAddedProducts] = useState<Product[]>([]);
  const [sessionDeletedProductIds, setSessionDeletedProductIds] = useState<
    string[]
  >([]);

  // Frontend-only category state
  const [sessionAddedCategories, setSessionAddedCategories] = useState<Category[]>(
    [],
  );
  const [sessionCategoryEdits, setSessionCategoryEdits] = useState<
    Record<string, Partial<Category>>
  >({});
  const [sessionDeletedCategoryIds, setSessionDeletedCategoryIds] = useState<
    string[]
  >([]);

  // Tracked outbound click analytics state
  const [sessionClickEvents, setSessionClickEvents] = useState<
    ClickAnalyticsEvent[]
  >([]);

  // Frontend-only attributed affiliate order records (sample demo + imported CSV reports)
  const [affiliateOrders, setAffiliateOrders] = useState<
    AffiliateOrderRecord[]
  >(() => createInitialDemoAffiliateOrders());

  // Frontend-only manually entered verified report totals (never mixed with demo_sample)
  const [verifiedManualReports, setVerifiedManualReports] = useState<
    VerifiedManualReportEntry[]
  >([]);

  // Admin users & activity log
  const [demoPreviewRole, setDemoPreviewRole] = useState<AdminRole>('owner');
  const [demoAdminUsers] = useState<DemoAdminAccount[]>(INITIAL_DEMO_ADMINS);
  const [activityLog, setActivityLog] = useState<AdminActivityEntry[]>(() =>
    dataMode === 'supabase' ? [] : INITIAL_ACTIVITY_LOG,
  );

  // Real Supabase auth, Owner-controlled approvals & live metrics state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(null);
  const [myAdminRequests, setMyAdminRequests] = useState<AdminAccessRequest[]>([]);
  const [ownerAdminRequests, setOwnerAdminRequests] = useState<AdminAccessRequest[]>([]);
  const [isCheckingAdmin, setIsCheckingAdmin] = useState(dataMode === 'supabase');
  const [liveProductCounts, setLiveProductCounts] =
    useState<LiveProductCounts | null>(null);
  const [liveClickCounts, setLiveClickCounts] =
    useState<LiveClickSummaryCounts | null>(null);
  const [analyticsLastUpdatedAt, setAnalyticsLastUpdatedAt] = useState<
    string | null
  >(null);
  const [isRefreshingAnalytics, setIsRefreshingAnalytics] = useState(false);

  const isOwner = adminProfile?.role === 'owner';
  const lastSessionUserIdRef = useRef<string | null>(null);
  const adminProfileRef = useRef<AdminProfile | null>(null);
  adminProfileRef.current = adminProfile;
  const hasVerifiedInitialSessionRef = useRef(false);
  const refreshSessionPromiseRef = useRef<Promise<void> | null>(null);
  const lastFocusRecheckAtRef = useRef(0);
  const lastFocusDataRefreshAtRef = useRef(0);
  const adminProductsRef = useRef<Product[]>([]);

  const invalidatePublicCatalogCache = useCallback(
    (options?: { broadcast?: boolean }) => {
      storefrontCache.delete('public_catalog');
      storefrontCache.delete('public_hero_carousel');
      storefrontCache.deleteByPrefix('catalog:');
      if (
        options?.broadcast !== false &&
        typeof window !== 'undefined' &&
        'BroadcastChannel' in window
      ) {
        try {
          const bc = new BroadcastChannel(CATALOG_BROADCAST_CHANNEL);
          bc.postMessage({ type: 'catalog_updated', ts: Date.now() });
          bc.close();
        } catch {
          // Ignore BroadcastChannel unavailability in restricted frames
        }
      }
    },
    [],
  );

  const unreadRequestNotifications = useMemo(
    () =>
      myAdminRequests.filter(
        (req) => req.status !== 'pending' && !req.notificationRead,
      ),
    [myAdminRequests],
  );

  const logAdminActivity = useCallback(
    async (
      entry: Omit<
        AdminActivityEntry,
        'id' | 'actorName' | 'actorEmail' | 'actorRole' | 'timestamp'
      >,
    ) => {
      const actorName = adminProfile?.fullName ?? 'Website Owner (Preview)';
      const actorEmail =
        adminProfile?.email ?? 'owner.preview@trendingpicks.demo';
      const actorRole: AdminRole = adminProfile?.role ?? demoPreviewRole;

      const optimisticId = `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const localEntry: AdminActivityEntry = {
        id: optimisticId,
        actorUserId: adminProfile?.userId,
        actorName,
        actorEmail,
        actorRole,
        timestamp: new Date().toISOString(),
        ...entry,
      };

      setActivityLog((prev) => [localEntry, ...prev].slice(0, 60));

      if (dataMode === 'supabase' && adminProfile) {
        try {
          const persisted = await insertAdminActivityLog({
            action: entry.action,
            targetType: entry.targetType,
            targetId: entry.targetId,
            targetName: entry.targetName,
            details: entry.details,
            actorName,
            actorEmail,
            actorRole,
          });
          if (persisted) {
            setActivityLog((prev) =>
              prev.map((item) => (item.id === optimisticId ? persisted : item)),
            );
          }
        } catch {
          // Keep optimistic UI log entry if activity log insert encounters transient failure
        }
      }
    },
    [adminProfile, dataMode, demoPreviewRole],
  );

  const allCategories = useMemo(() => {
    const deletedSet = new Set(sessionDeletedCategoryIds);
    const mergedBase = baseCategories
      .filter((c) => !deletedSet.has(c.id))
      .map((c) => ({
        ...c,
        active: c.active !== false,
        ...sessionCategoryEdits[c.id],
      }));
    const mergedAdded = sessionAddedCategories
      .filter((c) => !deletedSet.has(c.id))
      .map((c) => ({
        ...c,
        active: c.active !== false,
        ...sessionCategoryEdits[c.id],
      }));
    return [...mergedBase, ...mergedAdded];
  }, [
    baseCategories,
    sessionAddedCategories,
    sessionCategoryEdits,
    sessionDeletedCategoryIds,
  ]);

  const categories = useMemo(
    () => allCategories.filter((c) => c.active !== false),
    [allCategories],
  );

  const categoryNameMap = useMemo(
    () => new Map(allCategories.map((c) => [c.id, c.name])),
    [allCategories],
  );

  const products = useMemo(() => {
    const deletedSet = new Set(sessionDeletedProductIds);

    const applyOverrides = (product: Product): Product => {
      const editPatch = sessionProductEdits[product.id];
      const overrideImages = sessionGalleryOverrides[product.id];
      const resolvedCategoryId = editPatch?.categoryId ?? product.categoryId;
      const resolvedCategoryName =
        categoryNameMap.get(resolvedCategoryId) ??
        editPatch?.category ??
        product.category;

      const combined: Product = {
        ...product,
        ...editPatch,
        categoryId: resolvedCategoryId,
        category: resolvedCategoryName,
        ...(overrideImages
          ? {
              image: overrideImages[0] ?? product.image,
              images: overrideImages,
            }
          : {}),
      };
      return hydrateProductImages(combined);
    };

    const mergedAdded = sessionAddedProducts
      .filter((p) => !deletedSet.has(p.id))
      .map(applyOverrides);

    const mergedBase = baseProducts
      .filter((p) => !deletedSet.has(p.id))
      .map(applyOverrides);

    return [...mergedAdded, ...mergedBase];
  }, [
    baseProducts,
    categoryNameMap,
    sessionAddedProducts,
    sessionDeletedProductIds,
    sessionGalleryOverrides,
    sessionProductEdits,
  ]);

  const adminAllCategories = useMemo(() => {
    if (dataMode === 'supabase' && adminProfile) {
      return adminBaseCategories.map((c) => ({
        ...c,
        active: c.active !== false,
      }));
    }
    return allCategories;
  }, [adminBaseCategories, adminProfile, allCategories, dataMode]);

  const adminCategoryNameMap = useMemo(
    () => new Map(adminAllCategories.map((c) => [c.id, c.name])),
    [adminAllCategories],
  );

  const adminProducts = useMemo(() => {
    if (dataMode === 'supabase' && adminProfile) {
      return adminBaseProducts.map((p) =>
        hydrateProductImages({
          ...p,
          category: adminCategoryNameMap.get(p.categoryId) ?? p.category,
        }),
      );
    }
    return products;
  }, [
    adminBaseProducts,
    adminCategoryNameMap,
    adminProfile,
    dataMode,
    products,
  ]);
  adminProductsRef.current = adminProducts;

  const saveProductImagesLocally = useCallback(
    (productId: string, images: string[]) => {
      const normalized = normalizeProductImages(null, images);
      setSessionGalleryOverrides((prev) => ({
        ...prev,
        [productId]: normalized,
      }));
      setSessionAddedProducts((prev) =>
        prev.map((item) =>
          item.id === productId
            ? hydrateProductImages({
                ...item,
                image: normalized[0] ?? item.image,
                images: normalized,
              })
            : item,
        ),
      );
    },
    [],
  );

  const updateProductLocally = useCallback(
    (productId: string, patch: Partial<Product>) => {
      if (patch.images) {
        const normalized = normalizeProductImages(patch.image, patch.images);
        setSessionGalleryOverrides((prev) => ({
          ...prev,
          [productId]: normalized,
        }));
      }
      setSessionProductEdits((prev) => ({
        ...prev,
        [productId]: {
          ...prev[productId],
          ...patch,
          updatedAt: new Date().toISOString().slice(0, 10),
        },
      }));
      setSessionAddedProducts((prev) =>
        prev.map((item) =>
          item.id === productId
            ? hydrateProductImages({
                ...item,
                ...patch,
                updatedAt: new Date().toISOString().slice(0, 10),
              })
            : item,
        ),
      );
    },
    [],
  );

  const addPrototypeProductLocally = useCallback(
    (input: ProductMutationInput): Product => {
      const normalizedImages = normalizeProductImages(null, input.images);
      const baseSlug = buildSafeSlug(input.slug || input.name) || 'demo-product';
      const id = `tp-session-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const existingSlugs = new Set(products.map((p) => p.slug));
      const uniqueSlug = existingSlugs.has(baseSlug)
        ? `${baseSlug}-${String(Date.now()).slice(-4)}`
        : baseSlug;
      const nowIso = new Date().toISOString();
      const catName =
        categoryNameMap.get(input.categoryId) ?? 'Curated Pick';
      const affiliateUrl = input.affiliateUrl.trim();

      const created: Product = hydrateProductImages({
        id,
        slug: uniqueSlug,
        name: input.name.trim(),
        description: input.description.trim(),
        price: Math.round(input.price),
        originalPrice: input.originalPrice
          ? Math.round(input.originalPrice)
          : undefined,
        image: normalizedImages[0] ?? '',
        images: normalizedImages,
        imageAlt: input.name.trim(),
        categoryId: input.categoryId,
        category: catName,
        affiliateUrl,
        isSample: affiliateUrl.length === 0,
        active: input.active ?? true,
        featured: input.featured ?? true,
        rating: 4.6,
        reviewCount: 0,
        highlights: input.highlights.map((h) => h.trim()).filter(Boolean),
        createdAt: nowIso,
        updatedAt: nowIso.slice(0, 10),
      });

      setSessionAddedProducts((prev) => [created, ...prev]);
      void logAdminActivity({
        action: 'Added product (session preview)',
        targetType: 'product',
        targetName: `${created.name} (${created.images.length} ${created.images.length === 1 ? 'image' : 'images'})`,
      });
      return created;
    },
    [categoryNameMap, logAdminActivity, products],
  );

  const addProductInState = useCallback(
    async (input: ProductMutationInput): Promise<Product> => {
      const normalizedImages = normalizeProductImages(null, input.images);
      const baseSlug = buildSafeSlug(input.slug || input.name) || 'product';
      const existingSlugs = new Set(products.map((p) => p.slug));
      const uniqueSlug = existingSlugs.has(baseSlug)
        ? `${baseSlug}-${String(Date.now()).slice(-4)}`
        : baseSlug;

      if (dataMode === 'supabase' && adminProfile) {
        const createdRaw = await createProductInSupabase({
          name: input.name.trim(),
          slug: uniqueSlug,
          description: input.description.trim(),
          price: Math.round(input.price),
          originalPrice:
            input.originalPrice && input.originalPrice > 0
              ? Math.round(input.originalPrice)
              : undefined,
          images: normalizedImages,
          categoryId: input.categoryId,
          affiliateUrl: input.affiliateUrl.trim(),
          active: input.active ?? true,
          featured: input.featured ?? true,
          highlights: input.highlights.map((h) => h.trim()).filter(Boolean),
        });
        const created = hydrateProductImages(createdRaw);
        invalidatePublicCatalogCache();
        setAdminBaseProducts((prev) => [created, ...prev]);
        if (created.active) {
          setBaseProducts((prev) => [created, ...prev]);
          setLiveHeroProducts((prev) =>
            getHeroCarouselProducts(
              [created, ...(prev ?? [])].filter(
                (p, idx, arr) => arr.findIndex((x) => x.id === p.id) === idx,
              ),
              5,
            ),
          );
        }
        setLiveProductCounts((prev) =>
          prev
            ? {
                total: prev.total + 1,
                active: prev.active + (created.active ? 1 : 0),
                inactive: prev.inactive + (created.active ? 0 : 1),
              }
            : prev,
        );
        await logAdminActivity({
          action: 'Created product',
          targetType: 'product',
          targetId: created.id,
          targetName: `${created.name} (${created.images.length} ${created.images.length === 1 ? 'image' : 'images'})`,
        });
        if (created.active) {
          void getCurrentAdminSession().then(({ session }) => {
            if (session?.access_token) {
              void notifySubscribersOnProductUpdate({
                product: created,
                changeType: 'created',
                accessToken: session.access_token,
              });
            }
          });
        }
        return created;
      }

      const id = `tp-session-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const nowIso = new Date().toISOString();
      const catName =
        categoryNameMap.get(input.categoryId) ?? 'Curated Pick';
      const affiliateUrl = input.affiliateUrl.trim();

      const created: Product = hydrateProductImages({
        id,
        slug: uniqueSlug,
        name: input.name.trim(),
        description: input.description.trim(),
        price: Math.round(input.price),
        originalPrice: input.originalPrice
          ? Math.round(input.originalPrice)
          : undefined,
        image: normalizedImages[0] ?? '',
        images: normalizedImages,
        imageAlt: input.name.trim(),
        categoryId: input.categoryId,
        category: catName,
        affiliateUrl,
        isSample: affiliateUrl.length === 0,
        active: input.active ?? true,
        featured: input.featured ?? true,
        rating: 4.6,
        reviewCount: 0,
        highlights: input.highlights.map((h) => h.trim()).filter(Boolean),
        createdAt: nowIso,
        updatedAt: nowIso.slice(0, 10),
      });

      setSessionAddedProducts((prev) => [created, ...prev]);
      void logAdminActivity({
        action: 'Added product',
        targetType: 'product',
        targetName: `${created.name} (${created.images.length} ${created.images.length === 1 ? 'image' : 'images'})`,
      });
      return created;
    },
    [adminProfile, categoryNameMap, dataMode, logAdminActivity, products],
  );

  const updateProductInState = useCallback(
    async (productId: string, patch: Partial<ProductMutationInput>) => {
      const current =
        dataMode === 'supabase' && adminProfile
          ? adminProducts.find((p) => p.id === productId)
          : products.find((p) => p.id === productId);
      if (!current) {
        if (dataMode === 'supabase' && adminProfile) {
          throw new Error(
            'Access denied: you can only edit products inside your own workspace.',
          );
        }
        return;
      }

      const cleanName = patch.name !== undefined ? patch.name.trim() : current.name;
      const cleanSlug =
        patch.slug !== undefined
          ? buildSafeSlug(patch.slug) || current.slug
          : current.slug;
      const cleanDescription =
        patch.description !== undefined
          ? patch.description.trim()
          : current.description;
      const cleanPrice =
        patch.price !== undefined ? Math.round(patch.price) : current.price;
      const cleanOriginalPrice =
        'originalPrice' in patch
          ? patch.originalPrice && patch.originalPrice > 0
            ? Math.round(patch.originalPrice)
            : undefined
          : current.originalPrice;
      const cleanCategoryId = patch.categoryId ?? current.categoryId;
      const cleanAffiliateUrl =
        patch.affiliateUrl !== undefined
          ? patch.affiliateUrl.trim()
          : current.affiliateUrl;
      const cleanHighlights =
        patch.highlights !== undefined
          ? patch.highlights.map((h) => h.trim()).filter(Boolean)
          : current.highlights;
      const cleanFeatured = patch.featured ?? current.featured ?? true;
      const cleanActive = patch.active ?? current.active;
      const cleanImages =
        patch.images !== undefined
          ? normalizeProductImages(null, patch.images)
          : current.images;

      const isVisibilityOnly =
        patch.active !== undefined && Object.keys(patch).length === 1;
      const activityAction = isVisibilityOnly
        ? cleanActive
          ? 'Published product'
          : 'Unpublished product'
        : 'Updated product';

      if (dataMode === 'supabase' && adminProfile) {
        const updatedRaw = await updateProductInSupabase(
          productId,
          {
            name: cleanName,
            slug: cleanSlug,
            description: cleanDescription,
            price: cleanPrice,
            originalPrice: cleanOriginalPrice,
            images: cleanImages,
            categoryId: cleanCategoryId,
            affiliateUrl: cleanAffiliateUrl,
            active: cleanActive,
            featured: cleanFeatured,
            carouselEnabled: current.carouselEnabled,
            carouselOrder: current.carouselOrder,
            highlights: cleanHighlights,
          },
          {
            scopeUserId: adminProfile.userId,
            isOwner: adminProfile.role === 'owner',
          },
        );
        const updated = hydrateProductImages(updatedRaw);
        invalidatePublicCatalogCache();
        setAdminBaseProducts((prev) =>
          prev.map((p) => (p.id === productId ? updated : p)),
        );
        if (current.active !== updated.active) {
          setLiveProductCounts((prev) =>
            prev
              ? {
                  total: prev.total,
                  active: Math.max(0, prev.active + (updated.active ? 1 : -1)),
                  inactive: Math.max(0, prev.inactive + (updated.active ? -1 : 1)),
                }
              : prev,
          );
        }
        setBaseProducts((prev) => {
          const without = prev.filter((p) => p.id !== productId);
          return updated.active ? [updated, ...without] : without;
        });
        setLiveHeroProducts((prev) => {
          if (!prev) return prev;
          const without = prev.filter((p) => p.id !== productId);
          return getHeroCarouselProducts(
            updated.active ? [updated, ...without] : without,
            5,
          );
        });
        if (!updated.active && typeof window !== 'undefined') {
          void fetchLatestHeroCarouselProducts(5)
            .then((latest) => {
              const hydrated = latest.map(hydrateProductImages);
              storefrontCache.set('public_hero_carousel', latest);
              setLiveHeroProducts(getHeroCarouselProducts(hydrated, 5));
            })
            .catch(() => undefined);
        }
        await logAdminActivity({
          action: activityAction,
          targetType: 'product',
          targetId: productId,
          targetName:
            patch.images !== undefined
              ? `${cleanName} (${cleanImages.length} ${cleanImages.length === 1 ? 'image' : 'images'})`
              : cleanName,
        });
        if (updated.active) {
          void getCurrentAdminSession().then(({ session }) => {
            if (session?.access_token) {
              void notifySubscribersOnProductUpdate({
                product: updated,
                changeType: 'updated',
                accessToken: session.access_token,
              });
            }
          });
        }
        return;
      }

      const nextPatch: Partial<Product> = {
        name: cleanName,
        slug: cleanSlug,
        description: cleanDescription,
        price: cleanPrice,
        originalPrice: cleanOriginalPrice,
        categoryId: cleanCategoryId,
        category:
          categoryNameMap.get(cleanCategoryId) ?? current.category ?? 'Curated Pick',
        affiliateUrl: cleanAffiliateUrl,
        isSample: cleanAffiliateUrl.length === 0,
        highlights: cleanHighlights,
        featured: cleanFeatured,
        active: cleanActive,
        images: cleanImages,
        image: cleanImages[0] ?? '',
      };

      updateProductLocally(productId, nextPatch);
      void logAdminActivity({
        action: activityAction,
        targetType: 'product',
        targetName:
          patch.images !== undefined
            ? `${cleanName} (${cleanImages.length} ${cleanImages.length === 1 ? 'image' : 'images'})`
            : cleanName,
      });
    },
    [
      adminProducts,
      adminProfile,
      categoryNameMap,
      dataMode,
      logAdminActivity,
      products,
      updateProductLocally,
    ],
  );

  const deleteProductInState = useCallback(
    async (productId: string) => {
      const target =
        dataMode === 'supabase' && adminProfile
          ? adminProducts.find((p) => p.id === productId)
          : products.find((p) => p.id === productId);
      if (dataMode === 'supabase' && adminProfile) {
        if (!target) {
          throw new Error(
            'Access denied: you can only delete products inside your own workspace.',
          );
        }
        await deleteProductInSupabase(productId, {
          scopeUserId: adminProfile.userId,
          isOwner: adminProfile.role === 'owner',
        });
        invalidatePublicCatalogCache();
        setAdminBaseProducts((prev) => prev.filter((p) => p.id !== productId));
        setLiveProductCounts((prev) =>
          prev
            ? {
                total: Math.max(0, prev.total - 1),
                active: Math.max(0, prev.active - (target.active ? 1 : 0)),
                inactive: Math.max(0, prev.inactive - (target.active ? 0 : 1)),
              }
            : prev,
        );
        setBaseProducts((prev) => prev.filter((p) => p.id !== productId));
        setLiveHeroProducts((prev) =>
          prev ? prev.filter((p) => p.id !== productId) : prev,
        );
        void fetchLatestHeroCarouselProducts(5)
          .then((latest) => {
            const hydrated = latest.map(hydrateProductImages);
            storefrontCache.set('public_hero_carousel', latest);
            setLiveHeroProducts(getHeroCarouselProducts(hydrated, 5));
          })
          .catch(() => undefined);
        await logAdminActivity({
          action: 'Deleted product',
          targetType: 'product',
          targetId: productId,
          targetName: target.name,
        });
        return;
      }

      setSessionDeletedProductIds((prev) =>
        prev.includes(productId) ? prev : [...prev, productId],
      );
      if (target) {
        void logAdminActivity({
          action: 'Removed product (session)',
          targetType: 'product',
          targetName: target.name,
        });
      }
    },
    [adminProducts, adminProfile, dataMode, logAdminActivity, products],
  );

  const addCategoryInState = useCallback(
    async (input: CategoryMutationInput): Promise<Category> => {
      const slugPool =
        dataMode === 'supabase' && adminProfile ? adminAllCategories : allCategories;
      const baseSlug = buildSafeSlug(input.slug || input.name) || 'category';
      const existingSlugs = new Set(slugPool.map((c) => c.slug));
      const uniqueSlug = existingSlugs.has(baseSlug)
        ? `${baseSlug}-${String(Date.now()).slice(-4)}`
        : baseSlug;

      if (dataMode === 'supabase' && adminProfile) {
        const created = await createCategoryInSupabase({
          name: input.name.trim(),
          slug: uniqueSlug,
          description: input.description.trim(),
          imageUrl: input.imageUrl?.trim() || '',
          active: input.active ?? true,
        });
        invalidatePublicCatalogCache();
        setAdminBaseCategories((prev) => [...prev, created]);
        if (created.active !== false) {
          setBaseCategories((prev) => [...prev, created]);
        }
        await logAdminActivity({
          action: 'Created category',
          targetType: 'category',
          targetId: created.id,
          targetName: created.name,
        });
        return created;
      }

      const created: Category = {
        id: `cat-${uniqueSlug}`,
        slug: uniqueSlug,
        name: input.name.trim(),
        description: input.description.trim(),
        imageUrl: input.imageUrl?.trim() || '',
        active: input.active ?? true,
        createdAt: new Date().toISOString(),
      };
      setSessionAddedCategories((prev) => [...prev, created]);
      void logAdminActivity({
        action: 'Added category',
        targetType: 'category',
        targetName: created.name,
      });
      return created;
    },
    [adminAllCategories, adminProfile, allCategories, dataMode, logAdminActivity],
  );

  const updateCategoryInState = useCallback(
    async (categoryId: string, patch: Partial<CategoryMutationInput>) => {
      const sourceList =
        dataMode === 'supabase' && adminProfile ? adminAllCategories : allCategories;
      const existing = sourceList.find((c) => c.id === categoryId);
      if (!existing) return;

      const cleanName = patch.name !== undefined ? patch.name.trim() : existing.name;
      const cleanSlug =
        patch.slug !== undefined
          ? buildSafeSlug(patch.slug) || existing.slug
          : existing.slug;
      const cleanDescription =
        patch.description !== undefined
          ? patch.description.trim()
          : existing.description;
      const cleanImageUrl =
        patch.imageUrl !== undefined
          ? patch.imageUrl.trim()
          : existing.imageUrl ?? '';
      const cleanActive = patch.active ?? existing.active !== false;

      const isVisibilityOnly =
        patch.active !== undefined && Object.keys(patch).length === 1;
      const actionLabel = isVisibilityOnly
        ? cleanActive
          ? 'Enabled category'
          : 'Disabled category'
        : 'Updated category';

      if (dataMode === 'supabase' && adminProfile) {
        const updated = await updateCategoryInSupabase(
          categoryId,
          {
            name: cleanName,
            slug: cleanSlug,
            description: cleanDescription,
            imageUrl: cleanImageUrl,
            active: cleanActive,
          },
          {
            scopeUserId: adminProfile.userId,
            isOwner: adminProfile.role === 'owner',
          },
        );
        invalidatePublicCatalogCache();
        setAdminBaseCategories((prev) =>
          prev.map((c) => (c.id === categoryId ? updated : c)),
        );
        setBaseCategories((prev) => {
          const without = prev.filter((c) => c.id !== categoryId);
          return updated.active !== false ? [...without, updated] : without;
        });
        await logAdminActivity({
          action: actionLabel,
          targetType: 'category',
          targetId: categoryId,
          targetName: updated.name,
        });
        return;
      }

      setSessionCategoryEdits((prev) => ({
        ...prev,
        [categoryId]: {
          ...prev[categoryId],
          name: cleanName,
          slug: cleanSlug,
          description: cleanDescription,
          imageUrl: cleanImageUrl,
          active: cleanActive,
        },
      }));
      void logAdminActivity({
        action: actionLabel,
        targetType: 'category',
        targetName: cleanName,
      });
    },
    [adminAllCategories, adminProfile, allCategories, dataMode, logAdminActivity],
  );

  const removeCategoryInState = useCallback(
    async (categoryId: string): Promise<{ ok: boolean; reason?: string }> => {
      const catList =
        dataMode === 'supabase' && adminProfile ? adminAllCategories : allCategories;
      const prodList =
        dataMode === 'supabase' && adminProfile ? adminProducts : products;
      const target = catList.find((c) => c.id === categoryId);
      if (!target) {
        return { ok: false, reason: 'Category not found.' };
      }
      const assignedCount = prodList.filter(
        (p) => p.categoryId === categoryId,
      ).length;
      if (assignedCount > 0) {
        return {
          ok: false,
          reason: `Cannot delete "${target.name}" while ${assignedCount} product${assignedCount === 1 ? ' is' : 's are'} assigned to it. Reassign or remove those products first, or disable the category instead.`,
        };
      }

      if (dataMode === 'supabase' && adminProfile) {
        try {
          await deleteCategoryInSupabase(categoryId, {
            scopeUserId: adminProfile.userId,
            isOwner: adminProfile.role === 'owner',
          });
          invalidatePublicCatalogCache();
          setAdminBaseCategories((prev) => prev.filter((c) => c.id !== categoryId));
          setBaseCategories((prev) => prev.filter((c) => c.id !== categoryId));
          await logAdminActivity({
            action: 'Deleted category',
            targetType: 'category',
            targetId: categoryId,
            targetName: target.name,
          });
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            reason:
              err instanceof Error
                ? err.message
                : 'Unable to delete category from Supabase.',
          };
        }
      }

      setSessionDeletedCategoryIds((prev) =>
        prev.includes(categoryId) ? prev : [...prev, categoryId],
      );
      void logAdminActivity({
        action: 'Removed category (session)',
        targetType: 'category',
        targetName: target.name,
      });
      return { ok: true };
    },
    [
      adminAllCategories,
      adminProducts,
      adminProfile,
      allCategories,
      dataMode,
      logAdminActivity,
      products,
    ],
  );

  // Automatic Homepage Carousel: always displays up to 5 newest active/published products
  // across Owner & all approved Admins sorted newest-first by created_at DESC.
  const heroCarouselProducts = useMemo(() => {
    if (dataMode === 'supabase' && liveHeroProducts !== null) {
      return getHeroCarouselProducts(liveHeroProducts, 5);
    }
    return getHeroCarouselProducts(products, 5);
  }, [dataMode, liveHeroProducts, products]);

  const heroCarouselSlides = useMemo(
    () =>
      heroCarouselProducts.map((product) => ({
        product,
        enabled: true,
      })),
    [heroCarouselProducts],
  );

  const adminHeroCarouselSlides = heroCarouselSlides;
  const adminHeroCarouselProducts = heroCarouselProducts;

  const setProductInCarousel = useCallback(
    (_productId: string, _selected: boolean) => {
      // Carousel selection is fully automatic (5 newest published products)
    },
    [],
  );

  const toggleCarouselSlideEnabled = useCallback((_productId: string) => {
    // Carousel visibility follows product active/published status automatically
  }, []);

  const reorderCarouselSlides = useCallback(
    (_fromIndex: number, _toIndex: number) => {
      // Carousel order automatically prioritizes newest created_at DESC
    },
    [],
  );

  const resetCarouselToDefault = useCallback(() => {
    invalidatePublicCatalogCache();
  }, [invalidatePublicCatalogCache]);

  const resolvedClickEvents = useMemo(() => {
    const productNameMap = new Map(products.map((p) => [p.id, p.name]));

    return mergeDeduplicatedClickEvents([], sessionClickEvents).map((ev) => ({
      ...ev,
      productName:
        productNameMap.get(ev.productId) ?? ev.productName ?? ev.productId,
    }));
  }, [products, sessionClickEvents]);

  const analyticsSummary = useMemo(
    () => summarizeClickEvents(resolvedClickEvents),
    [resolvedClickEvents],
  );

  const adminClickEvents = useMemo(() => {
    if (dataMode !== 'supabase' || !adminProfile) {
      return resolvedClickEvents;
    }
    const adminProductNameMap = new Map(adminProducts.map((p) => [p.id, p.name]));
    return mergeDeduplicatedClickEvents([], adminRawClickEvents).map((ev) => ({
      ...ev,
      productName:
        adminProductNameMap.get(ev.productId) ?? ev.productName ?? ev.productId,
    }));
  }, [
    adminProducts,
    adminProfile,
    adminRawClickEvents,
    dataMode,
    resolvedClickEvents,
  ]);

  const adminAnalyticsSummary = useMemo(
    () => summarizeClickEvents(adminClickEvents),
    [adminClickEvents],
  );

  const recordSessionAffiliateClick = useCallback(
    (productId: string, source = 'product_details') => {
      if (!productId) return;
      const target = products.find((p) => p.id === productId);
      const cleanSource = sanitizeClickSource(source);

      void recordAffiliateClick(productId, cleanSource, undefined, {
        productName: target?.name,
        affiliateUrl: target?.affiliateUrl,
      }).then((result) => {
        if (result.deduplicated) return;

        const nowIso = new Date().toISOString();
        const resolvedEvent: ClickAnalyticsEvent | null = result.event
          ? {
              ...result.event,
              productName: target?.name ?? result.event.productName ?? productId,
            }
          : result.clickId
            ? {
                id: result.clickId,
                productId,
                productName: target?.name ?? productId,
                clickedAt: nowIso,
                source: cleanSource,
              }
            : null;

        if (resolvedEvent && dataMode !== 'supabase') {
          setSessionClickEvents((prev) =>
            mergeDeduplicatedClickEvents(prev, [resolvedEvent]),
          );
        }
      });
    },
    [dataMode, products],
  );

  const importAffiliateOrdersCsv = useCallback(
    (csvText: string): CsvImportParseResult => {
      const workspaceProducts =
        dataMode === 'supabase' && adminProfile ? adminProducts : products;
      const result = parseAffiliateOrdersCsv({
        csvText,
        existingOrderIds: affiliateOrders.map((o) => o.orderId),
        products: workspaceProducts,
      });

      if (result.validOrders.length > 0) {
        setAffiliateOrders((prev) => [...result.validOrders, ...prev]);
        logAdminActivity({
          action: 'Imported affiliate sales CSV report',
          targetType: 'affiliate',
          targetName: `${result.validOrders.length} new order${result.validOrders.length === 1 ? '' : 's'} (${result.duplicateOrderIds.length} duplicate skipped)`,
        });
      }

      return result;
    },
    [adminProducts, adminProfile, affiliateOrders, dataMode, logAdminActivity, products],
  );

  const clearDemoAffiliateOrders = useCallback(() => {
    setAffiliateOrders((prev) =>
      prev.filter((o) => o.dataOrigin !== 'demo_sample'),
    );
    logAdminActivity({
      action: 'Cleared demo affiliate orders',
      targetType: 'affiliate',
      targetName: 'Kept imported CSV reports only',
    });
  }, [logAdminActivity]);

  const resetDemoAffiliateOrders = useCallback(() => {
    setAffiliateOrders((prev) => {
      const importedOnly = prev.filter((o) => o.dataOrigin === 'imported_csv');
      const existingKeys = new Set(
        importedOnly.map((o) => o.orderId.trim().toUpperCase()),
      );
      const seeded = createInitialDemoAffiliateOrders().filter(
        (d) => !existingKeys.has(d.orderId.trim().toUpperCase()),
      );
      return [...importedOnly, ...seeded];
    });
    logAdminActivity({
      action: 'Restored sample affiliate report rows',
      targetType: 'affiliate',
      targetName: 'Demo sample order dataset',
    });
  }, [logAdminActivity]);

  const addVerifiedManualReport = useCallback(
    (input: ManualVerifiedReportInput): { ok: boolean; reason?: string } => {
      const check = validateManualVerifiedReportInput(input);
      if (!check.valid) {
        return { ok: false, reason: check.reason };
      }
      const workspaceProducts =
        dataMode === 'supabase' && adminProfile ? adminProducts : products;
      const matchedProduct = input.productId
        ? workspaceProducts.find((p) => p.id === input.productId)
        : undefined;
      const entry: VerifiedManualReportEntry = {
        id: `manual-rpt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        reportDate: input.reportDate.trim(),
        referenceLabel: input.referenceLabel.trim(),
        totalOrders: input.totalOrders,
        confirmedOrders: input.confirmedOrders,
        pendingOrders: input.pendingOrders,
        salesValue: Math.round((input.salesValue + Number.EPSILON) * 100) / 100,
        commissionEarned:
          Math.round((input.commissionEarned + Number.EPSILON) * 100) / 100,
        productId: matchedProduct?.id,
        productName: matchedProduct?.name,
        enteredAt: new Date().toISOString(),
      };
      setVerifiedManualReports((prev) => [entry, ...prev]);
      logAdminActivity({
        action: 'Added verified affiliate report totals',
        targetType: 'affiliate',
        targetName: `${entry.referenceLabel} (${entry.confirmedOrders} confirmed · ₹${entry.salesValue})`,
      });
      return { ok: true };
    },
    [adminProducts, adminProfile, dataMode, logAdminActivity, products],
  );

  const clearVerifiedReports = useCallback(() => {
    setAffiliateOrders((prev) =>
      prev.filter((o) => o.dataOrigin !== 'imported_csv'),
    );
    setVerifiedManualReports([]);
    logAdminActivity({
      action: 'Cleared verified CSV and manual report entries',
      targetType: 'affiliate',
      targetName: 'Overview reset to awaiting affiliate report state',
    });
  }, [logAdminActivity]);

  // Owner-controlled approval policy helpers
  const inviteDemoAdmin = useCallback(
    (_input: {
      fullName: string;
      email: string;
      role: AdminRole;
    }): { ok: boolean; reason?: string } => ({
      ok: false,
      reason:
        'Only the Website Owner can approve Admin requests or promote registered Users to Admin in the connected Supabase database.',
    }),
    [],
  );

  const updateDemoAdminRole = useCallback(
    (_adminId: string, _nextRole: AdminRole): { ok: boolean; reason?: string } => ({
      ok: false,
      reason:
        'Client-side role changes are disabled. All Admin approvals and revocations are enforced by Website Owner RPCs.',
    }),
    [],
  );

  const refreshAdminActivityLogs = useCallback(async () => {
    if (dataMode !== 'supabase' || !adminProfile) return;
    try {
      const logs = await fetchAdminActivityLogs(60);
      setActivityLog(logs);
    } catch {
      // Preserve existing log entries on transient failure
    }
  }, [adminProfile, dataMode]);

  const refreshMyAdminRequests = useCallback(async () => {
    if (dataMode !== 'supabase' || !authUser) {
      setMyAdminRequests([]);
      return;
    }
    try {
      const rows = await fetchMyAdminRequests(authUser.id);
      setMyAdminRequests(rows);
    } catch {
      // Preserve existing requests if schema is not migrated yet
    }
  }, [authUser, dataMode]);

  const refreshOwnerAdminRequests = useCallback(async () => {
    if (dataMode !== 'supabase' || adminProfile?.role !== 'owner') {
      setOwnerAdminRequests([]);
      return;
    }
    try {
      const rows = await fetchAllAdminRequestsForOwner();
      setOwnerAdminRequests(rows);
    } catch {
      // Ignore if admin_requests table is not yet migrated
    }
  }, [adminProfile?.role, dataMode]);

  const refreshAdminData = useCallback(async () => {
    if (dataMode !== 'supabase' || !adminProfile) return;
    setIsRefreshingAnalytics(true);
    try {
      const isAccountOwner = adminProfile.role === 'owner';
      const effectiveOwnerFilter =
        isAccountOwner && ownerSelectedAdminId !== 'all'
          ? ownerSelectedAdminId
          : undefined;
      const scopeOwnerIdForAnalytics = isAccountOwner
        ? effectiveOwnerFilter
        : adminProfile.userId;

      const [allCats, productResult, clickResult, logs, ownerReqs, teamRows] =
        await Promise.all([
          fetchAllCategoriesForAdmin(),
          fetchAdminProductsAndCounts({
            scopeUserId: adminProfile.userId,
            isOwner: isAccountOwner,
            filterByAdminId: effectiveOwnerFilter ?? null,
          }),
          fetchLiveClickAnalyticsFromSupabase({
            ownerUserId: scopeOwnerIdForAnalytics,
            isOwner: isAccountOwner,
          }),
          fetchAdminActivityLogs(60).catch(() => null),
          isAccountOwner
            ? fetchAllAdminRequestsForOwner().catch(() => null)
            : Promise.resolve(null),
          isAccountOwner
            ? fetchTeamDirectory().catch(() => null)
            : Promise.resolve(null),
        ]);
      setSupabaseSchemaMissing(false);
      setAdminBaseCategories(allCats);
      setAdminBaseProducts(productResult.products.map(hydrateProductImages));
      setLiveProductCounts(productResult.counts);
      setAdminRawClickEvents(clickResult.events);
      setLiveClickCounts(clickResult.exactCounts);
      setAnalyticsLastUpdatedAt(new Date().toISOString());
      if (logs !== null) {
        setActivityLog(logs);
      }
      if (ownerReqs !== null) {
        setOwnerAdminRequests(ownerReqs);
      }
      if (teamRows !== null) {
        setOwnerWorkspaceAdmins(
          teamRows.filter((u) => u.role === 'owner' || u.role === 'admin'),
        );
      }
    } catch (err) {
      if (isMissingSupabaseSchemaError(err)) {
        setSupabaseSchemaMissing(true);
      }
    } finally {
      setIsRefreshingAnalytics(false);
      setIsLoadingCatalog(false);
    }
  }, [adminProfile, dataMode, ownerSelectedAdminId]);

  const resetPrivateWorkspaceState = useCallback(() => {
    setAdminBaseProducts([]);
    setAdminBaseCategories([]);
    setAdminRawClickEvents([]);
    setLiveProductCounts(null);
    setLiveClickCounts(null);
    setSessionClickEvents([]);
    setAnalyticsLastUpdatedAt(null);
    setActivityLog([]);
    setOwnerAdminRequests([]);
    setOwnerWorkspaceAdmins([]);
    setOwnerSelectedAdminId('all');
    setVerifiedManualReports([]);
    setAffiliateOrders(createInitialDemoAffiliateOrders());
  }, []);

  const refreshAdminSession = useCallback(
    async (options?: { silent?: boolean }) => {
      if (dataMode !== 'supabase') {
        hasVerifiedInitialSessionRef.current = true;
        setAuthUser(null);
        setAdminProfile(null);
        setMyAdminRequests([]);
        setOwnerAdminRequests([]);
        setOwnerWorkspaceAdmins([]);
        setIsCheckingAdmin(false);
        return;
      }

      if (refreshSessionPromiseRef.current) {
        return refreshSessionPromiseRef.current;
      }

      const isSilent =
        Boolean(options?.silent) ||
        (Boolean(adminProfileRef.current) && hasVerifiedInitialSessionRef.current);

      if (!isSilent) {
        setIsCheckingAdmin(true);
      }

      const run = (async () => {
        try {
          const { user, adminProfile: verified } = await getCurrentAuthSession();
          hasVerifiedInitialSessionRef.current = true;
          const nextUid = user?.id ?? null;
          const userChanged = lastSessionUserIdRef.current !== nextUid;
          lastSessionUserIdRef.current = nextUid;

          setAuthUser((prev) => {
            if (!user && !prev) return prev;
            if (prev && user && prev.id === user.id && prev.email === user.email) {
              return prev;
            }
            return user;
          });

          setAdminProfile((prev) => {
            if (!verified) return null;
            if (
              prev &&
              prev.id === verified.id &&
              prev.userId === verified.userId &&
              prev.role === verified.role &&
              prev.email === verified.email &&
              prev.fullName === verified.fullName
            ) {
              return prev;
            }
            return verified;
          });

          if (user) {
            const ownReqs = await fetchMyAdminRequests(user.id).catch(() => null);
            if (ownReqs !== null) {
              setMyAdminRequests(ownReqs);
            }
          } else {
            setMyAdminRequests([]);
          }

          if (!verified || userChanged) {
            resetPrivateWorkspaceState();
          } else if (verified.role !== 'owner') {
            setOwnerAdminRequests([]);
            setOwnerWorkspaceAdmins([]);
            setOwnerSelectedAdminId('all');
          }
        } catch {
          // Never sign out or wipe form/workspace state on a transient background recheck error
          if (!isSilent || !adminProfileRef.current) {
            lastSessionUserIdRef.current = null;
            setAuthUser(null);
            setAdminProfile(null);
            setMyAdminRequests([]);
            resetPrivateWorkspaceState();
          }
        } finally {
          hasVerifiedInitialSessionRef.current = true;
          setIsCheckingAdmin(false);
          refreshSessionPromiseRef.current = null;
        }
      })();

      refreshSessionPromiseRef.current = run;
      return run;
    },
    [dataMode, resetPrivateWorkspaceState],
  );

  const submitMyAdminRequest = useCallback(
    async (requestNote: string) => {
      if (dataMode !== 'supabase' || !authUser) {
        throw new Error('Sign in with a registered User account first.');
      }
      await submitAdminAccessRequest(requestNote);
      await refreshMyAdminRequests();
    },
    [authUser, dataMode, refreshMyAdminRequests],
  );

  const dismissRequestNotification = useCallback(
    async (requestId: string) => {
      if (dataMode !== 'supabase' || !authUser) return;
      setMyAdminRequests((prev) =>
        prev.map((r) => (r.id === requestId ? { ...r, notificationRead: true } : r)),
      );
      await markAdminRequestNotificationRead(requestId);
    },
    [authUser, dataMode],
  );

  const approveAdminRequest = useCallback(
    async (requestId: string, decisionNote = '') => {
      if (adminProfile?.role !== 'owner') {
        throw new Error('Only the Website Owner can approve Admin requests.');
      }
      await approveAdminRequestAsOwner(requestId, decisionNote);
      await Promise.all([refreshOwnerAdminRequests(), refreshAdminActivityLogs()]);
    },
    [adminProfile?.role, refreshAdminActivityLogs, refreshOwnerAdminRequests],
  );

  const rejectAdminRequest = useCallback(
    async (requestId: string, decisionNote = '') => {
      if (adminProfile?.role !== 'owner') {
        throw new Error('Only the Website Owner can reject Admin requests.');
      }
      await rejectAdminRequestAsOwner(requestId, decisionNote);
      await Promise.all([refreshOwnerAdminRequests(), refreshAdminActivityLogs()]);
    },
    [adminProfile?.role, refreshAdminActivityLogs, refreshOwnerAdminRequests],
  );

  const promoteUserToAdmin = useCallback(
    async (targetUserId: string, note = '') => {
      if (adminProfile?.role !== 'owner') {
        throw new Error('Only the Website Owner can promote users to Admin.');
      }
      await promoteUserToAdminAsOwner(targetUserId, note);
      await Promise.all([refreshOwnerAdminRequests(), refreshAdminActivityLogs()]);
    },
    [adminProfile?.role, refreshAdminActivityLogs, refreshOwnerAdminRequests],
  );

  const revokeAdminAccess = useCallback(
    async (targetUserId: string, note = '') => {
      if (adminProfile?.role !== 'owner') {
        throw new Error('Only the Website Owner can revoke Admin access.');
      }
      await revokeAdminAccessAsOwner(targetUserId, note);
      await Promise.all([refreshOwnerAdminRequests(), refreshAdminActivityLogs()]);
    },
    [adminProfile?.role, refreshAdminActivityLogs, refreshOwnerAdminRequests],
  );

  const loadPublicCatalog = useCallback(async () => {
    if (dataMode === 'supabase') {
      setCatalogError(null);
      try {
        const [activeCats, showcaseProds, latestHero, catCounts] = await Promise.all([
          fetchActiveCategories(),
          fetchStorefrontShowcaseProducts(48),
          fetchLatestHeroCarouselProducts(5),
          fetchPublicCategoryProductCounts(),
        ]);
        const resolvedCats =
          activeCats.length > 0
            ? activeCats.map(resolveBundledCategoryAssets)
            : buildPreviewFallbackCategories();

        const heroById = new Map(latestHero.map((p) => [p.id, p]));
        const mergedRawShowcase = [
          ...latestHero,
          ...showcaseProds.filter((p) => !heroById.has(p.id)),
        ];

        const resolvedProds =
          mergedRawShowcase.length > 0
            ? mergedRawShowcase.map(hydrateProductImages)
            : buildPreviewFallbackProducts();

        const resolvedHero =
          latestHero.length > 0
            ? getHeroCarouselProducts(latestHero.map(hydrateProductImages), 5)
            : showcaseProds.length === 0
              ? getHeroCarouselProducts(resolvedProds, 5)
              : [];

        setBaseCategories(resolvedCats);
        setBaseProducts(resolvedProds);
        setLiveHeroProducts(resolvedHero);
        setCategoryProductCounts(catCounts);
        if (activeCats.length > 0 || mergedRawShowcase.length > 0) {
          storefrontCache.set('public_catalog', {
            categories: activeCats,
            products: mergedRawShowcase,
            categoryProductCounts: catCounts,
          });
          storefrontCache.set('public_hero_carousel', latestHero);
        }
        setIsLoadingCatalog(false);
        return;
      } catch (err) {
        const missing = isMissingSupabaseSchemaError(err);
        const permissionDenied = isSupabasePermissionError(err);
        if (missing) {
          setSupabaseSchemaMissing(true);
        }
        const allowPreviewFallback = shouldServeBundledPreviewCatalog({
          dataMode,
          isProd: import.meta.env.PROD,
          reason:
            missing || permissionDenied
              ? 'supabase_schema_or_rls_fallback'
              : 'api_unavailable',
        });
        if (!allowPreviewFallback) {
          setCatalogError(
            err instanceof Error
              ? err.message
              : 'Unable to load storefront catalog. Please try again.',
          );
          setIsLoadingCatalog(false);
          return;
        }
        setBaseProducts((prev) =>
          prev.length > 0 ? prev : buildPreviewFallbackProducts(),
        );
        setBaseCategories((prev) =>
          prev.length > 0 ? prev : buildPreviewFallbackCategories(),
        );
        setIsLoadingCatalog(false);
        return;
      }
    }

    // In production static builds (e.g., Netlify) without a connected Supabase DB,
    // use the bundled preview catalog directly without making a failing /api/products request.
    if (
      import.meta.env.PROD &&
      shouldServeBundledPreviewCatalog({
        dataMode,
        isProd: import.meta.env.PROD,
        reason: 'initial',
      })
    ) {
      setBaseProducts((prev) =>
        prev.length > 0 ? prev : buildPreviewFallbackProducts(),
      );
      setBaseCategories((prev) =>
        prev.length > 0 ? prev : buildPreviewFallbackCategories(),
      );
      setIsLoadingCatalog(false);
      return;
    }

    try {
      const res = await fetch('/api/products');
      if (!res.ok) throw new Error('API unavailable');
      const data = await safeJson<{
        categories?: Category[];
        products?: Product[];
      }>(res);
      if (!isValidJsonCatalogPayload(res.headers.get('content-type'), data)) {
        throw new Error('Non-JSON catalog response');
      }
      if (Array.isArray(data.categories) && data.categories.length > 0) {
        setBaseCategories(data.categories.map(resolveBundledCategoryAssets));
      }
      if (Array.isArray(data.products) && data.products.length > 0) {
        setBaseProducts(data.products.map(hydrateProductImages));
      }
    } catch {
      if (
        shouldServeBundledPreviewCatalog({
          dataMode,
          isProd: import.meta.env.PROD,
          reason: 'api_unavailable',
        })
      ) {
        setBaseProducts((prev) =>
          prev.length > 0 ? prev : buildPreviewFallbackProducts(),
        );
        setBaseCategories((prev) =>
          prev.length > 0 ? prev : buildPreviewFallbackCategories(),
        );
      }
    } finally {
      setIsLoadingCatalog(false);
    }
  }, [dataMode]);

  const refreshHeroCarousel = useCallback(
    async (force = false) => {
      if (dataMode !== 'supabase') return;
      if (!force) {
        const cachedHero = storefrontCache.get<Product[]>('public_hero_carousel');
        if (cachedHero?.isFresh) {
          return;
        }
      }
      try {
        const latestHero = await fetchLatestHeroCarouselProducts(5);
        const hydrated = latestHero.map(hydrateProductImages);
        storefrontCache.set('public_hero_carousel', latestHero);
        setLiveHeroProducts(getHeroCarouselProducts(hydrated, 5));
        if (hydrated.length > 0) {
          setBaseProducts((prev) => {
            const heroIds = new Set(hydrated.map((p) => p.id));
            return [...hydrated, ...prev.filter((p) => !heroIds.has(p.id))];
          });
        }
      } catch {
        // Keep current carousel slides rendered on transient background refresh errors
      }
    },
    [dataMode],
  );

  useEffect(() => {
    void loadPublicCatalog();
  }, [loadPublicCatalog]);

  // Keep storefront carousel fresh across tabs and returning visitors without unnecessary polling
  useEffect(() => {
    if (dataMode !== 'supabase' || typeof window === 'undefined') return;

    let channel: BroadcastChannel | null = null;
    if ('BroadcastChannel' in window) {
      try {
        channel = new BroadcastChannel(CATALOG_BROADCAST_CHANNEL);
        channel.onmessage = () => {
          invalidatePublicCatalogCache({ broadcast: false });
          void loadPublicCatalog();
        };
      } catch {
        channel = null;
      }
    }

    const revalidateIfStale = () => {
      if (document.hidden) return;
      const catalogCache = storefrontCache.get('public_catalog');
      if (!catalogCache || !catalogCache.isFresh) {
        void loadPublicCatalog();
        return;
      }
      void refreshHeroCarousel(false);
    };

    const intervalId = window.setInterval(revalidateIfStale, 60_000);
    window.addEventListener('focus', revalidateIfStale);
    document.addEventListener('visibilitychange', revalidateIfStale);

    return () => {
      channel?.close();
      window.clearInterval(intervalId);
      window.removeEventListener('focus', revalidateIfStale);
      document.removeEventListener('visibilitychange', revalidateIfStale);
    };
  }, [
    dataMode,
    invalidatePublicCatalogCache,
    loadPublicCatalog,
    refreshHeroCarousel,
  ]);

  useEffect(() => {
    void refreshAdminSession();
    return onAdminAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        lastSessionUserIdRef.current = null;
        setAuthUser(null);
        setAdminProfile(null);
        setMyAdminRequests([]);
        resetPrivateWorkspaceState();
        setIsCheckingAdmin(false);
        return;
      }
      if (
        event === 'INITIAL_SESSION' &&
        (hasVerifiedInitialSessionRef.current || refreshSessionPromiseRef.current)
      ) {
        return;
      }
      void refreshAdminSession({
        silent: Boolean(adminProfileRef.current) || event === 'TOKEN_REFRESHED',
      });
    });
  }, [refreshAdminSession, resetPrivateWorkspaceState]);

  // Real-time role revocation & live Admin request notifications ONLY for Owners, Admins,
  // or Users with an active Admin access request (prevents thousands of idle customer WebSockets).
  const shouldOpenRbacRealtime =
    adminProfile !== null || myAdminRequests.length > 0;

  useEffect(() => {
    const client = supabase;
    if (dataMode !== 'supabase' || !authUser || !client) return;

    const channel = shouldOpenRbacRealtime
      ? client
          .channel(`auth-rbac-${authUser.id}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'admin_users',
              filter: `user_id=eq.${authUser.id}`,
            },
            () => {
              void refreshAdminSession({ silent: true });
            },
          )
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'admin_requests',
            },
            () => {
              void refreshMyAdminRequests();
              if (adminProfile?.role === 'owner') {
                void refreshOwnerAdminRequests();
              }
            },
          )
          .subscribe()
      : null;

    const recheckAccess = () => {
      if (document.hidden) return;
      const now = Date.now();
      if (now - lastFocusRecheckAtRef.current < 30000) return;
      lastFocusRecheckAtRef.current = now;
      void refreshAdminSession({ silent: true });
    };
    window.addEventListener('focus', recheckAccess);
    document.addEventListener('visibilitychange', recheckAccess);

    return () => {
      if (channel) {
        void client.removeChannel(channel);
      }
      window.removeEventListener('focus', recheckAccess);
      document.removeEventListener('visibilitychange', recheckAccess);
    };
  }, [
    adminProfile?.role,
    authUser,
    dataMode,
    refreshAdminSession,
    refreshMyAdminRequests,
    refreshOwnerAdminRequests,
    shouldOpenRbacRealtime,
  ]);

  useEffect(() => {
    if (dataMode !== 'supabase' || !adminProfile || !supabase) return;

    void refreshAdminData();

    let realtimeSubscribed = false;
    const unsubscribeRealtime = subscribeToLiveAnalytics(supabase, {
      onClickInsert: (event) => {
        const activeFilterId =
          adminProfile.role === 'owner'
            ? ownerSelectedAdminId !== 'all'
              ? ownerSelectedAdminId
              : null
            : adminProfile.userId;
        const belongsToWorkspace = activeFilterId
          ? event.productOwnerId
            ? event.productOwnerId === activeFilterId
            : adminProductsRef.current.some((p) => p.id === event.productId)
          : true;
        if (!belongsToWorkspace) {
          return;
        }

        let addedNew = false;
        setAdminRawClickEvents((prev) => {
          if (prev.some((existing) => existing.id === event.id)) {
            return prev;
          }
          addedNew = true;
          return mergeDeduplicatedClickEvents(prev, [event]);
        });
        if (addedNew) {
          setLiveClickCounts((prev) =>
            prev
              ? {
                  totalClicks: prev.totalClicks + 1,
                  todayClicks: prev.todayClicks + 1,
                  last7DaysClicks: prev.last7DaysClicks + 1,
                  last30DaysClicks: prev.last30DaysClicks + 1,
                }
              : prev,
          );
          setAnalyticsLastUpdatedAt(new Date().toISOString());
        }
      },
      onClickRefreshNeeded: () => {
        void refreshAdminData();
      },
      onProductsChanged: () => {
        void refreshAdminData();
        void loadPublicCatalog();
      },
      onStatusChange: (status) => {
        realtimeSubscribed = status === 'SUBSCRIBED';
      },
    });

    const intervalId = window.setInterval(() => {
      if (!document.hidden && !realtimeSubscribed) {
        void refreshAdminData();
      }
    }, 15000);

    const handleVisibilityOrFocus = () => {
      if (document.hidden) return;
      const now = Date.now();
      if (now - lastFocusDataRefreshAtRef.current < 15000) return;
      lastFocusDataRefreshAtRef.current = now;
      void refreshAdminData();
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      unsubscribeRealtime();
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [adminProfile, dataMode, loadPublicCatalog, ownerSelectedAdminId, refreshAdminData]);

  const bulkImportProductsInState = useCallback(
    async (
      items: ReadonlyArray<BulkImportItemPayload>,
      mode: 'create_or_skip' | 'upsert_existing',
      onProgress?: (completed: number, total: number) => void,
    ): Promise<BulkUpsertResult> => {
      if (dataMode === 'supabase' && adminProfile) {
        const result = await bulkUpsertProductsInSupabase(items, mode, {
          scopeUserId: adminProfile.userId,
          isOwner: adminProfile.role === 'owner',
          onBatchProgress: onProgress,
        });
        invalidatePublicCatalogCache();
        await Promise.all([refreshAdminData(), loadPublicCatalog()]);
        await logAdminActivity({
          action: 'Bulk CSV product import',
          targetType: 'product',
          targetName: `${result.insertedCount} inserted, ${result.updatedCount} updated, ${result.skippedCount} skipped`,
        });
        return result;
      }

      // Preview fallback creates/updates products locally in session state
      const existingBySlug = new Map(
        products.map((p) => [p.slug.toLowerCase(), p]),
      );
      let insertedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        const existing = existingBySlug.get(item.slug.toLowerCase());
        if (existing) {
          if (mode === 'create_or_skip') {
            skippedCount += 1;
          } else {
            updateProductLocally(existing.id, {
              name: item.name,
              description: item.description,
              price: item.price,
              originalPrice: item.originalPrice,
              categoryId: item.categoryId,
              affiliateUrl: item.affiliateUrl,
              images: item.images,
              image: item.images[0] ?? existing.image,
              highlights: item.highlights,
              active: item.active,
              featured: item.featured,
            });
            updatedCount += 1;
          }
        } else {
          addPrototypeProductLocally({
            name: item.name,
            slug: item.slug,
            description: item.description,
            price: item.price,
            originalPrice: item.originalPrice,
            images: item.images,
            categoryId: item.categoryId,
            affiliateUrl: item.affiliateUrl,
            highlights: item.highlights,
            active: item.active,
            featured: item.featured,
          });
          insertedCount += 1;
        }
        onProgress?.(i + 1, items.length);
      }
      return { insertedCount, updatedCount, skippedCount, details: [] };
    },
    [
      addPrototypeProductLocally,
      adminProfile,
      dataMode,
      invalidatePublicCatalogCache,
      loadPublicCatalog,
      logAdminActivity,
      products,
      refreshAdminData,
      updateProductLocally,
    ],
  );

  const bulkUpdateProductsInState = useCallback(
    async (
      productIds: ReadonlyArray<string>,
      action: BulkUpdateAction,
      categoryId?: string | null,
    ): Promise<{ updatedCount: number }> => {
      if (dataMode === 'supabase' && adminProfile) {
        const result = await bulkUpdateProductsInSupabase(
          productIds,
          action,
          categoryId,
          {
            scopeUserId: adminProfile.userId,
            isOwner: adminProfile.role === 'owner',
          },
        );
        invalidatePublicCatalogCache();
        await Promise.all([refreshAdminData(), loadPublicCatalog()]);
        await logAdminActivity({
          action:
            action === 'activate'
              ? 'Bulk published products'
              : action === 'deactivate'
                ? 'Bulk unpublished products'
                : 'Bulk reassigned product category',
          targetType: 'product',
          targetName: `${result.updatedCount} product${result.updatedCount === 1 ? '' : 's'}`,
        });
        return result;
      }

      const idSet = new Set(productIds);
      let updatedCount = 0;
      for (const id of idSet) {
        if (action === 'activate') {
          updateProductLocally(id, { active: true });
        } else if (action === 'deactivate') {
          updateProductLocally(id, { active: false });
        } else if (categoryId) {
          updateProductLocally(id, {
            categoryId,
            category: categoryNameMap.get(categoryId) ?? 'Curated Pick',
          });
        }
        updatedCount += 1;
      }
      return { updatedCount };
    },
    [
      adminProfile,
      categoryNameMap,
      dataMode,
      invalidatePublicCatalogCache,
      loadPublicCatalog,
      logAdminActivity,
      refreshAdminData,
      updateProductLocally,
    ],
  );

  const value = useMemo<CatalogContextValue>(
    () => ({
      dataMode,
      supabaseSchemaMissing,
      products,
      categories,
      categoryProductCounts,
      allCategories,
      adminProducts,
      adminAllCategories,
      ownerWorkspaceAdmins,
      ownerSelectedAdminId,
      setOwnerSelectedAdminId,
      isLoadingCatalog,
      catalogError,
      authUser,
      adminProfile,
      isOwner,
      isAdminAuthenticated: Boolean(adminProfile),
      isCheckingAdmin,
      sessionGalleryOverrides,
      addProductInState,
      updateProductInState,
      deleteProductInState,
      bulkImportProductsInState,
      bulkUpdateProductsInState,
      invalidatePublicCatalogCache,
      saveProductImagesLocally,
      updateProductLocally,
      addPrototypeProductLocally,
      addCategoryInState,
      updateCategoryInState,
      removeCategoryInState,
      heroCarouselSlides,
      heroCarouselProducts,
      adminHeroCarouselSlides,
      adminHeroCarouselProducts,
      setProductInCarousel,
      toggleCarouselSlideEnabled,
      reorderCarouselSlides,
      resetCarouselToDefault,
      clickEvents: resolvedClickEvents,
      analyticsSummary,
      adminClickEvents,
      adminAnalyticsSummary,
      liveProductCounts,
      liveClickCounts,
      analyticsLastUpdatedAt,
      isRefreshingAnalytics,
      recordSessionAffiliateClick,
      affiliateOrders,
      importAffiliateOrdersCsv,
      clearDemoAffiliateOrders,
      resetDemoAffiliateOrders,
      verifiedManualReports,
      addVerifiedManualReport,
      clearVerifiedReports,
      myAdminRequests,
      unreadRequestNotifications,
      ownerAdminRequests,
      refreshMyAdminRequests,
      refreshOwnerAdminRequests,
      submitMyAdminRequest,
      dismissRequestNotification,
      approveAdminRequest,
      rejectAdminRequest,
      promoteUserToAdmin,
      revokeAdminAccess,
      demoAdminUsers,
      demoPreviewRole,
      setDemoPreviewRole,
      inviteDemoAdmin,
      updateDemoAdminRole,
      activityLog,
      recordAdminActivity: logAdminActivity,
      refreshAdminActivityLogs,
      refreshCatalog: loadPublicCatalog,
      refreshAdminData,
      refreshAdminSession,
    }),
    [
      dataMode,
      supabaseSchemaMissing,
      products,
      categories,
      categoryProductCounts,
      allCategories,
      adminProducts,
      adminAllCategories,
      ownerWorkspaceAdmins,
      ownerSelectedAdminId,
      isLoadingCatalog,
      catalogError,
      authUser,
      adminProfile,
      isOwner,
      isCheckingAdmin,
      sessionGalleryOverrides,
      addProductInState,
      updateProductInState,
      deleteProductInState,
      bulkImportProductsInState,
      bulkUpdateProductsInState,
      invalidatePublicCatalogCache,
      saveProductImagesLocally,
      updateProductLocally,
      addPrototypeProductLocally,
      addCategoryInState,
      updateCategoryInState,
      removeCategoryInState,
      heroCarouselSlides,
      heroCarouselProducts,
      adminHeroCarouselSlides,
      adminHeroCarouselProducts,
      setProductInCarousel,
      toggleCarouselSlideEnabled,
      reorderCarouselSlides,
      resetCarouselToDefault,
      resolvedClickEvents,
      analyticsSummary,
      adminClickEvents,
      adminAnalyticsSummary,
      liveProductCounts,
      liveClickCounts,
      analyticsLastUpdatedAt,
      isRefreshingAnalytics,
      recordSessionAffiliateClick,
      affiliateOrders,
      importAffiliateOrdersCsv,
      clearDemoAffiliateOrders,
      resetDemoAffiliateOrders,
      verifiedManualReports,
      addVerifiedManualReport,
      clearVerifiedReports,
      myAdminRequests,
      unreadRequestNotifications,
      ownerAdminRequests,
      refreshMyAdminRequests,
      refreshOwnerAdminRequests,
      submitMyAdminRequest,
      dismissRequestNotification,
      approveAdminRequest,
      rejectAdminRequest,
      promoteUserToAdmin,
      revokeAdminAccess,
      demoAdminUsers,
      demoPreviewRole,
      inviteDemoAdmin,
      updateDemoAdminRole,
      activityLog,
      logAdminActivity,
      refreshAdminActivityLogs,
      loadPublicCatalog,
      refreshAdminData,
      refreshAdminSession,
    ],
  );

  return (
    <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>
  );
}

export function useCatalog(): CatalogContextValue {
  const ctx = useContext(CatalogContext);
  if (!ctx) {
    throw new Error('useCatalog must be used inside CatalogProvider');
  }
  return ctx;
}
