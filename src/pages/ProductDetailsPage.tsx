import { ArrowLeft, Check, ExternalLink, Heart, Info, Loader2, Star } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AffiliatePendingModal } from '../components/AffiliatePendingModal';
import { Button, ButtonLink, ExternalButtonLink } from '../components/Button';
import { ProductCard } from '../components/ProductCard';
import { ProductImageGallery } from '../components/ProductImageGallery';
import { useCatalog } from '../context/CatalogContext';
import { useWishlist } from '../context/WishlistContext';
import { useResolvedProductDetail } from '../hooks/useCatalogQueries';
import type { Product } from '../types/catalog';
import {
  buildProductSlug,
  calculateDiscountPercent,
  formatInr,
  isValidAffiliateUrl,
} from '../utils/catalog';

export function ProductDetailsPage() {
  const { slug } = useParams<{ slug: string }>();
  const { dataMode, products, categories, recordSessionAffiliateClick } = useCatalog();
  const { isWishlisted, toggleWishlist } = useWishlist();
  const [pendingProduct, setPendingProduct] = useState<Product | null>(null);

  const { product, relatedProducts, isLoadingDetail } = useResolvedProductDetail(slug, {
    dataMode,
    localProducts: products,
  });

  if (isLoadingDetail && !product) {
    return (
      <section className="max-w-3xl mx-auto px-4 sm:px-6 py-24 text-center">
        <Loader2 className="w-8 h-8 text-[#F4A62A] animate-spin mx-auto mb-3" aria-hidden="true" />
        <p className="text-sm font-medium text-[#4B5563]">
          Loading product details...
        </p>
      </section>
    );
  }

  if (!product) {
    return (
      <section className="max-w-3xl mx-auto px-4 sm:px-6 py-20 text-center">
        <h1 className="text-2xl sm:text-3xl font-bold text-[#171A2C]">
          Product not found
        </h1>
        <p className="mt-3 text-sm sm:text-base text-[#4B5563]">
          This listing is currently unavailable. Return to the catalog to browse
          available picks.
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <ButtonLink to="/categories" variant="primary" size="md">
            Browse Categories
          </ButtonLink>
          <ButtonLink to="/" variant="outline" size="md">
            Back to Home
          </ButtonLink>
        </div>
      </section>
    );
  }

  const saved = isWishlisted(product.id);
  const discount = calculateDiscountPercent(product.price, product.originalPrice);
  const cleanAffiliateUrl = product.affiliateUrl.trim();
  const hasAffiliateUrl =
    cleanAffiliateUrl.length > 0 && isValidAffiliateUrl(cleanAffiliateUrl).valid;
  const matchedCategory = categories.find((c) => c.id === product.categoryId);
  const categorySlug =
    matchedCategory?.slug ??
    (buildProductSlug(product.category) || product.categoryId.replace(/^cat-/, ''));

  return (
    <div className="bg-white pb-20 md:pb-0">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
        <nav aria-label="Breadcrumb" className="text-xs text-[#6B7280] mb-6">
          <ol className="flex flex-wrap items-center gap-2">
            <li>
              <Link to="/" className="hover:text-[#171A2C]">
                Home
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link
                to={`/categories/${categorySlug}`}
                className="hover:text-[#171A2C]"
              >
                {product.category}
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li className="font-medium text-[#171A2C] truncate max-w-[240px]">
              {product.name}
            </li>
          </ol>
        </nav>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          {/* Left Sticky Gallery */}
          <div className="lg:col-span-6 lg:sticky lg:top-28">
            <ProductImageGallery
              key={product.id}
              productId={product.id}
              images={product.images}
              primaryImage={product.image}
              productName={product.imageAlt || product.name}
              fallbackIllustration={product.fallbackIllustration}
            />
          </div>

          {/* Right Contiguous Affiliate & Details Module */}
          <div className="lg:col-span-6">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280]">
              <Link
                to={`/categories/${categorySlug}`}
                className="font-semibold text-[#171A2C] hover:underline"
              >
                {product.category}
              </Link>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-[#4B5563]">
                {product.isSample ? 'Preview Item' : 'Curated Pick'}
              </span>
              {!product.isSample && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 tabular-nums text-[#171A2C]">
                    <Star
                      className="w-3.5 h-3.5 fill-[#F4A62A] text-[#F4A62A]"
                      aria-hidden="true"
                    />
                    {product.rating.toFixed(1)}
                  </span>
                </>
              )}
            </div>

            <h1 className="mt-3 text-2xl sm:text-3xl font-extrabold tracking-tight text-[#171A2C] text-balance">
              {product.name}
            </h1>

            <div className="mt-4 flex items-baseline gap-3 tabular-nums">
              <span className="text-3xl font-extrabold text-[#171A2C]">
                {formatInr(product.price)}
              </span>
              {!product.isSample && product.originalPrice && discount && (
                <>
                  <span className="text-base text-[#6B7280] line-through">
                    {formatInr(product.originalPrice)}
                  </span>
                  <span className="text-sm font-bold text-[#15803D]">
                    Save {discount}%
                  </span>
                </>
              )}
            </div>

            <p className="mt-4 text-sm sm:text-base text-[#4B5563] leading-relaxed">
              {product.description}
            </p>

            {/* Primary Meesho Affiliate Redirect + Wishlist Action */}
            <div className="mt-6 p-5 rounded-xl bg-[#F3F4F6] border border-gray-200 space-y-4">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                {hasAffiliateUrl ? (
                  <ExternalButtonLink
                    href={product.affiliateUrl}
                    variant="accent"
                    size="lg"
                    onClick={() =>
                      recordSessionAffiliateClick(product.id, 'product_details')
                    }
                    className="flex-1"
                  >
                    Buy on Meesho
                    <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  </ExternalButtonLink>
                ) : (
                  <Button
                    variant="accent"
                    size="lg"
                    className="flex-1"
                    onClick={() => setPendingProduct(product)}
                  >
                    Buy on Meesho
                    <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  </Button>
                )}

                <Button
                  variant="outline"
                  size="lg"
                  onClick={() => toggleWishlist(product.id)}
                  aria-pressed={saved}
                  className="bg-white"
                >
                  <Heart
                    className={`w-4 h-4 ${
                      saved
                        ? 'fill-[#F4A62A] text-[#F4A62A]'
                        : 'text-[#171A2C]'
                    }`}
                    aria-hidden="true"
                  />
                  {saved ? 'Saved in Wishlist' : 'Save to Wishlist'}
                </Button>
              </div>

              {!hasAffiliateUrl && (
                <div className="flex items-start gap-2.5 text-xs text-[#4B5563] leading-relaxed">
                  <Info
                    className="w-4 h-4 text-[#171A2C] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>
                    Preview item: an external shopping link is not attached to this preview listing.
                  </span>
                </div>
              )}
            </div>

            {/* Product Information Grid */}
            <div className="mt-8 pt-6 border-t border-gray-200">
              <h2 className="text-sm font-bold text-[#171A2C]">
                Product Information
              </h2>
              <dl className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
                <div className="flex justify-between sm:block py-2 border-b border-gray-100">
                  <dt className="text-xs text-[#6B7280]">Category</dt>
                  <dd className="font-medium text-[#171A2C] sm:mt-0.5">
                    {product.category}
                  </dd>
                </div>
                <div className="flex justify-between sm:block py-2 border-b border-gray-100">
                  <dt className="text-xs text-[#6B7280]">Listing Status</dt>
                  <dd className="font-medium text-[#171A2C] sm:mt-0.5">
                    {product.isSample ? 'Catalog Preview' : 'Available on Meesho'}
                  </dd>
                </div>
                <div className="flex justify-between sm:block py-2 border-b border-gray-100">
                  <dt className="text-xs text-[#6B7280]">Checkout &amp; Delivery</dt>
                  <dd className="font-medium text-[#171A2C] sm:mt-0.5">
                    Handled by Meesho
                  </dd>
                </div>
                <div className="flex justify-between sm:block py-2 border-b border-gray-100">
                  <dt className="text-xs text-[#6B7280]">Product ID</dt>
                  <dd className="font-mono text-xs text-[#171A2C] tabular-nums sm:mt-1">
                    {product.id}
                  </dd>
                </div>
              </dl>
            </div>

            {product.highlights.length > 0 && (
              <div className="mt-8 pt-6 border-t border-gray-200">
                <h2 className="text-sm font-bold text-[#171A2C]">
                  Key Product Highlights
                </h2>
                <ul className="mt-3 space-y-2.5">
                  {product.highlights.map((highlight, idx) => (
                    <li
                      key={`${product.id}-hl-${idx}`}
                      className="flex items-start gap-2.5 text-sm text-[#4B5563]"
                    >
                      <Check
                        className="w-4 h-4 text-[#F4A62A] shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>{highlight}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-8 pt-6 border-t border-gray-200 flex items-center justify-between gap-4 text-xs text-[#6B7280]">
              <Link
                to="/categories"
                className="inline-flex items-center gap-1.5 font-medium text-[#171A2C] hover:underline"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Back to Catalog
              </Link>
              <span className="tabular-nums">Updated {product.updatedAt}</span>
            </div>
          </div>
        </div>

        {/* Related Picks */}
        {relatedProducts.length > 0 && (
          <section className="mt-16 pt-12 border-t border-gray-200">
            <div className="flex items-end justify-between gap-4 mb-6">
              <div>
                <p className="text-xs font-semibold tracking-wide text-[#F4A62A] mb-1">
                  Continue Exploring
                </p>
                <h2 className="text-xl sm:text-2xl font-bold text-[#171A2C]">
                  Related Picks for You
                </h2>
              </div>
              <Link
                to={`/categories/${categorySlug}`}
                className="text-xs font-semibold text-[#171A2C] hover:underline whitespace-nowrap"
              >
                More in {product.category}
              </Link>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-6">
              {relatedProducts.map((item) => (
                <ProductCard
                  key={item.id}
                  product={item}
                  clickSource="related_picks"
                  onSampleBuyClick={setPendingProduct}
                />
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Compact Sticky Bottom Bar on Mobile (well under 15% viewport height) */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-gray-200 px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-[#6B7280] truncate">{product.name}</p>
          <p className="text-base font-bold text-[#171A2C] tabular-nums">
            {formatInr(product.price)}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => toggleWishlist(product.id)}
            aria-pressed={saved}
            aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'}
            className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-gray-300 bg-white text-[#171A2C] cursor-pointer"
          >
            <Heart
              className={`w-4 h-4 ${
                saved ? 'fill-[#F4A62A] text-[#F4A62A]' : 'text-[#171A2C]'
              }`}
              aria-hidden="true"
            />
          </button>
          {hasAffiliateUrl ? (
            <ExternalButtonLink
              href={product.affiliateUrl}
              variant="accent"
              size="md"
              onClick={() =>
                recordSessionAffiliateClick(
                  product.id,
                  'product_details_mobile',
                )
              }
            >
              Buy on Meesho
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </ExternalButtonLink>
          ) : (
            <Button
              variant="accent"
              size="md"
              onClick={() => setPendingProduct(product)}
            >
              Buy on Meesho
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      <AffiliatePendingModal
        product={pendingProduct}
        onClose={() => setPendingProduct(null)}
      />
    </div>
  );
}
