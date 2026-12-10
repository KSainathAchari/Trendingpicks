export type SortOption =
  | 'featured'
  | 'newest'
  | 'price-asc'
  | 'price-desc'
  | 'rating-desc';

export type DataMode = 'supabase' | 'preview';

export type AdminRole = 'owner' | 'admin';

export type UserRole = 'owner' | 'admin' | 'user';

export type AdminRequestStatus = 'pending' | 'approved' | 'rejected';

export interface AdminAccessRequest {
  id: string;
  userId: string;
  requesterName: string;
  requesterEmail: string;
  requestNote: string;
  status: AdminRequestStatus;
  decisionNote: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  notificationRead: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminProfile {
  id: string;
  userId: string;
  email: string;
  fullName: string;
  role: AdminRole;
  createdAt?: string;
}

export interface RegisteredUserProfile {
  userId: string;
  fullName: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface CustomerPreferences {
  userId: string;
  productAlertsEnabled: boolean;
  wishlistAlertsEnabled: boolean;
  preferredCategorySlugs: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface OwnerCustomerSummary {
  userId: string;
  wishlistCount: number;
  productAlertsEnabled: boolean;
  wishlistAlertsEnabled: boolean;
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  description: string;
  imageUrl?: string;
  active?: boolean;
  createdBy?: string | null;
  createdAt?: string;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  description: string;
  price: number;
  originalPrice?: number;
  /** Primary image URL (always matches images[0] when gallery images exist). */
  image: string;
  /** Ordered gallery image URLs (3-4 recommended, up to 12 supported; compatible with single-image legacy items). */
  images: string[];
  imageAlt: string;
  category: string;
  categoryId: string;
  /** Official Meesho affiliate URL. Empty string on sample preview items. */
  affiliateUrl: string;
  active: boolean;
  rating: number;
  reviewCount: number;
  highlights: string[];
  fallbackIllustration?: 'ceramic-vase' | 'kurti' | 'lamp' | 'bag' | 'kitchen' | 'audio';
  isSample: boolean;
  featured: boolean;
  carouselEnabled?: boolean;
  carouselOrder?: number | null;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CatalogFilterState {
  categorySlug: string;
  searchQuery: string;
  onlyActive?: boolean;
  onlyConfiguredAffiliate?: boolean;
}

export interface AffiliateValidationResult {
  valid: boolean;
  reason?: string;
}

export interface ClickAnalyticsEvent {
  id: string;
  productId: string;
  productOwnerId?: string | null;
  productName?: string;
  clickedAt: string;
  source: string;
}

export interface ProductClickStats {
  productId: string;
  productName: string;
  totalClicks: number;
  lastClickedAt: string;
}

export interface DateClickReport {
  date: string;
  totalClicks: number;
  uniqueProducts: number;
}

export interface ClickAnalyticsSummary {
  totalClicks: number;
  topProductId: string | null;
  topProductName: string | null;
  byProduct: Record<string, ProductClickStats>;
  byDate: DateClickReport[];
  recentEvents: ClickAnalyticsEvent[];
}

export interface HeroCarouselSlideConfig {
  productId: string;
  enabled: boolean;
}

export interface DemoAdminAccount {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  status: string;
  lastActive: string;
  isCurrentSession?: boolean;
}

export interface AdminActivityEntry {
  id: string;
  actorUserId?: string;
  actorName: string;
  actorEmail: string;
  actorRole: AdminRole;
  action: string;
  targetType: 'product' | 'category' | 'carousel' | 'affiliate' | 'admin';
  targetId?: string;
  targetName: string;
  timestamp: string;
  details?: string;
}

export type AffiliateOrderStatus =
  | 'pending'
  | 'confirmed'
  | 'cancelled'
  | 'returned';

export type AffiliateOrderDataOrigin = 'demo_sample' | 'imported_csv';

export type SalesReportRangePreset = 'daily' | 'weekly' | 'monthly' | 'custom';

export type SalesDataOriginFilter = 'all' | 'imported_csv' | 'demo_sample';

export interface AffiliateOrderRecord {
  id: string;
  orderId: string;
  productId: string;
  productName: string;
  orderDate: string; // YYYY-MM-DD (UTC)
  status: AffiliateOrderStatus;
  salesAmount: number;
  commissionAmount: number;
  dataOrigin: AffiliateOrderDataOrigin;
  importedAt?: string;
  affiliateUrl?: string;
  notes?: string;
}

export interface ProductPerformanceRow {
  productId: string;
  productSlug?: string;
  productName: string;
  productImage: string;
  fallbackIllustration?: Product['fallbackIllustration'];
  category: string;
  affiliateUrl: string;
  totalClicks: number;
  confirmedOrders: number;
  pendingOrders: number;
  cancelledOrReturnedOrders: number;
  totalSalesValue: number;
  commissionEarned: number;
  conversionRate: number;
}

export interface SalesTrendPoint {
  date: string;
  label: string;
  clicks: number;
  confirmedOrders: number;
  salesValue: number;
  commissionEarned: number;
}

export interface AffiliateSalesSummaryMetrics {
  totalClicks: number;
  confirmedOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  returnedOrders: number;
  cancelledOrReturnedOrders: number;
  totalSalesValue: number;
  pendingSalesValue: number;
  totalCommissionEarned: number;
  pendingCommissionAmount: number;
  conversionRate: number;
}

export interface AffiliateSalesReport {
  startDate: string;
  endDate: string;
  summary: AffiliateSalesSummaryMetrics;
  productRows: ProductPerformanceRow[];
  filteredOrders: AffiliateOrderRecord[];
  trendPoints: SalesTrendPoint[];
  demoOrderCount: number;
  importedOrderCount: number;
}

export interface CsvImportRowIssue {
  rowNumber: number;
  orderId?: string;
  reason: string;
}

export interface CsvImportParseResult {
  validOrders: AffiliateOrderRecord[];
  duplicateOrderIds: string[];
  invalidRows: CsvImportRowIssue[];
  totalDataRows: number;
  error?: string;
}

export type OverviewDateFilterPreset =
  | 'today'
  | '7d'
  | '30d'
  | 'this_month'
  | 'all_time';

export interface VerifiedManualReportEntry {
  id: string;
  reportDate: string; // YYYY-MM-DD
  referenceLabel: string;
  totalOrders: number;
  confirmedOrders: number;
  pendingOrders: number;
  salesValue: number;
  commissionEarned: number;
  productId?: string;
  productName?: string;
  enteredAt: string;
}

export interface OverviewBusinessAnalyticsResult {
  startDate: string | null;
  endDate: string;
  hasVerifiedPurchaseConnection: boolean;
  verifiedCsvOrderCount: number;
  manualReportEntryCount: number;
  totalAffiliateClicks: number;
  clickedProductsCount: number;
  totalOrders: number | null;
  confirmedOrders: number | null;
  pendingOrders: number | null;
  totalSalesValue: number | null;
  commissionEarned: number | null;
  productPerformance: ProductPerformanceRow[];
  trendPoints: SalesTrendPoint[];
}

export interface LiveProductCounts {
  total: number;
  active: number;
  inactive: number;
}

export interface LiveClickSummaryCounts {
  totalClicks: number;
  todayClicks: number;
  last7DaysClicks: number;
  last30DaysClicks: number;
}

export interface ProductClickAnalyticsRow {
  productId: string;
  productSlug?: string;
  productName: string;
  productImage: string;
  fallbackIllustration?: Product['fallbackIllustration'];
  category: string;
  active: boolean;
  affiliateUrl: string;
  totalClicks: number;
  todayClicks: number;
  lastClickedAt: string | null;
}

export type AnalyticsLiveMode =
  | 'realtime'
  | 'polling_15s'
  | 'auth_required'
  | 'not_configured'
  | 'error';

export interface LiveAnalyticsSnapshot {
  productCounts: LiveProductCounts;
  clickCounts: LiveClickSummaryCounts;
  productRows: ProductClickAnalyticsRow[];
  mode: AnalyticsLiveMode;
  isRefreshing: boolean;
  lastUpdatedAt: string | null;
  errorMessage: string | null;
}
