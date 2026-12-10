import {
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  IndianRupee,
  MousePointerClick,
  Percent,
  RotateCcw,
  ShoppingBag,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import type {
  AffiliateOrderRecord,
  AffiliateOrderStatus,
  ClickAnalyticsEvent,
  CsvImportParseResult,
  Product,
  SalesDataOriginFilter,
  SalesReportRangePreset,
} from '../../types/catalog';
import {
  computeAffiliateSalesReport,
  formatInrExact,
  generateSampleAffiliateCsv,
} from '../../utils/affiliateSalesAnalytics';
import { ProductMedia } from '../ProductMedia';
import {
  ClickConversionChart,
  ProductPerformanceChart,
  SalesTrendChart,
} from './AffiliateCharts';

interface AdminAffiliateSalesSectionProps {
  products: Product[];
  clickEvents: ClickAnalyticsEvent[];
  affiliateOrders: AffiliateOrderRecord[];
  onImportCsv: (csvText: string) => CsvImportParseResult;
  onClearDemoOrders: () => void;
  onResetDemoOrders: () => void;
  onNotify: (msg: { type: 'success' | 'error'; text: string }) => void;
}

type ProductSortKey =
  | 'sales'
  | 'commission'
  | 'clicks'
  | 'orders'
  | 'conversion'
  | 'name';

const STATUS_DISPLAY: Record<
  AffiliateOrderStatus,
  { label: string; className: string; icon: typeof CheckCircle2 }
> = {
  confirmed: {
    label: 'Confirmed',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: CheckCircle2,
  },
  pending: {
    label: 'Pending',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: Clock,
  },
  cancelled: {
    label: 'Cancelled',
    className: 'bg-red-50 text-red-800 border-red-200',
    icon: XCircle,
  },
  returned: {
    label: 'Returned',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
    icon: RotateCcw,
  },
};

export function AdminAffiliateSalesSection({
  products,
  clickEvents,
  affiliateOrders,
  onImportCsv,
  onClearDemoOrders,
  onResetDemoOrders,
  onNotify,
}: AdminAffiliateSalesSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Date & origin filters
  const [rangePreset, setRangePreset] = useState<SalesReportRangePreset>('monthly');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - 29);
    return d.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [originFilter, setOriginFilter] = useState<SalesDataOriginFilter>('all');

  // Product table search & sort
  const [productSearch, setProductSearch] = useState('');
  const [productSort, setProductSort] = useState<ProductSortKey>('sales');

  // Order tracking search & status filter
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<
    'all' | AffiliateOrderStatus
  >('all');

  // CSV Import panel feedback
  const [importFeedback, setImportFeedback] = useState<{
    fileName: string;
    result: CsvImportParseResult;
  } | null>(null);

  const report = useMemo(
    () =>
      computeAffiliateSalesReport({
        products,
        clickEvents,
        orders: affiliateOrders,
        preset: rangePreset,
        customStart,
        customEnd,
        originFilter,
      }),
    [
      affiliateOrders,
      clickEvents,
      customEnd,
      customStart,
      originFilter,
      products,
      rangePreset,
    ],
  );

  const sortedProductRows = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return report.productRows
      .filter((row) => {
        if (!q) return true;
        return `${row.productName} ${row.productId} ${row.category} ${row.affiliateUrl}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        switch (productSort) {
          case 'commission':
            return b.commissionEarned - a.commissionEarned;
          case 'clicks':
            return b.totalClicks - a.totalClicks;
          case 'orders':
            return b.confirmedOrders - a.confirmedOrders;
          case 'conversion':
            return b.conversionRate - a.conversionRate;
          case 'name':
            return a.productName.localeCompare(b.productName);
          case 'sales':
          default:
            if (b.totalSalesValue !== a.totalSalesValue) {
              return b.totalSalesValue - a.totalSalesValue;
            }
            return b.totalClicks - a.totalClicks;
        }
      });
  }, [productSearch, productSort, report.productRows]);

  const filteredOrdersTable = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return report.filteredOrders.filter((ord) => {
      if (orderStatusFilter !== 'all' && ord.status !== orderStatusFilter) {
        return false;
      }
      if (!q) return true;
      return `${ord.orderId} ${ord.productName} ${ord.productId} ${ord.status}`
        .toLowerCase()
        .includes(q);
    });
  }, [orderSearch, orderStatusFilter, report.filteredOrders]);

  const processCsvUploadText = (csvText: string, fileName: string) => {
    const result = onImportCsv(csvText);
    setImportFeedback({ fileName, result });
    if (result.error) {
      onNotify({ type: 'error', text: result.error });
      return;
    }
    onNotify({
      type: result.validOrders.length > 0 ? 'success' : 'error',
      text:
        result.validOrders.length > 0
          ? `Imported ${result.validOrders.length} affiliate order${result.validOrders.length === 1 ? '' : 's'} from ${fileName}. Skipped ${result.duplicateOrderIds.length} duplicate(s).`
          : `No new orders added from ${fileName} (${result.duplicateOrderIds.length} duplicate, ${result.invalidRows.length} invalid).`,
    });
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      onNotify({
        type: 'error',
        text: 'CSV file exceeds 5 MB limit.',
      });
      return;
    }
    const text = await file.text();
    processCsvUploadText(text, file.name);
  };

  const handleDownloadTemplateCsv = () => {
    const csv = generateSampleAffiliateCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'meesho-affiliate-report-template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Date Filter + Data Origin Filter Bar */}
      <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Sales report time period"
              className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F3F4F6]"
            >
              {(
                [
                  { id: 'daily', label: 'Daily' },
                  { id: 'weekly', label: 'Weekly' },
                  { id: 'monthly', label: 'Monthly' },
                  { id: 'custom', label: 'Custom Range' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`range-preset-${tab.id}`}
                  onClick={() => setRangePreset(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                    rangePreset === tab.id
                      ? 'bg-[#171A2C] text-white'
                      : 'text-[#4B5563] hover:text-[#171A2C]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {rangePreset === 'custom' && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs font-semibold text-[#4B5563] flex items-center gap-1.5">
                  From
                  <input
                    type="date"
                    aria-label="Custom start date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="h-8 px-2 text-xs bg-white border border-gray-300 rounded-lg font-mono"
                  />
                </label>
                <label className="text-xs font-semibold text-[#4B5563] flex items-center gap-1.5">
                  To
                  <input
                    type="date"
                    aria-label="Custom end date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="h-8 px-2 text-xs bg-white border border-gray-300 rounded-lg font-mono"
                  />
                </label>
              </div>
            )}

            <span
              data-testid="active-date-window"
              className="text-xs font-mono text-[#6B7280] tabular-nums"
            >
              {report.startDate} to {report.endDate}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="analytics-origin-filter"
              className="text-xs font-semibold text-[#6B7280]"
            >
              Order Source:
            </label>
            <select
              id="analytics-origin-filter"
              value={originFilter}
              onChange={(e) =>
                setOriginFilter(e.target.value as SalesDataOriginFilter)
              }
              className="h-8 px-2.5 text-xs font-semibold bg-[#F3F4F6] border border-gray-200 rounded-lg text-[#171A2C]"
            >
              <option value="all">All (Demo Sample + Imported CSV)</option>
              <option value="imported_csv">Imported CSV Reports Only</option>
              <option value="demo_sample">Demo Sample Data Only</option>
            </select>
            {report.demoOrderCount > 0 ? (
              <button
                type="button"
                onClick={onClearDemoOrders}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-[#171A2C] hover:bg-[#F3F4F6] whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                Clear Demo Orders
              </button>
            ) : (
              <button
                type="button"
                onClick={onResetDemoOrders}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-[#171A2C] hover:bg-[#F3F4F6] whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Restore Demo Orders
              </button>
            )}
          </div>
      </div>

      {/* Dashboard Summary Cards: Clicks vs Attributed Orders */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white rounded-2xl border border-gray-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#6B7280]">
                Affiliate Link Clicks
              </p>
              <MousePointerClick
                className="w-4 h-4 text-[#171A2C] shrink-0"
                aria-hidden="true"
              />
            </div>
            <p
              data-testid="sales-kpi-clicks"
              className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#171A2C] tabular-nums"
            >
              {report.summary.totalClicks}
            </p>
            <p className="text-xs text-[#6B7280] mt-1">
              Outbound clicks only · Not orders
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#6B7280]">
                Confirmed Purchases
              </p>
              <ShoppingBag
                className="w-4 h-4 text-emerald-700 shrink-0"
                aria-hidden="true"
              />
            </div>
            <p
              data-testid="sales-kpi-confirmed"
              className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#171A2C] tabular-nums"
            >
              {report.summary.confirmedOrders}
            </p>
            <p className="text-xs text-[#6B7280] mt-1">
              Attributed Meesho orders
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#6B7280]">
                Total Sales Value (₹)
              </p>
              <IndianRupee
                className="w-4 h-4 text-[#171A2C] shrink-0"
                aria-hidden="true"
              />
            </div>
            <p
              data-testid="sales-kpi-revenue"
              className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#171A2C] tabular-nums"
            >
              {formatInrExact(report.summary.totalSalesValue)}
            </p>
            <p className="text-xs text-[#6B7280] mt-1">
              Confirmed order value total
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#6B7280]">
                Commission Earned (₹)
              </p>
              <BarChart3
                className="w-4 h-4 text-[#D98207] shrink-0"
                aria-hidden="true"
              />
            </div>
            <p
              data-testid="sales-kpi-commission"
              className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#D98207] tabular-nums"
            >
              {formatInrExact(report.summary.totalCommissionEarned)}
            </p>
            <p className="text-xs text-[#6B7280] mt-1">
              Confirmed report payout
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          <div className="bg-white rounded-2xl border border-gray-200 p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#6B7280]">
                Click-to-Purchase Conversion
              </p>
              <p
                data-testid="sales-kpi-conversion"
                className="mt-1 text-xl sm:text-2xl font-extrabold text-[#171A2C] tabular-nums"
              >
                {report.summary.conversionRate.toFixed(1)}%
              </p>
              <p className="text-xs text-[#6B7280] mt-0.5 tabular-nums">
                {report.summary.confirmedOrders} confirmed /{' '}
                {report.summary.totalClicks} clicks
              </p>
            </div>
            <Percent
              className="w-5 h-5 text-[#171A2C] shrink-0"
              aria-hidden="true"
            />
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#6B7280]">
                Pending Orders
              </p>
              <p
                data-testid="sales-kpi-pending"
                className="mt-1 text-xl sm:text-2xl font-extrabold text-[#171A2C] tabular-nums"
              >
                {report.summary.pendingOrders}
              </p>
              <p className="text-xs text-[#6B7280] mt-0.5 tabular-nums">
                {formatInrExact(report.summary.pendingSalesValue)} awaiting
                confirmation
              </p>
            </div>
            <Clock
              className="w-5 h-5 text-amber-700 shrink-0"
              aria-hidden="true"
            />
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#6B7280]">
                Cancelled or Returned Orders
              </p>
              <p
                data-testid="sales-kpi-cancelled-returned"
                className="mt-1 text-xl sm:text-2xl font-extrabold text-[#171A2C] tabular-nums"
              >
                {report.summary.cancelledOrReturnedOrders}
              </p>
              <p className="text-xs text-[#6B7280] mt-0.5 tabular-nums">
                {report.summary.cancelledOrders} cancelled ·{' '}
                {report.summary.returnedOrders} returned
              </p>
            </div>
            <XCircle
              className="w-5 h-5 text-red-700 shrink-0"
              aria-hidden="true"
            />
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-7">
          <SalesTrendChart points={report.trendPoints} />
        </div>
        <div className="xl:col-span-5">
          <ProductPerformanceChart rows={report.productRows} />
        </div>
      </div>

      <ClickConversionChart rows={report.productRows} />

      {/* CSV Affiliate Report Importer & Validation */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#171A2C] flex items-center gap-2">
              <FileSpreadsheet
                className="w-4 h-4 text-[#D98207]"
                aria-hidden="true"
              />
              Import Official Meesho Affiliate CSV Report
            </h3>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Upload CSV exports with <code className="font-mono">order_id</code>,{' '}
              <code className="font-mono">product_id</code> /{' '}
              <code className="font-mono">product_name</code>,{' '}
              <code className="font-mono">order_date</code>,{' '}
              <code className="font-mono">order_status</code>,{' '}
              <code className="font-mono">sales_amount</code>, and{' '}
              <code className="font-mono">commission_amount</code>. Duplicate
              order IDs are automatically rejected.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              aria-label="Upload affiliate orders CSV file"
              data-testid="csv-report-file-input"
              onChange={(e) => void handleFileChange(e)}
              className="sr-only"
            />
            <button
              type="button"
              onClick={handleDownloadTemplateCsv}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-[#171A2C] hover:bg-[#F3F4F6] whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Download Sample CSV
            </button>
            <button
              type="button"
              onClick={() =>
                processCsvUploadText(
                  generateSampleAffiliateCsv(),
                  'sample-meesho-export.csv',
                )
              }
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-[#171A2C] hover:bg-[#F3F4F6] whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              Test Sample CSV Import
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#F4A62A] text-[#171A2C] text-xs font-bold hover:bg-[#E09418] whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Upload CSV File
            </button>
          </div>
        </div>

        {importFeedback && (
          <div
            data-testid="csv-import-feedback"
            role={importFeedback.result.error ? 'alert' : 'status'}
            className={`rounded-xl border px-4 py-3 text-xs space-y-1.5 ${
              importFeedback.result.error
                ? 'bg-red-50 border-red-200 text-red-900'
                : 'bg-[#F3F4F6] border-gray-200 text-[#171A2C]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold">
                Import Summary ({importFeedback.fileName}):{' '}
                {importFeedback.result.error
                  ? importFeedback.result.error
                  : `${importFeedback.result.validOrders.length} imported · ${importFeedback.result.duplicateOrderIds.length} duplicate skipped · ${importFeedback.result.invalidRows.length} invalid`}
              </p>
              <button
                type="button"
                onClick={() => setImportFeedback(null)}
                className="text-xs font-semibold underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
            {importFeedback.result.duplicateOrderIds.length > 0 && (
              <p className="text-amber-900">
                <AlertTriangle
                  className="w-3.5 h-3.5 inline mr-1 -mt-0.5"
                  aria-hidden="true"
                />
                Duplicate order IDs prevented:{' '}
                <span className="font-mono">
                  {importFeedback.result.duplicateOrderIds.join(', ')}
                </span>
              </p>
            )}
            {importFeedback.result.invalidRows.length > 0 && (
              <ul className="list-disc pl-5 text-red-800 space-y-0.5">
                {importFeedback.result.invalidRows.slice(0, 5).map((issue) => (
                  <li key={`${issue.rowNumber}-${issue.reason}`}>
                    Row {issue.rowNumber}
                    {issue.orderId ? ` (${issue.orderId})` : ''}: {issue.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Product-wise Performance Table */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#171A2C]">
              Product-wise Affiliate Performance ({sortedProductRows.length})
            </h3>
            <p className="text-xs text-[#6B7280]">
              Clicks reflect outbound links; orders, sales, and commissions come
              only from attributed report records.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="Search product or ID..."
              aria-label="Search product performance table"
              className="h-9 px-3 text-xs sm:text-sm bg-[#F3F4F6] border border-gray-200 rounded-lg focus:bg-white focus:outline-none focus:border-[#171A2C] w-full sm:w-52"
            />
            <div className="inline-flex items-center gap-1.5">
              <ArrowUpDown
                className="w-3.5 h-3.5 text-[#6B7280]"
                aria-hidden="true"
              />
              <select
                aria-label="Sort product performance by"
                value={productSort}
                onChange={(e) => setProductSort(e.target.value as ProductSortKey)}
                className="h-9 px-2.5 text-xs font-semibold bg-[#F3F4F6] border border-gray-200 rounded-lg text-[#171A2C]"
              >
                <option value="sales">Sort: Sales Value (₹)</option>
                <option value="commission">Sort: Commission (₹)</option>
                <option value="orders">Sort: Confirmed Orders</option>
                <option value="clicks">Sort: Total Clicks</option>
                <option value="conversion">Sort: Conversion Rate</option>
                <option value="name">Sort: Product Name</option>
              </select>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-[#F3F4F6] text-[11px] uppercase tracking-wide text-[#6B7280]">
              <tr>
                <th className="px-4 py-3 font-bold">Product</th>
                <th className="px-4 py-3 font-bold">Product ID</th>
                <th className="px-4 py-3 font-bold">Meesho Affiliate Link</th>
                <th className="px-4 py-3 font-bold text-right">Clicks</th>
                <th className="px-4 py-3 font-bold text-right">Confirmed</th>
                <th className="px-4 py-3 font-bold text-right">Sales Value</th>
                <th className="px-4 py-3 font-bold text-right">Commission</th>
                <th className="px-4 py-3 font-bold text-right">Conv. Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {sortedProductRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-8 text-center text-xs sm:text-sm text-[#6B7280]"
                  >
                    No products match your search query.
                  </td>
                </tr>
              ) : (
                sortedProductRows.map((row) => (
                  <tr
                    key={row.productId}
                    data-testid={`product-perf-row-${row.productId}`}
                    className="hover:bg-[#F9FAFB] transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3 min-w-[200px]">
                        <div className="w-10 h-10 shrink-0 rounded-lg overflow-hidden border border-gray-200 bg-[#F3F4F6]">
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
                              className="font-bold text-[#171A2C] hover:underline block truncate max-w-[220px]"
                            >
                              {row.productName}
                            </Link>
                          ) : (
                            <span className="font-bold text-[#171A2C] block truncate max-w-[220px]">
                              {row.productName}
                            </span>
                          )}
                          <span className="text-[11px] text-[#6B7280]">
                            {row.category}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#4B5563] whitespace-nowrap">
                      {row.productId}
                    </td>
                    <td className="px-4 py-3 max-w-[210px]">
                      {row.affiliateUrl.trim() ? (
                        <a
                          href={row.affiliateUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-xs text-[#171A2C] underline truncate block"
                        >
                          {row.affiliateUrl}
                        </a>
                      ) : (
                        <span className="text-xs text-[#6B7280]">
                          Pending Meesho URL
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-[#171A2C] tabular-nums">
                      {row.totalClicks}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-[#171A2C] tabular-nums">
                      {row.confirmedOrders}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-[#171A2C] tabular-nums whitespace-nowrap">
                      {formatInrExact(row.totalSalesValue)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-[#D98207] tabular-nums whitespace-nowrap">
                      {formatInrExact(row.commissionEarned)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-[#171A2C] tabular-nums">
                      {row.conversionRate.toFixed(1)}%
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Affiliate Order Tracking Table */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#171A2C]">
              Affiliate Order Tracking ({filteredOrdersTable.length})
            </h3>
            <p className="text-xs text-[#6B7280]">
              Orders from official CSV imports and clearly labelled sample
              report records
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Filter orders by status"
              className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#F3F4F6]"
            >
              {(
                ['all', 'confirmed', 'pending', 'cancelled', 'returned'] as const
              ).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setOrderStatusFilter(status)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold capitalize whitespace-nowrap cursor-pointer transition-colors ${
                    orderStatusFilter === status
                      ? 'bg-[#171A2C] text-white'
                      : 'text-[#4B5563] hover:text-[#171A2C]'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>

            <input
              type="search"
              value={orderSearch}
              onChange={(e) => setOrderSearch(e.target.value)}
              placeholder="Search order ID or product..."
              aria-label="Search affiliate orders"
              className="h-9 px-3 text-xs sm:text-sm bg-[#F3F4F6] border border-gray-200 rounded-lg focus:bg-white focus:outline-none focus:border-[#171A2C] w-full sm:w-52"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-[#F3F4F6] text-[11px] uppercase tracking-wide text-[#6B7280]">
              <tr>
                <th className="px-4 py-3 font-bold">Order / Ref ID</th>
                <th className="px-4 py-3 font-bold">Product</th>
                <th className="px-4 py-3 font-bold">Order Date</th>
                <th className="px-4 py-3 font-bold">Status</th>
                <th className="px-4 py-3 font-bold text-right">Sales Amount</th>
                <th className="px-4 py-3 font-bold text-right">Commission</th>
                <th className="px-4 py-3 font-bold">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredOrdersTable.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-5 py-8 text-center text-xs sm:text-sm text-[#6B7280]"
                  >
                    No attributed affiliate orders found for the current filter.
                    Upload an official CSV report above to inspect real order
                    metrics.
                  </td>
                </tr>
              ) : (
                filteredOrdersTable.map((order) => {
                  const statusMeta = STATUS_DISPLAY[order.status];
                  const StatusIcon = statusMeta.icon;
                  return (
                    <tr
                      key={order.id}
                      data-testid={`affiliate-order-row-${order.orderId}`}
                      className="hover:bg-[#F9FAFB] transition-colors"
                    >
                      <td className="px-4 py-3 font-mono text-xs font-bold text-[#171A2C] whitespace-nowrap">
                        {order.orderId}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#171A2C] truncate max-w-[230px]">
                          {order.productName}
                        </p>
                        <p className="text-[11px] font-mono text-[#6B7280]">
                          {order.productId}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#4B5563] tabular-nums whitespace-nowrap">
                        {order.orderDate}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${statusMeta.className}`}
                        >
                          <StatusIcon className="w-3 h-3" aria-hidden="true" />
                          {statusMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-[#171A2C] tabular-nums whitespace-nowrap">
                        {formatInrExact(order.salesAmount)}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-[#D98207] tabular-nums whitespace-nowrap">
                        {formatInrExact(order.commissionAmount)}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#4B5563] whitespace-nowrap">
                        {order.dataOrigin === 'imported_csv'
                          ? 'Imported CSV'
                          : 'Sample Demo'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
