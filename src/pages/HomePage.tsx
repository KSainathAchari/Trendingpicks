import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  ShoppingBag,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AffiliatePendingModal } from '../components/AffiliatePendingModal';
import { Button } from '../components/Button';
import { HeroProductCarousel } from '../components/HeroProductCarousel';
import { ProductCard } from '../components/ProductCard';
import { ProductMedia } from '../components/ProductMedia';
import { useCatalog } from '../context/CatalogContext';
import {
  BUNDLED_EDITORIAL_FASHION_BANNER,
  BUNDLED_EDITORIAL_LIFESTYLE_BANNER,
  BUNDLED_PROMO_ACCESSORIES_BANNER,
} from '../data/bundledSampleImages';
import type { Product } from '../types/catalog';
import {
  filterProducts,
  getRecentlyAddedProducts,
  getTrendingProducts,
  sortProducts,
} from '../utils/catalog';
import { getPrimaryProductImage } from '../utils/productImages';

const FEATURED_COLLECTIONS = [
  {
    id: 'col-women-carry',
    kicker: 'Apparel & Carry',
    title: 'Women Ethnic & Handbags',
    description:
      'Breathable cotton kurtis paired with structured cognac slings and minimalist footwear.',
    to: '/categories/women',
    cta: 'Explore Women',
    image: BUNDLED_EDITORIAL_FASHION_BANNER,
    alt: 'Editorial arrangement of woven cotton kurti and leather sling bag',
  },
  {
    id: 'col-beauty-accessories',
    kicker: 'Self-Care & Everyday',
    title: 'Beauty & Daily Accessories',
    description:
      'Botanical skincare rituals, daily hydration jars, and structured crossbody bags.',
    to: '/categories/beauty',
    cta: 'Explore Beauty',
    image: BUNDLED_PROMO_ACCESSORIES_BANNER,
    alt: 'Minimalist leather handbag, amber skincare serum bottle, and sunglasses',
  },
  {
    id: 'col-home-tech',
    kicker: 'Home & Electronics',
    title: 'Living Spaces & Wireless Audio',
    description:
      'Ribbed ceramic lamps, bamboo spice organizers, and matte wireless earbuds.',
    to: '/categories/home-living',
    cta: 'Explore Home & Living',
    image: BUNDLED_EDITORIAL_LIFESTYLE_BANNER,
    alt: 'Ribbed ceramic bedside lamp beside bamboo spice organizer',
  },
];

const HOW_IT_WORKS_STEPS = [
  {
    number: '01.',
    title: 'Discover Your Picks',
    body: 'Explore our collections, browse categories, discover trending products, and save your favorites to your Wishlist.',
    icon: Compass,
    tone: 'neutral' as const,
  },
  {
    number: '02.',
    title: 'Explore Product Details',
    body: "Find the products you love, review their details, and select the shopping option to visit the retailer's product page.",
    icon: ShoppingBag,
    tone: 'warm' as const,
  },
  {
    number: '03.',
    title: 'Shop on Meesho',
    body: 'Continue to Meesho to review the product and complete your purchase directly on its platform. Payment, order processing, shipping, and delivery are managed by Meesho.',
    icon: ExternalLink,
    tone: 'navy' as const,
  },
];

export function HomePage() {
  const {
    products,
    categories,
    categoryProductCounts,
    heroCarouselProducts,
    isLoadingCatalog,
    catalogError,
    refreshCatalog,
  } = useCatalog();
  const carouselRef = useRef<HTMLDivElement>(null);

  const [trendingCategory, setTrendingCategory] = useState('all');
  const [pendingProduct, setPendingProduct] = useState<Product | null>(null);

  const heroProducts = heroCarouselProducts;

  const activeCategories = useMemo(
    () => categories.filter((c) => c.active !== false),
    [categories],
  );

  const categoryCards = useMemo(() => {
    return activeCategories.map((category) => {
      const catProducts = products.filter(
        (p) => p.active && p.categoryId === category.id,
      );
      const coverProduct =
        catProducts.find((p) => getPrimaryProductImage(p).length > 0) ??
        catProducts[0];
      return {
        ...category,
        count: categoryProductCounts[category.id] ?? catProducts.length,
        coverImage:
          category.imageUrl?.trim() ||
          (coverProduct ? getPrimaryProductImage(coverProduct) : ''),
        coverAlt: coverProduct?.imageAlt ?? category.name,
        fallbackIllustration: coverProduct?.fallbackIllustration,
      };
    });
  }, [activeCategories, categoryProductCounts, products]);

  const trendingProducts = useMemo(() => {
    if (trendingCategory === 'all') {
      return getTrendingProducts(products, 8);
    }
    const filtered = filterProducts(products, {
      categorySlug: trendingCategory,
      searchQuery: '',
      onlyActive: true,
    });
    return sortProducts(filtered, 'featured').slice(0, 8);
  }, [products, trendingCategory]);

  const newArrivals = useMemo(
    () => getRecentlyAddedProducts(products, 4),
    [products],
  );

  const scrollCarousel = (direction: 'prev' | 'next') => {
    const container = carouselRef.current;
    if (!container) return;
    const distance = Math.max(container.clientWidth * 0.78, 300);
    container.scrollBy({
      left: direction === 'next' ? distance : -distance,
      behavior: 'smooth',
    });
  };

  return (
    <div className="bg-white">
      {/* 1. Dynamic Featured Product Hero Carousel */}
      <HeroProductCarousel
        products={heroProducts}
        isLoading={isLoadingCatalog}
        onSampleBuyClick={setPendingProduct}
      />

      {catalogError && products.length === 0 && (
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-2">
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs sm:text-sm font-medium text-amber-900">
              {catalogError}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void refreshCatalog()}
            >
              Retry Loading
            </Button>
          </div>
        </div>
      )}

      {/* 2. Shop by Category Image Tiles (8 Columns on Desktop, 4 Columns on Mobile) */}
      <section className="py-5 sm:py-8 bg-white">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-4 mb-4 sm:mb-5">
            <h2 className="text-lg sm:text-2xl font-bold tracking-tight text-[#171A2C]">
              Shop by Category
            </h2>
            <Link
              to="/categories"
              className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-[#D98207] hover:underline whitespace-nowrap"
            >
              View All
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {categoryCards.length > 0 ? (
            <div className="grid grid-cols-4 lg:grid-cols-8 gap-2.5 sm:gap-4">
              {categoryCards.map((category) => (
                <Link
                  key={category.id}
                  to={`/categories/${category.slug}`}
                  data-testid={`category-tile-${category.slug}`}
                  className="group flex flex-col items-center bg-[#F3F4F6] border border-gray-200/80 rounded-xl p-1.5 sm:p-2.5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm hover:border-[#F4A62A]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C]"
                >
                  <div className="w-full rounded-lg overflow-hidden bg-white">
                    {category.coverImage ? (
                      <ProductMedia
                        src={category.coverImage}
                        alt={category.coverAlt}
                        illustration={category.fallbackIllustration}
                        aspectClass="aspect-[4/3]"
                      />
                    ) : (
                      <div className="aspect-[4/3] w-full flex items-center justify-center bg-white text-[#171A2C]/45">
                        <ShoppingBag className="w-6 h-6" aria-hidden="true" />
                      </div>
                    )}
                  </div>
                  <span className="mt-1.5 sm:mt-2 min-h-[28px] sm:min-h-0 flex items-center justify-center text-[11px] sm:text-xs font-semibold text-[#171A2C] text-center leading-tight line-clamp-2">
                    {category.name}
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="bg-[#F3F4F6] rounded-xl border border-gray-200 p-6 text-center">
              <p className="text-sm font-medium text-[#4B5563]">
                Product categories will appear here once new collections are published.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* 3. Trending Picks (2-Col Grid on Mobile, Smooth Carousel on Desktop) */}
      <section className="py-5 sm:py-8 bg-white">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-4 mb-3 sm:mb-4">
            <div>
              <h2 className="text-lg sm:text-2xl font-bold tracking-tight text-[#171A2C]">
                Trending Picks
              </h2>
              <p className="hidden sm:block text-xs sm:text-sm text-[#4B5563] mt-0.5">
                Popular product discovery finds ready to explore and shop on Meesho.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="hidden md:flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => scrollCarousel('prev')}
                  aria-label="Previous trending picks"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-gray-300 bg-white text-[#171A2C] hover:bg-[#F3F4F6] transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollCarousel('next')}
                  aria-label="Next trending picks"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-gray-300 bg-white text-[#171A2C] hover:bg-[#F3F4F6] transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <Link
                to="/categories"
                className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-[#D98207] hover:underline whitespace-nowrap"
              >
                View All
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div
            role="group"
            aria-label="Filter trending picks by category"
            className="flex items-center gap-2 overflow-x-auto pb-2 mb-4"
          >
            <button
              type="button"
              onClick={() => {
                setTrendingCategory('all');
                carouselRef.current?.scrollTo({ left: 0, behavior: 'smooth' });
              }}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                trendingCategory === 'all'
                  ? 'bg-[#171A2C] text-white'
                  : 'bg-[#F3F4F6] text-[#171A2C] hover:bg-gray-200'
              }`}
            >
              All Trending
            </button>
            {activeCategories.map((category) => (
              <button
                key={category.id}
                type="button"
                onClick={() => {
                  setTrendingCategory(category.slug);
                  carouselRef.current?.scrollTo({ left: 0, behavior: 'smooth' });
                }}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  trendingCategory === category.slug
                    ? 'bg-[#171A2C] text-white'
                    : 'bg-[#F3F4F6] text-[#171A2C] hover:bg-gray-200'
                }`}
              >
                {category.name}
              </button>
            ))}
          </div>

          {trendingProducts.length > 0 ? (
            <div
              ref={carouselRef}
              data-testid="trending-carousel"
              className="grid grid-cols-2 gap-3 md:flex md:gap-5 md:overflow-x-auto md:snap-x md:snap-mandatory md:scroll-smooth md:pb-2"
            >
              {trendingProducts.map((product) => (
                <div
                  key={product.id}
                  className="md:w-[31%] lg:w-[23.7%] md:shrink-0 md:snap-start"
                >
                  <ProductCard
                    product={product}
                    clickSource="homepage"
                    onSampleBuyClick={setPendingProduct}
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-[#F3F4F6] rounded-xl border border-gray-200 p-8 text-center">
              <p className="text-sm font-semibold text-[#171A2C]">
                No trending picks available in this category yet
              </p>
              <div className="mt-3">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setTrendingCategory('all')}
                >
                  Show All Trending Picks
                </Button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 4. Special Offers & Discovery Strip (3-Column Horizontal Banners) */}
      <section
        aria-label="Featured collections and shopping highlights"
        className="py-5 sm:py-8 bg-white"
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-5">
            <Link
              to="/categories"
              className="group rounded-xl bg-[#171A2C] text-white p-5 flex items-center justify-between gap-4 border border-[#171A2C] hover:bg-[#232842] transition-colors"
            >
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#F4A62A]">
                  Curated Categories
                </p>
                <h3 className="mt-1 text-base sm:text-lg font-extrabold leading-snug">
                  All Trending Categories
                </h3>
                <p className="mt-1 text-xs text-gray-300">
                  Women, Men, Kids, Beauty &amp; Home
                </p>
              </div>
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-[#F4A62A] text-[#171A2C] shrink-0 group-hover:translate-x-0.5 transition-transform">
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </span>
            </Link>

            <Link
              to="/categories/home-living"
              className="group rounded-xl bg-gradient-to-r from-[#FFF5E4] to-[#FFE2B5] text-[#171A2C] p-5 flex items-center justify-between gap-4 border border-[#F4A62A]/40 hover:shadow-sm transition-shadow"
            >
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#9A5B00]">
                  Curated Highlights
                </p>
                <h3 className="mt-1 text-base sm:text-lg font-extrabold leading-snug">
                  Special Picks for Your Home
                </h3>
                <p className="mt-1 text-xs text-[#4B5563]">
                  Explore Home &amp; Living finds
                </p>
              </div>
              <span className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#F4A62A] text-[#171A2C] text-xs font-bold shrink-0">
                Explore
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </Link>

            <Link
              to="/#how-it-works"
              className="group rounded-xl bg-[#171A2C] text-white p-5 flex items-center justify-between gap-4 border border-[#171A2C] hover:bg-[#232842] transition-colors"
            >
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#F4A62A]">
                  Partner Retailers
                </p>
                <h3 className="mt-1 text-base sm:text-lg font-extrabold leading-snug">
                  Shop Directly on Meesho
                </h3>
                <p className="mt-1 text-xs text-gray-300">
                  Orders, payments &amp; delivery via Meesho
                </p>
              </div>
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-white/15 text-[#F4A62A] shrink-0 group-hover:translate-x-0.5 transition-transform">
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
              </span>
            </Link>
          </div>
        </div>
      </section>

      {/* 5. New Arrivals (2-Col Mobile, 4-Col Desktop) */}
      <section className="py-5 sm:py-8 bg-white">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-4 mb-4 sm:mb-5">
            <div>
              <h2 className="text-lg sm:text-2xl font-bold tracking-tight text-[#171A2C]">
                New Arrivals
              </h2>
              <p className="hidden sm:block text-xs sm:text-sm text-[#4B5563] mt-0.5">
                Recently added products across fashion, beauty, electronics, and home.
              </p>
            </div>
            <Link
              to="/categories"
              className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-[#D98207] hover:underline whitespace-nowrap"
            >
              View All
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {newArrivals.length > 0 ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
              {newArrivals.map((product) => (
                <ProductCard
                  key={`new-${product.id}`}
                  product={product}
                  clickSource="homepage"
                  onSampleBuyClick={setPendingProduct}
                />
              ))}
            </div>
          ) : (
            <div className="bg-[#F3F4F6] rounded-xl border border-gray-200 p-6 text-center">
              <p className="text-sm font-medium text-[#4B5563]">
                New arrivals will appear automatically once active products are published.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* 6. Featured Collections (Bright Light-Grey Cards) */}
      <section className="py-6 sm:py-10 bg-[#F3F4F6] border-y border-gray-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-4 mb-4 sm:mb-6">
            <div>
              <h2 className="text-lg sm:text-2xl font-bold tracking-tight text-[#171A2C]">
                Featured Collections
              </h2>
              <p className="hidden sm:block text-xs sm:text-sm text-[#4B5563] mt-0.5">
                Curated category edits for your everyday wardrobe and home shopping experience.
              </p>
            </div>
            <Link
              to="/categories"
              className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-[#D98207] hover:underline whitespace-nowrap"
            >
              Browse All
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
            {FEATURED_COLLECTIONS.map((collection) => (
              <Link
                key={collection.id}
                to={collection.to}
                className="group flex flex-col bg-white rounded-xl overflow-hidden border border-gray-200 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
              >
                <div className="aspect-[16/10] bg-[#F3F4F6] overflow-hidden">
                  <img
                    src={collection.image}
                    alt={collection.alt}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </div>
                <div className="p-4 sm:p-5 flex-1 flex flex-col">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-[#D98207]">
                    {collection.kicker}
                  </p>
                  <h3 className="mt-1 text-base sm:text-lg font-bold text-[#171A2C] group-hover:underline underline-offset-4">
                    {collection.title}
                  </h3>
                  <p className="mt-1.5 text-xs sm:text-sm text-[#4B5563] line-clamp-2 leading-relaxed">
                    {collection.description}
                  </p>
                  <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-[#171A2C]">
                    {collection.cta}
                    <ArrowRight className="w-3.5 h-3.5 text-[#F4A62A]" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 7. How Shopping Works & Subtle Disclosures */}
      <section
        id="how-it-works"
        className="py-10 sm:py-14 bg-white"
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="mb-6 sm:mb-8 max-w-2xl">
            <h2 className="font-display text-xl sm:text-3xl font-extrabold tracking-tight text-[#171A2C] text-balance">
              How Shopping Works
            </h2>
            <p className="mt-2 text-sm sm:text-base text-[#4B5563] leading-relaxed">
              A simple way to discover products and shop from trusted shopping platforms.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
            {HOW_IT_WORKS_STEPS.map((step) => {
              const Icon = step.icon;
              const isWarm = step.tone === 'warm';
              const isNavy = step.tone === 'navy';

              return (
                <article
                  key={step.number}
                  className={`rounded-2xl border p-5 sm:p-7 flex flex-col transition-colors ${
                    isNavy
                      ? 'bg-[#171A2C] border-[#171A2C] text-white'
                      : isWarm
                        ? 'bg-[#FFF9F0] border-[#F4A62A]/40 text-[#171A2C]'
                        : 'bg-[#F8F9FA] border-gray-200 text-[#171A2C]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-4 mb-5">
                    <span
                      className={`font-mono text-base sm:text-lg font-bold tracking-tight tabular-nums ${
                        isNavy
                          ? 'text-[#F4A62A]'
                          : isWarm
                            ? 'text-[#B45309]'
                            : 'text-[#171A2C]'
                      }`}
                    >
                      {step.number}
                    </span>
                    <span
                      className={`inline-flex items-center justify-center w-10 h-10 rounded-xl shrink-0 ${
                        isNavy
                          ? 'bg-white/10 text-[#F4A62A]'
                          : isWarm
                            ? 'bg-[#F4A62A]/20 text-[#9A5B00]'
                            : 'bg-[#E5E7EB]/70 text-[#171A2C]'
                      }`}
                    >
                      <Icon className="w-5 h-5" aria-hidden="true" />
                    </span>
                  </div>

                  <h3
                    className={`font-display text-base sm:text-lg font-bold tracking-tight ${
                      isNavy ? 'text-white' : 'text-[#171A2C]'
                    }`}
                  >
                    {step.title}
                  </h3>
                  <p
                    className={`mt-2 text-xs sm:text-sm leading-relaxed ${
                      isNavy ? 'text-gray-300' : 'text-[#4B5563]'
                    }`}
                  >
                    {step.body}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <AffiliatePendingModal
        product={pendingProduct}
        onClose={() => setPendingProduct(null)}
      />
    </div>
  );
}
