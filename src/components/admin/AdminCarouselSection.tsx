import {
  ArrowRight,
  CheckCircle2,
  PackageCheck,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Product } from '../../types/catalog';
import { formatInr } from '../../utils/catalog';
import { getPrimaryProductImage } from '../../utils/productImages';
import { Button } from '../Button';
import { HeroProductCarousel } from '../HeroProductCarousel';
import { ProductMedia } from '../ProductMedia';

interface AdminCarouselSectionProps {
  liveCarouselProducts: Product[];
  onRefreshCarousel: () => Promise<void> | void;
  onNavigateProducts: () => void;
  onNotify: (msg: { type: 'success' | 'error'; text: string }) => void;
}

export function AdminCarouselSection({
  liveCarouselProducts,
  onRefreshCarousel,
  onNavigateProducts,
  onNotify,
}: AdminCarouselSectionProps) {
  const [previewResetKey, setPreviewResetKey] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const slideKeySignature = liveCarouselProducts.map((p) => p.id).join(',');

  useEffect(() => {
    setPreviewResetKey((k) => k + 1);
  }, [slideKeySignature]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await onRefreshCarousel();
      onNotify({
        type: 'success',
        text: 'Homepage carousel synced with the latest 5 published products.',
      });
    } catch {
      onNotify({
        type: 'error',
        text: 'Unable to refresh carousel preview right now.',
      });
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-[#171A2C]">
            Automatic Homepage Carousel
          </h2>
          <p className="text-xs text-[#6B7280]">
            Automatically displays the latest 5 published products across the Website Owner and all approved Admins (newest first). No manual selection required.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isRefreshing}
            onClick={() => void handleRefresh()}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Sync Latest 5
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onNavigateProducts}
          >
            <PackageCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Manage Products
          </Button>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#171A2C] text-white text-xs font-bold hover:bg-[#242942]"
          >
            Open Live Homepage
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Automatic Rules Callout */}
      <div className="rounded-2xl border border-[#F4A62A]/40 bg-[#FFF9F0] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#F4A62A]/20 text-[#9A5B00] shrink-0 mt-0.5">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs sm:text-sm font-bold text-[#171A2C]">
              Automatic Latest-5 Selection Active
            </p>
            <p className="text-xs text-[#4B5563] mt-0.5 leading-relaxed">
              Every newly uploaded published product immediately enters Slide #1 and rotates older products out automatically. Draft, unpublished, and deleted products are excluded from customers.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 shrink-0 self-start sm:self-center">
          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
          {liveCarouselProducts.length}/5 Live Slides
        </span>
      </div>

      {/* Live Preview inside Admin Dashboard */}
      <div
        data-testid="admin-carousel-live-preview"
        className="bg-white rounded-2xl border border-gray-200 overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2 bg-[#F3F4F6]/60">
          <div className="flex items-center gap-2">
            <SlidersHorizontal
              className="w-4 h-4 text-[#D98207]"
              aria-hidden="true"
            />
            <h3 className="text-sm font-bold text-[#171A2C]">
              Live Storefront Carousel Preview ({liveCarouselProducts.length}/5
              active slides)
            </h3>
          </div>
          <span className="text-[11px] text-[#6B7280]">
            Clicking any slide image or View Details navigates to its product
            page
          </span>
        </div>

        <div className="p-2 sm:p-4 bg-white">
          <HeroProductCarousel
            key={`preview-${previewResetKey}`}
            products={liveCarouselProducts}
            onSampleBuyClick={(product) =>
              onNotify({
                type: 'success',
                text: `"${product.name}" has no Meesho URL yet (sample preview prompt would appear on storefront).`,
              })
            }
          />
        </div>
      </div>

      {/* Ordered List of Current Live Automatic Slides */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#171A2C]">
              Latest 5 Published Products in Carousel ({liveCarouselProducts.length})
            </h3>
            <p className="text-xs text-[#6B7280]">
              Ordered newest first by creation timestamp across all approved workspaces.
            </p>
          </div>
        </div>

        {liveCarouselProducts.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#4B5563]">
            No published products are currently active. Upload and publish a product to automatically populate the Homepage Carousel.
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {liveCarouselProducts.map((product, index) => (
              <div
                key={product.id}
                data-testid={`carousel-slide-row-${product.id}`}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-7 h-7 rounded-lg bg-[#171A2C] text-[#F4A62A] text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                    {index + 1}
                  </span>
                  <div className="w-14 h-11 shrink-0 rounded-lg overflow-hidden border border-gray-200 bg-[#F3F4F6]">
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
                    <div className="flex flex-wrap items-center gap-2 mt-0.5">
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-800">
                        Live Slide #{index + 1}
                      </span>
                      <span className="text-[11px] text-[#6B7280]">
                        {product.category}
                      </span>
                      <span className="text-[11px] font-semibold text-[#171A2C] tabular-nums">
                        {formatInr(product.price)}
                      </span>
                    </div>
                  </div>
                </div>

                <Link
                  to={`/product/${product.slug}`}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#171A2C] hover:text-[#D98207] shrink-0"
                >
                  View Product
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
