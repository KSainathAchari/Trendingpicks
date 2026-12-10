import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  MousePointerClick,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  AdminRole,
  ClickAnalyticsSummary,
  Product,
} from '../../types/catalog';
import { isValidAffiliateUrl } from '../../utils/catalog';
import { getPrimaryProductImage } from '../../utils/productImages';
import { ProductMedia } from '../ProductMedia';

interface AdminAffiliateSectionProps {
  products: Product[];
  analytics: ClickAnalyticsSummary;
  isOwner?: boolean;
  ownerCreatorsById?: Record<
    string,
    { fullName: string; email: string; role: AdminRole }
  >;
  onRecordTestClick: (productId: string, source?: string) => void;
  onNotify: (msg: { type: 'success' | 'error'; text: string }) => void;
}

export function AdminAffiliateSection({
  products,
  analytics,
  isOwner = false,
  ownerCreatorsById,
  onRecordTestClick,
  onNotify,
}: AdminAffiliateSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const configuredProducts = useMemo(
    () => products.filter((p) => p.affiliateUrl.trim().length > 0),
    [products],
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products
      .filter((p) => {
        if (!q) return true;
        return `${p.name} ${p.category} ${p.affiliateUrl}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        const clicksA = analytics.byProduct[a.id]?.totalClicks ?? 0;
        const clicksB = analytics.byProduct[b.id]?.totalClicks ?? 0;
        if (clicksB !== clicksA) return clicksB - clicksA;
        return Number(Boolean(b.affiliateUrl.trim())) - Number(Boolean(a.affiliateUrl.trim()));
      });
  }, [analytics.byProduct, products, searchQuery]);

  const handleCopyUrl = async (product: Product) => {
    const url = product.affiliateUrl.trim();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(product.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === product.id ? null : prev)), 2200);
      onNotify({
        type: 'success',
        text: `Copied exact Meesho URL for "${product.name}".`,
      });
    } catch {
      onNotify({
        type: 'error',
        text: 'Clipboard copy is blocked by browser permissions in this frame.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg sm:text-xl font-extrabold text-[#171A2C]">
          Affiliate Links &amp; Click Analytics
        </h2>
        <p className="text-xs text-[#6B7280]">
          Validate official Meesho affiliate URLs, copy or test outbound
          redirects, and monitor product-wise &amp; date-wise click counts.
        </p>
      </div>

      {/* Transparent Disclosure */}
      <div className="rounded-xl bg-[#FFF5E4] border border-[#F4A62A]/50 px-4 py-3 text-xs text-[#7C4700] flex items-start gap-2.5">
        <Link2 className="w-4 h-4 shrink-0 mt-0.5 text-[#D98207]" aria-hidden="true" />
        <p>
          Click counts reflect outbound <strong>Buy on Meesho</strong> link
          telemetry. Trending Picks does not invent affiliate links or estimate
          Meesho commission earnings.
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-gray-200 p-4">
          <p className="text-xs font-medium text-[#6B7280]">
            Configured Meesho Links
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#171A2C] tabular-nums">
            {configuredProducts.length} / {products.length}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-gray-200 p-4">
          <p className="text-xs font-medium text-[#6B7280]">
            Total Tracked Clicks
          </p>
          <p
            data-testid="affiliate-total-clicks"
            className="mt-1.5 text-2xl font-extrabold text-[#171A2C] tabular-nums"
          >
            {analytics.totalClicks}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-gray-200 p-4">
          <p className="text-xs font-medium text-[#6B7280]">
            Top Clicked Product
          </p>
          <p className="mt-1.5 text-sm font-bold text-[#171A2C] truncate">
            {analytics.topProductName ?? '—'}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-gray-200 p-4">
          <p className="text-xs font-medium text-[#6B7280]">
            Date Report Buckets
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#171A2C] tabular-nums">
            {analytics.byDate.length}
          </p>
        </div>
      </div>

      {/* Affiliate Link Registry & Redirect Tester */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#171A2C]">
              Product Affiliate URLs &amp; Click Counts
            </h3>
            <p className="text-xs text-[#6B7280]">
              Every redirect opens the exact unmodified admin-entered URL.
            </p>
          </div>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search affiliate links..."
            aria-label="Search affiliate links"
            className="h-9 px-3 text-xs sm:text-sm bg-[#F3F4F6] border border-gray-200 rounded-lg focus:bg-white focus:outline-none focus:border-[#171A2C] w-full sm:w-64"
          />
        </div>

        <div className="divide-y divide-gray-100">
          {filteredProducts.map((product) => {
            const rawUrl = product.affiliateUrl.trim();
            const hasUrl = rawUrl.length > 0;
            const check = isValidAffiliateUrl(rawUrl);
            const clicks = analytics.byProduct[product.id]?.totalClicks ?? 0;

            return (
              <div
                key={product.id}
                data-testid={`affiliate-row-${product.id}`}
                className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <div className="w-12 h-12 shrink-0 rounded-xl overflow-hidden border border-gray-200 bg-[#F3F4F6]">
                    <ProductMedia
                      src={getPrimaryProductImage(product)}
                      alt={product.name}
                      illustration={product.fallbackIllustration}
                      aspectClass="w-full h-full"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/product/${product.slug}`}
                        className="text-sm font-bold text-[#171A2C] hover:underline truncate"
                      >
                        {product.name}
                      </Link>
                      {hasUrl && check.valid && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 text-[11px] font-semibold">
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          Valid HTTPS
                        </span>
                      )}
                      {hasUrl && !check.valid && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-50 text-red-800 text-[11px] font-semibold">
                          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                          Invalid URL
                        </span>
                      )}
                      {!hasUrl && (
                        <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-600 text-[11px] font-semibold">
                          Sample (No link attached)
                        </span>
                      )}
                      {isOwner && product.createdBy && (
                        <span className="px-2 py-0.5 rounded bg-[#171A2C]/5 text-[#171A2C] text-[11px] font-semibold">
                          By{' '}
                          {ownerCreatorsById?.[product.createdBy]?.fullName ??
                            `${product.createdBy.slice(0, 8)}…`}
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-mono text-[#6B7280] mt-0.5 break-all">
                      {hasUrl ? rawUrl : 'Pending official Meesho affiliate link'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span
                    data-testid={`affiliate-product-clicks-${product.id}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F3F4F6] text-xs font-bold text-[#171A2C] tabular-nums"
                  >
                    <MousePointerClick
                      className="w-3.5 h-3.5 text-[#D98207]"
                      aria-hidden="true"
                    />
                    {clicks} {clicks === 1 ? 'click' : 'clicks'}
                  </span>

                  {hasUrl && check.valid && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleCopyUrl(product)}
                        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-[#171A2C] hover:bg-[#F3F4F6] cursor-pointer"
                      >
                        {copiedId === product.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            Copy Link
                          </>
                        )}
                      </button>

                      <a
                        href={rawUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid={`test-redirect-${product.id}`}
                        onClick={() =>
                          onRecordTestClick(product.id, 'admin_test_redirect')
                        }
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#F4A62A] text-[#171A2C] text-xs font-bold hover:bg-[#E09418]"
                      >
                        Test Redirect
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Date-Wise Click Report & Recent Events */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 bg-white rounded-2xl border border-gray-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#D98207]" aria-hidden="true" />
            <h3 className="text-sm sm:text-base font-bold text-[#171A2C]">
              Date-Wise Click Report
            </h3>
          </div>
          {analytics.byDate.length === 0 ? (
            <p className="p-6 text-sm text-[#4B5563]">
              No date-wise click activity recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-[#F3F4F6] text-[11px] uppercase tracking-wide text-[#6B7280]">
                  <tr>
                    <th className="px-5 py-2.5 font-bold">Date (UTC)</th>
                    <th className="px-5 py-2.5 font-bold">Clicks</th>
                    <th className="px-5 py-2.5 font-bold">Products Clicked</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {analytics.byDate.map((row) => (
                    <tr key={row.date} data-testid={`date-report-${row.date}`}>
                      <td className="px-5 py-3 font-mono font-semibold text-[#171A2C] tabular-nums">
                        {row.date}
                      </td>
                      <td className="px-5 py-3 font-bold text-[#171A2C] tabular-nums">
                        {row.totalClicks}
                      </td>
                      <td className="px-5 py-3 text-[#4B5563] tabular-nums">
                        {row.uniqueProducts}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-white rounded-2xl border border-gray-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100">
            <h3 className="text-sm sm:text-base font-bold text-[#171A2C]">
              Recent Outbound Click Events
            </h3>
          </div>
          <div className="divide-y divide-gray-100 max-h-[340px] overflow-y-auto">
            {analytics.recentEvents.slice(0, 15).map((ev) => (
              <div
                key={ev.id}
                className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-[#171A2C] truncate">
                    {ev.productName}
                  </p>
                  <p className="text-[#6B7280] mt-0.5">
                    Source: <span className="font-mono">{ev.source}</span>
                  </p>
                </div>
                <span className="font-mono text-[11px] text-[#6B7280] shrink-0 tabular-nums">
                  {ev.clickedAt.slice(0, 16).replace('T', ' ')}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
