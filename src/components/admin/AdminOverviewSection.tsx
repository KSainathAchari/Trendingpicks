import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  FolderPlus,
  Images,
  IndianRupee,
  Info,
  Link2,
  MousePointerClick,
  Package,
  Plus,
  RefreshCw,
  ShoppingBag,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type {
  AdminRole,
  AffiliateOrderRecord,
  Category,
  ClickAnalyticsEvent,
  ClickAnalyticsSummary,
  CsvImportParseResult,
  DataMode,
  LiveClickSummaryCounts,
  LiveProductCounts,
  OverviewDateFilterPreset,
  Product,
  VerifiedManualReportEntry,
} from '../../types/catalog';
import {
  computeOverviewBusinessAnalytics,
  formatInrExact,
  type ManualVerifiedReportInput,
} from '../../utils/affiliateSalesAnalytics';
import { formatInr } from '../../utils/catalog';
import { getPrimaryProductImage } from '../../utils/productImages';
import { Button } from '../Button';
import { ProductMedia } from '../ProductMedia';
import type { AdminSectionId } from './AdminSidebarNav';
import { SalesTrendChart } from './AffiliateCharts';

interface OwnerCreatorInfo {
  fullName: string;
  email: string;
  role: AdminRole;
}

interface AdminOverviewSectionProps {
  dataMode?: DataMode;
  products: Product[];
  categories: Category[];
  analytics: ClickAnalyticsSummary;
  liveProductCounts?: LiveProductCounts | null;
  liveClickCounts?: LiveClickSummaryCounts | null;
  lastUpdatedAt?: string | null;
  isRefreshingAnalytics?: boolean;
  onRefreshAnalytics?: () => Promise<void>;
  clickEvents: ClickAnalyticsEvent[];
  affiliateOrders: AffiliateOrderRecord[];
  verifiedManualReports: VerifiedManualReportEntry[];
  userRole: AdminRole;
  isOwner?: boolean;
  ownerCreatorsById?: Record<string, OwnerCreatorInfo>;
  carouselCount: number;
  onNavigateSection: (section: AdminSectionId) => void;
  onQuickAddProduct: () => void;
  onImportCsv: (csvText: string) => CsvImportParseResult;
  onAddManualReport: (
    input: ManualVerifiedReportInput,
  ) => { ok: boolean; reason?: string };
  onClearVerifiedReports: () => void;
  onNotify: (msg: { type: 'success' | 'error'; text: string }) => void;
}

const DATE_FILTERS: Array<{ id: OverviewDateFilterPreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: 'this_month', label: 'This Month' },
  { id: 'all_time', label: 'All Time' },
];

type OverviewProductRankBy = 'clicks' | 'orders' | 'sales';

export function AdminOverviewSection({
  dataMode = 'preview',
  products,
  categories,
  analytics,
  liveProductCounts,
  liveClickCounts,
  lastUpdatedAt,
  isRefreshingAnalytics = false,
  onRefreshAnalytics,
  clickEvents,
  affiliateOrders,
  verifiedManualReports,
  userRole,
  isOwner = false,
  ownerCreatorsById,
  carouselCount,
  onNavigateSection,
  onQuickAddProduct,
  onImportCsv,
  onAddManualReport,
  onClearVerifiedReports,
  onNotify,
}: AdminOverviewSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isAuthorizedAdmin = userRole === 'owner' || userRole === 'admin';

  const totalProductsCount = liveProductCounts?.total ?? products.length;
  const activeProducts =
    liveProductCounts?.active ?? products.filter((p) => p.active).length;
  const draftProducts =
    liveProductCounts?.inactive ?? Math.max(0, totalProductsCount - activeProducts);
  const totalClicksCount = liveClickCounts?.totalClicks ?? analytics.totalClicks;
  const multiImageCount = products.filter((p) => p.images.length > 1).length;
  const affiliateConfiguredCount = products.filter(
    (p) => p.affiliateUrl.trim().length > 0,
  ).length;
  const activeCategoriesCount = categories.filter((c) => c.active !== false).length;

  const recentProducts = [...products]
    .sort((a, b) =>
      (b.createdAt || b.updatedAt).localeCompare(a.createdAt || a.updatedAt),
    )
    .slice(0, 5);

  const [datePreset, setDatePreset] = useState<OverviewDateFilterPreset>('30d');
  const [productRankBy, setProductRankBy] =
    useState<OverviewProductRankBy>('clicks');
  const [showManualForm, setShowManualForm] = useState(false);

  // Manual verified report form state
  const [reportDate, setReportDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [referenceLabel, setReferenceLabel] = useState(
    'Verified Meesho Affiliate Report',
  );
  const [totalOrdersInput, setTotalOrdersInput] = useState('');
  const [confirmedOrdersInput, setConfirmedOrdersInput] = useState('');
  const [pendingOrdersInput, setPendingOrdersInput] = useState('0');
  const [salesValueInput, setSalesValueInput] = useState('');
  const [commissionEarnedInput, setCommissionEarnedInput] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  const overviewAnalytics = useMemo(
    () =>
      computeOverviewBusinessAnalytics({
        products,
        clickEvents,
        affiliateOrders,
        manualReports: verifiedManualReports,
        preset: datePreset,
      }),
    [affiliateOrders, clickEvents, datePreset, products, verifiedManualReports],
  );

  const topProducts = useMemo(() => {
    const list = [...overviewAnalytics.productPerformance];
    list.sort((a, b) => {
      if (productRankBy === 'orders') {
        if (b.confirmedOrders !== a.confirmedOrders) {
          return b.confirmedOrders - a.confirmedOrders;
        }
        return b.totalClicks - a.totalClicks;
      }
      if (productRankBy === 'sales') {
        if (b.totalSalesValue !== a.totalSalesValue) {
          return b.totalSalesValue - a.totalSalesValue;
        }
        return b.totalClicks - a.totalClicks;
      }
      if (b.totalClicks !== a.totalClicks) {
        return b.totalClicks - a.totalClicks;
      }
      return b.totalSalesValue - a.totalSalesValue;
    });
    return list.slice(0, 6);
  }, [overviewAnalytics.productPerformance, productRankBy]);

  const handleOverviewCsvUpload = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      onNotify({ type: 'error', text: 'CSV file exceeds 5 MB limit.' });
      return;
    }
    const text = await file.text();
    const res = onImportCsv(text);
    if (res.error) {
      onNotify({ type: 'error', text: res.error });
      return;
    }
    onNotify({
      type: res.validOrders.length > 0 ? 'success' : 'error',
      text:
        res.validOrders.length > 0
          ? `Imported ${res.validOrders.length} verified affiliate order(s) from ${file.name}. (${res.duplicateOrderIds.length} duplicate skipped)`
          : `No new verified orders imported from ${file.name} (${res.duplicateOrderIds.length} duplicate, ${res.invalidRows.length} invalid).`,
    });
  };

  const handleManualSubmit = (event: FormEvent) => {
    event.preventDefault();
    setManualError(null);
    const result = onAddManualReport({
      reportDate,
      referenceLabel,
      totalOrders: Number(totalOrdersInput),
      confirmedOrders: Number(confirmedOrdersInput),
      pendingOrders: Number(pendingOrdersInput || '0'),
      salesValue: Number(salesValueInput),
      commissionEarned: Number(commissionEarnedInput),
      productId: selectedProductId || undefined,
    });
    if (!result.ok) {
      setManualError(result.reason ?? 'Unable to save verified report entry.');
      return;
    }
    onNotify({
      type: 'success',
      text: `Saved manually entered verified report "${referenceLabel.trim()}".`,
    });
    setTotalOrdersInput('');
    setConfirmedOrdersInput('');
    setPendingOrdersInput('0');
    setSalesValueInput('');
    setCommissionEarnedInput('');
    setSelectedProductId('');
    setShowManualForm(false);
  };

  const sourceLabel = (() => {
    if (!overviewAnalytics.hasVerifiedPurchaseConnection) {
      return 'Not connected · Awaiting affiliate report';
    }
    const parts: string[] = [];
    if (
      affiliateOrders.some((o) => o.dataOrigin === 'imported_csv')
    ) {
      parts.push('Imported CSV');
    }
    if (verifiedManualReports.length > 0) {
      parts.push('Manual Verified');
    }
    return `Verified Report (${parts.join(' + ')})`;
  })();

  return (
    <div className="space-y-6">
      {dataMode === 'supabase' && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5563]">
          <span>
            Live Supabase database metrics
            {lastUpdatedAt
              ? ` · Last updated: ${new Date(lastUpdatedAt).toLocaleString('en-IN')}`
              : ''}
          </span>
          {onRefreshAnalytics && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRefreshingAnalytics}
              onClick={() => void onRefreshAnalytics()}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRefreshingAnalytics ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </Button>
          )}
        </div>
      )}

      {/* Existing 4 KPI Overview Cards (Preserved) */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#6B7280]">Total Products</p>
            <Package className="w-4 h-4 text-[#171A2C]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#171A2C] tabular-nums">
            {totalProductsCount}
          </p>
          <p className="text-xs text-[#4B5563] mt-1">
            {activeProducts} active · {draftProducts} draft
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#6B7280]">
              Multi-Image Galleries
            </p>
            <Images className="w-4 h-4 text-[#D98207]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#171A2C] tabular-nums">
            {multiImageCount}
          </p>
          <p className="text-xs text-[#4B5563] mt-1">
            {activeCategoriesCount}/{categories.length} categories active
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#6B7280]">
              Meesho Links Active
            </p>
            <Link2 className="w-4 h-4 text-[#171A2C]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#171A2C] tabular-nums">
            {affiliateConfiguredCount}
          </p>
          <p className="text-xs text-[#4B5563] mt-1">
            {carouselCount} active hero carousel slides
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#6B7280]">
              Total Affiliate Clicks
            </p>
            <MousePointerClick
              className="w-4 h-4 text-[#D98207]"
              aria-hidden="true"
            />
          </div>
          <p className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#171A2C] tabular-nums">
            {totalClicksCount}
          </p>
          <p className="text-xs text-[#4B5563] mt-1 truncate">
            {liveClickCounts
              ? `Today: ${liveClickCounts.todayClicks} · 7d: ${liveClickCounts.last7DaysClicks} · 30d: ${liveClickCounts.last30DaysClicks}`
              : analytics.topProductName
                ? `Top: ${analytics.topProductName}`
                : 'Session click events'}
          </p>
        </div>
      </div>

      {/* Business & Affiliate Performance Section (6 New Cards + Date Filters + Charts + Product Performance) */}
      <section
        aria-label="Business and affiliate analytics overview"
        className="space-y-4"
      >
        {/* Filter Bar & Verified Affiliate Report Controls */}
        <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-[#171A2C]">
                  Affiliate Business Analytics
                </h2>
                <span
                  data-testid="overview-connection-status"
                  className="text-xs text-[#4B5563]"
                >
                  · {sourceLabel}
                </span>
              </div>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Affiliate link clicks are tracked by Trending Picks. Purchases,
                sales value, and commissions only populate from verified CSV
                imports or verified report totals.
              </p>
            </div>

            {isAuthorizedAdmin && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  aria-label="Import verified affiliate CSV report"
                  data-testid="overview-csv-input"
                  onChange={(e) => void handleOverviewCsvUpload(e)}
                  className="sr-only"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#F4A62A] text-[#171A2C] text-xs font-bold hover:bg-[#E09418] whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  Import Verified CSV
                </button>
                <button
                  type="button"
                  onClick={() => setShowManualForm((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-gray-300 bg-white text-xs font-bold text-[#171A2C] hover:bg-[#F3F4F6] whitespace-nowrap cursor-pointer"
                >
                  <IndianRupee className="w-3.5 h-3.5" aria-hidden="true" />
                  {showManualForm ? 'Close Report Form' : 'Enter Report Totals'}
                </button>
                {overviewAnalytics.hasVerifiedPurchaseConnection && (
                  <button
                    type="button"
                    onClick={onClearVerifiedReports}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-[#4B5563] hover:bg-[#F3F4F6] whitespace-nowrap cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Clear Verified
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 5 Date Filters */}
          <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Overview analytics date filter"
              className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F3F4F6]"
            >
              {DATE_FILTERS.map((filter) => (
                <button
                  key={filter.id}
                  type="button"
                  data-testid={`overview-date-${filter.id}`}
                  onClick={() => setDatePreset(filter.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                    datePreset === filter.id
                      ? 'bg-[#171A2C] text-white'
                      : 'text-[#4B5563] hover:text-[#171A2C]'
                  }`}
                >
                  {filter.label}
                </button>
              ))}
            </div>

            <span
              data-testid="overview-date-window"
              className="text-xs font-mono text-[#6B7280] tabular-nums"
            >
              {overviewAnalytics.startDate
                ? `${overviewAnalytics.startDate} to ${overviewAnalytics.endDate}`
                : `All Time through ${overviewAnalytics.endDate}`}
            </span>
          </div>

          {/* Inline Verified Manual Report Entry Form */}
          {showManualForm && isAuthorizedAdmin && (
            <form
              onSubmit={handleManualSubmit}
              data-testid="overview-manual-report-form"
              className="pt-3 border-t border-gray-100 space-y-3"
            >
              <div className="flex items-center gap-2 text-xs text-[#4B5563]">
                <Info className="w-4 h-4 text-[#D98207] shrink-0" aria-hidden="true" />
                <span>
                  Enter official figures copied from your Meesho Affiliate panel.
                  Saved entries are clearly marked as{' '}
                  <strong>Manual Verified</strong>.
                </span>
              </div>

              {manualError && (
                <div
                  role="alert"
                  className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-medium text-red-800"
                >
                  {manualError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label
                    htmlFor="manual-rpt-label"
                    className="block text-xs font-semibold text-[#171A2C] mb-1"
                  >
                    Report Reference
                  </label>
                  <input
                    id="manual-rpt-label"
                    type="text"
                    required
                    value={referenceLabel}
                    onChange={(e) => setReferenceLabel(e.target.value)}
                    className="w-full h-9 px-3 text-xs sm:text-sm border border-gray-300 rounded-lg"
                  />
                </div>

                <div>
                  <label
                    htmlFor="manual-rpt-date"
                    className="block text-xs font-semibold text-[#171A2C] mb-1"
                  >
                    Report Date
                  </label>
                  <input
                    id="manual-rpt-date"
                    type="date"
                    required
                    value={reportDate}
                    onChange={(e) => setReportDate(e.target.value)}
                    className="w-full h-9 px-3 text-xs sm:text-sm border border-gray-300 rounded-lg font-mono"
                  />
                </div>

                <div>
                  <label
                    htmlFor="manual-rpt-product"
                    className="block text-xs font-semibold text-[#171A2C] mb-1"
                  >
                    Product Attribution (Optional)
                  </label>
                  <select
                    id="manual-rpt-product"
                    value={selectedProductId}
                    onChange={(e) => setSelectedProductId(e.target.value)}
                    className="w-full h-9 px-2.5 text-xs sm:text-sm bg-white border border-gray-300 rounded-lg"
                  >
                    <option value="">All Products / Aggregate</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="manual-rpt-total"
                    className="block text-xs font-semibold text-[#171A2C] mb-1"
                  >
                    Total Orders
                  </label>
                  <input
                    id="manual-rpt-total"
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={totalOrdersInput}
                    onChange={(e) => setTotalOrdersInput(e.target.value)}
                    placeholder="e.g. 5"
                    className="w-full h-9 px-3 text-xs sm:text-sm border border-gray-300 rounded-lg tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="manual-rpt-confirmed"
                    className="block text-xs font-semibold text-[#171A2C] mb-1"
                  >
                    Confirmed Orders
                  </label>
                  <input
                    id="manual-rpt-confirmed"
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={confirmedOrdersInput}
                    onChange={(e) => setConfirmedOrdersInput(e.target.value)}
                    placeholder="e.g. 4"
                    className="w-full h-9 px-3 text-xs sm:text-sm border border-gray-300 rounded-lg tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="manual-rpt-pending"
                    className="block text-xs font-semibold text-[#171A2C] mb-1"
                  >
                    Pending Orders
                  </label>
                  <input
                    id="manual-rpt-pending"
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={pendingOrdersInput}
                    onChange={(e) => setPendingOrdersInput(e.target.value)}
                    placeholder="e.g. 1"
                    className="w-full h-9 px-3 text-xs sm:text-sm border border-gray-300 rounded-lg tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="manual-rpt-sales"
                    className="block text-xs font-semibold text-[#171A2C] mb-1"
                  >
                    Total Sales Value (₹)
                  </label>
                  <input
                    id="manual-rpt-sales"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={salesValueInput}
                    onChange={(e) => setSalesValueInput(e.target.value)}
                    placeholder="e.g. 3296"
                    className="w-full h-9 px-3 text-xs sm:text-sm border border-gray-300 rounded-lg tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="manual-rpt-commission"
                    className="block text-xs font-semibold text-[#171A2C] mb-1"
                  >
                    Commission Earned (₹)
                  </label>
                  <input
                    id="manual-rpt-commission"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={commissionEarnedInput}
                    onChange={(e) => setCommissionEarnedInput(e.target.value)}
                    placeholder="e.g. 296.64"
                    className="w-full h-9 px-3 text-xs sm:text-sm border border-gray-300 rounded-lg tabular-nums"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowManualForm(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="accent"
                  size="sm"
                  className="font-bold"
                >
                  Save Verified Report Totals
                </Button>
              </div>
            </form>
          )}
        </div>

        {/* 6 New Business Analytics Summary Cards (Same 2-Column Mobile Grid & Card Design) */}
        <div
          data-testid="overview-six-business-cards"
          className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4"
        >
          {/* 1. Total Affiliate Clicks */}
          <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#6B7280]">
                Total Affiliate Clicks
              </p>
              <MousePointerClick
                className="w-4 h-4 text-[#D98207] shrink-0"
                aria-hidden="true"
              />
            </div>
            <p
              data-testid="overview-biz-clicks"
              className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#171A2C] tabular-nums"
            >
              {overviewAnalytics.totalAffiliateClicks}
            </p>
            <p className="text-xs text-[#4B5563] mt-1 tabular-nums">
              Across {overviewAnalytics.clickedProductsCount} products · Clicks only
            </p>
          </div>

          {/* 2. Total Orders */}
          <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#6B7280]">
                Total Orders
              </p>
              <ShoppingBag
                className="w-4 h-4 text-[#171A2C] shrink-0"
                aria-hidden="true"
              />
            </div>
            {overviewAnalytics.totalOrders !== null ? (
              <>
                <p
                  data-testid="overview-biz-orders"
                  className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#171A2C] tabular-nums"
                >
                  {overviewAnalytics.totalOrders}
                </p>
                <p className="text-xs text-[#4B5563] mt-1">
                  Manually imported / verified
                </p>
              </>
            ) : (
              <>
                <p
                  data-testid="overview-biz-orders"
                  className="mt-2 text-sm sm:text-base font-bold text-[#6B7280]"
                >
                  Awaiting affiliate report
                </p>
                <p className="text-xs text-[#6B7280] mt-1">Not connected</p>
              </>
            )}
          </div>

          {/* 3. Total Sales Value */}
          <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#6B7280]">
                Total Sales Value
              </p>
              <IndianRupee
                className="w-4 h-4 text-[#171A2C] shrink-0"
                aria-hidden="true"
              />
            </div>
            {overviewAnalytics.totalSalesValue !== null ? (
              <>
                <p
                  data-testid="overview-biz-sales"
                  className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#171A2C] tabular-nums"
                >
                  {formatInrExact(overviewAnalytics.totalSalesValue)}
                </p>
                <p className="text-xs text-[#4B5563] mt-1">
                  Manually imported / verified
                </p>
              </>
            ) : (
              <>
                <p
                  data-testid="overview-biz-sales"
                  className="mt-2 text-sm sm:text-base font-bold text-[#6B7280]"
                >
                  Awaiting affiliate report
                </p>
                <p className="text-xs text-[#6B7280] mt-1">Not connected</p>
              </>
            )}
          </div>

          {/* 4. Commission Earned */}
          <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#6B7280]">
                Commission Earned
              </p>
              <BarChart3
                className="w-4 h-4 text-[#D98207] shrink-0"
                aria-hidden="true"
              />
            </div>
            {overviewAnalytics.commissionEarned !== null ? (
              <>
                <p
                  data-testid="overview-biz-commission"
                  className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#D98207] tabular-nums"
                >
                  {formatInrExact(overviewAnalytics.commissionEarned)}
                </p>
                <p className="text-xs text-[#4B5563] mt-1">
                  Manually imported / verified
                </p>
              </>
            ) : (
              <>
                <p
                  data-testid="overview-biz-commission"
                  className="mt-2 text-sm sm:text-base font-bold text-[#6B7280]"
                >
                  Awaiting affiliate report
                </p>
                <p className="text-xs text-[#6B7280] mt-1">Not connected</p>
              </>
            )}
          </div>

          {/* 5. Pending Orders */}
          <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#6B7280]">
                Pending Orders
              </p>
              <Clock
                className="w-4 h-4 text-[#D98207] shrink-0"
                aria-hidden="true"
              />
            </div>
            {overviewAnalytics.pendingOrders !== null ? (
              <>
                <p
                  data-testid="overview-biz-pending"
                  className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#171A2C] tabular-nums"
                >
                  {overviewAnalytics.pendingOrders}
                </p>
                <p className="text-xs text-[#4B5563] mt-1">
                  Awaiting confirmation
                </p>
              </>
            ) : (
              <>
                <p
                  data-testid="overview-biz-pending"
                  className="mt-2 text-sm sm:text-base font-bold text-[#6B7280]"
                >
                  Awaiting affiliate report
                </p>
                <p className="text-xs text-[#6B7280] mt-1">Not connected</p>
              </>
            )}
          </div>

          {/* 6. Confirmed Orders */}
          <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#6B7280]">
                Confirmed Orders
              </p>
              <CheckCircle2
                className="w-4 h-4 text-emerald-700 shrink-0"
                aria-hidden="true"
              />
            </div>
            {overviewAnalytics.confirmedOrders !== null ? (
              <>
                <p
                  data-testid="overview-biz-confirmed"
                  className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#171A2C] tabular-nums"
                >
                  {overviewAnalytics.confirmedOrders}
                </p>
                <p className="text-xs text-[#4B5563] mt-1">
                  Confirmed in verified report
                </p>
              </>
            ) : (
              <>
                <p
                  data-testid="overview-biz-confirmed"
                  className="mt-2 text-sm sm:text-base font-bold text-[#6B7280]"
                >
                  Awaiting affiliate report
                </p>
                <p className="text-xs text-[#6B7280] mt-1">Not connected</p>
              </>
            )}
          </div>
        </div>

        {/* Trend Chart + Product-Wise Performance Section */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
          <div className="xl:col-span-6">
            {overviewAnalytics.hasVerifiedPurchaseConnection ? (
              <SalesTrendChart points={overviewAnalytics.trendPoints} />
            ) : (
              <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 h-full flex flex-col justify-between">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#171A2C]">
                    Sales &amp; Commission Trend (₹)
                  </h3>
                  <p className="text-xs text-[#6B7280]">
                    Requires verified affiliate report or CSV import
                  </p>
                </div>
                <div className="my-4 p-5 rounded-xl bg-[#F3F4F6] text-center space-y-2">
                  <p className="text-sm font-bold text-[#171A2C]">
                    Not connected — Awaiting affiliate report
                  </p>
                  <p className="text-xs text-[#4B5563] max-w-md mx-auto leading-relaxed">
                    Trending Picks tracks {overviewAnalytics.totalAffiliateClicks}{' '}
                    outbound affiliate clicks in this window, but does not
                    invent sales or commissions from clicks. Import a verified
                    Meesho CSV report or enter verified totals to plot revenue
                    and commission trends.
                  </p>
                </div>
                <div className="text-xs text-[#6B7280] flex items-center justify-between gap-2 pt-2 border-t border-gray-100">
                  <span>Currency: Indian Rupees (₹)</span>
                  <button
                    type="button"
                    onClick={() => onNavigateSection('sales-analytics')}
                    className="inline-flex items-center gap-1 font-bold text-[#D98207] hover:underline cursor-pointer"
                  >
                    Open Full Sales Analytics
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="xl:col-span-6 bg-white rounded-2xl border border-gray-200 overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-[#171A2C]">
                  Product-Wise Performance
                </h3>
                <p className="text-xs text-[#6B7280]">
                  Top-performing products by clicks, orders, and reported sales
                </p>
              </div>
              <div
                role="group"
                aria-label="Rank top products by"
                className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#F3F4F6] text-[11px] font-semibold"
              >
                {(
                  [
                    { id: 'clicks', label: 'Clicks' },
                    { id: 'orders', label: 'Orders' },
                    { id: 'sales', label: 'Sales ₹' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setProductRankBy(mode.id)}
                    className={`px-2.5 py-1 rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                      productRankBy === mode.id
                        ? 'bg-[#171A2C] text-white'
                        : 'text-[#4B5563] hover:text-[#171A2C]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F3F4F6] text-[11px] uppercase tracking-wide text-[#6B7280]">
                  <tr>
                    <th className="px-4 py-2.5 font-bold">Product</th>
                    <th className="px-3 py-2.5 font-bold text-right">Clicks</th>
                    <th className="px-3 py-2.5 font-bold text-right">Orders</th>
                    <th className="px-4 py-2.5 font-bold text-right">
                      Reported Sales
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {topProducts.map((row) => {
                    const productObj = products.find((p) => p.id === row.productId);
                    const creatorName =
                      isOwner && dataMode === 'supabase' && productObj?.createdBy
                        ? ownerCreatorsById?.[productObj.createdBy]?.fullName ??
                          `${productObj.createdBy.slice(0, 8)}…`
                        : null;
                    return (
                    <tr key={row.productId} className="hover:bg-[#F9FAFB]">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5 min-w-[160px]">
                          <div className="w-9 h-9 shrink-0 rounded-lg overflow-hidden border border-gray-200 bg-[#F3F4F6]">
                            <ProductMedia
                              src={row.productImage}
                              alt={row.productName}
                              illustration={row.fallbackIllustration}
                              aspectClass="w-full h-full"
                            />
                          </div>
                          <div className="min-w-0">
                            {row.productSlug ? (
                              <Link
                                to={`/product/${row.productSlug}`}
                                className="font-bold text-[#171A2C] hover:underline truncate block max-w-[180px]"
                              >
                                {row.productName}
                              </Link>
                            ) : (
                              <span className="font-bold text-[#171A2C] truncate block max-w-[180px]">
                                {row.productName}
                              </span>
                            )}
                            <span className="text-[11px] text-[#6B7280]">
                              {row.category}
                              {creatorName ? ` · By ${creatorName}` : ''}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-[#171A2C] tabular-nums">
                        {row.totalClicks}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-[#171A2C] tabular-nums">
                        {overviewAnalytics.hasVerifiedPurchaseConnection
                          ? row.confirmedOrders
                          : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-[#171A2C] tabular-nums whitespace-nowrap">
                        {overviewAnalytics.hasVerifiedPurchaseConnection
                          ? formatInrExact(row.totalSalesValue)
                          : 'Awaiting report'}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Actions (Preserved) */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5">
        <h2 className="text-sm sm:text-base font-bold text-[#171A2C]">
          Quick Actions
        </h2>
        <div className="mt-3 flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="accent"
            size="md"
            onClick={onQuickAddProduct}
            className="font-bold"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Add New Product
          </Button>
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={() => onNavigateSection('categories')}
          >
            <FolderPlus className="w-4 h-4" aria-hidden="true" />
            Manage Categories
          </Button>
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={() => onNavigateSection('carousel')}
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            View Homepage Carousel
          </Button>
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={() => onNavigateSection('affiliate')}
          >
            <Link2 className="w-4 h-4" aria-hidden="true" />
            Inspect Affiliate Links &amp; Clicks
          </Button>
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={() => onNavigateSection('sales-analytics')}
          >
            <BarChart3 className="w-4 h-4" aria-hidden="true" />
            Affiliate Sales &amp; Analytics
          </Button>
        </div>
      </div>

      {/* Recent Product Activity */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-[#171A2C]">
              Recent Product Activity
            </h2>
            <p className="text-xs text-[#6B7280]">
              Latest products with independent image collections
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateSection('products')}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#D98207] hover:underline cursor-pointer"
          >
            Manage All
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
        <div className="divide-y divide-gray-100">
          {recentProducts.map((product) => (
            <div
              key={product.id}
              className="p-4 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 shrink-0 rounded-lg overflow-hidden border border-gray-200 bg-[#F3F4F6]">
                  <ProductMedia
                    src={getPrimaryProductImage(product)}
                    alt={product.name}
                    illustration={product.fallbackIllustration}
                    aspectClass="w-full h-full"
                  />
                </div>
                <div className="min-w-0">
                  <Link
                    to={`/product/${product.slug}`}
                    className="text-sm font-bold text-[#171A2C] hover:underline truncate block"
                  >
                    {product.name}
                  </Link>
                  <p className="text-xs text-[#6B7280] truncate">
                    {product.category} · {formatInr(product.price)} ·{' '}
                    {product.images.length}{' '}
                    {product.images.length === 1 ? 'image' : 'images'}
                    {isOwner && dataMode === 'supabase' && product.createdBy
                      ? ` · By ${ownerCreatorsById?.[product.createdBy]?.fullName ?? `${product.createdBy.slice(0, 8)}…`}`
                      : ''}
                  </p>
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-semibold shrink-0 ${
                  product.active
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-gray-100 text-gray-700 border border-gray-200'
                }`}
              >
                {product.active ? 'Active' : 'Draft'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
