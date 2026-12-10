import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type TouchEvent,
} from 'react';
import { Link } from 'react-router-dom';
import { useCatalog } from '../context/CatalogContext';
import type { Product } from '../types/catalog';
import {
  calculateDiscountPercent,
  formatInr,
  isValidAffiliateUrl,
} from '../utils/catalog';
import { getPrimaryProductImage } from '../utils/productImages';
import { Button, ButtonLink, ExternalButtonLink } from './Button';
import { ProductMedia } from './ProductMedia';

interface HeroProductCarouselProps {
  products: Product[];
  isLoading?: boolean;
  onSampleBuyClick: (product: Product) => void;
}

const AUTO_SLIDE_INTERVAL_MS = 4000;
const SWIPE_THRESHOLD_PX = 40;

export function HeroProductCarousel({
  products,
  isLoading = false,
  onSampleBuyClick,
}: HeroProductCarouselProps) {
  const { recordSessionAffiliateClick } = useCatalog();
  const slides = useMemo(() => products.slice(0, 5), [products]);
  const slideCount = slides.length;

  const [activeIndex, setActiveIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isTouchActive, setIsTouchActive] = useState(false);
  const [interactionTick, setInteractionTick] = useState(0);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setActiveIndex((prev) =>
      slideCount === 0 ? 0 : Math.min(prev, slideCount - 1),
    );
  }, [slideCount]);

  const safeIndex = slideCount === 0 ? 0 : Math.min(activeIndex, slideCount - 1);

  const goToSlide = useCallback(
    (index: number) => {
      if (slideCount <= 1) return;
      const wrapped = ((index % slideCount) + slideCount) % slideCount;
      setActiveIndex(wrapped);
      setInteractionTick((tick) => tick + 1);
    },
    [slideCount],
  );

  const handleNext = useCallback(() => {
    if (slideCount <= 1) return;
    setActiveIndex((prev) => (prev + 1) % slideCount);
    setInteractionTick((tick) => tick + 1);
  }, [slideCount]);

  const handlePrev = useCallback(() => {
    if (slideCount <= 1) return;
    setActiveIndex((prev) => (prev - 1 + slideCount) % slideCount);
    setInteractionTick((tick) => tick + 1);
  }, [slideCount]);

  useEffect(() => {
    if (slideCount <= 1 || isHovered || isFocused || isTouchActive) {
      return;
    }

    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slideCount);
    }, AUTO_SLIDE_INTERVAL_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [slideCount, isHovered, isFocused, isTouchActive, interactionTick]);

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (slideCount <= 1) return;
    const touch = event.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    setIsTouchActive(true);
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    setIsTouchActive(false);

    if (!start || slideCount <= 1) return;
    const touch = event.changedTouches[0];
    if (!touch) return;

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (Math.abs(dx) >= SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) {
        handleNext();
      } else {
        handlePrev();
      }
    } else {
      setInteractionTick((tick) => tick + 1);
    }
  };

  const handleTouchCancel = () => {
    touchStartRef.current = null;
    setIsTouchActive(false);
  };

  const handleFocus = (event: FocusEvent<HTMLDivElement>) => {
    try {
      if (event.target.matches(':focus-visible')) {
        setIsFocused(true);
      }
    } catch {
      // Ignore selector errors on non-element targets
    }
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsFocused(false);
    }
  };

  if (isLoading && slideCount === 0) {
    return (
      <section
        aria-label="Featured products loading"
        className="bg-white pt-3 pb-4 sm:pt-5 sm:pb-6"
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="rounded-2xl border border-gray-200 bg-gradient-to-r from-[#FFF9F0] via-[#FDF5E8] to-[#F3F4F6] min-h-[300px] sm:min-h-[340px] p-6 sm:p-10 animate-pulse flex flex-col justify-center gap-4">
            <div className="h-5 w-36 rounded bg-[#F4A62A]/25" />
            <div className="h-9 w-2/3 max-w-md rounded bg-gray-200" />
            <div className="h-4 w-1/2 max-w-sm rounded bg-gray-200" />
            <div className="flex gap-3 mt-2">
              <div className="h-10 w-36 rounded-lg bg-[#F4A62A]/40" />
              <div className="h-10 w-32 rounded-lg bg-white border border-gray-200" />
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (slideCount === 0) {
    return (
      <section
        aria-label="Trending Picks promotional banner"
        className="bg-white pt-3 pb-4 sm:pt-5 sm:pb-6"
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div
            data-testid="hero-carousel-empty"
            className="rounded-2xl overflow-hidden bg-gradient-to-r from-[#FFF9F0] via-[#FDECD2] to-[#F7DBAD] border border-[#F4A62A]/30 px-5 py-7 sm:px-10 sm:py-11 lg:px-12"
          >
            <div className="max-w-2xl">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-[#9A5B00] uppercase">
                <Sparkles className="w-3.5 h-3.5 text-[#F4A62A]" aria-hidden="true" />
                Trending Picks · Discover. Explore. Shop.
              </span>
              <h1 className="mt-2.5 text-2xl sm:text-4xl font-extrabold tracking-tight text-[#171A2C] leading-[1.15]">
                Fresh Curated Picks Coming Soon
              </h1>
              <p className="mt-2.5 text-sm sm:text-base text-[#374151] leading-relaxed">
                Featured products are currently being updated. Explore our categories or see how Trending Picks connects your shopping experience to partner retailers like Meesho.
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <ButtonLink
                  to="/categories"
                  variant="accent"
                  size="md"
                  className="font-bold sm:min-h-11 sm:px-6"
                >
                  <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                  Explore Categories
                </ButtonLink>
                <ButtonLink
                  to="/#how-it-works"
                  variant="outline"
                  size="md"
                  className="bg-white/90 sm:min-h-11"
                >
                  How It Works
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </ButtonLink>
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Latest featured products showcase"
      className="bg-white pt-3 pb-4 sm:pt-5 sm:pb-6"
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div
          role="region"
          aria-roledescription="carousel"
          aria-label="Latest featured products"
          data-testid="hero-carousel"
          data-active-index={safeIndex}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchCancel}
          className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#FFF9F0] via-[#FDF5E8] to-[#F3F4F6] border border-gray-200 shadow-xs"
        >
          {/* Sliding Horizontal Track */}
          <div
            data-testid="hero-carousel-track"
            className="flex transition-transform duration-500 ease-out will-change-transform"
            style={{ transform: `translateX(-${safeIndex * 100}%)` }}
          >
            {slides.map((product, idx) => {
              const isCurrent = idx === safeIndex;
              const cleanAffiliateUrl = product.affiliateUrl.trim();
              const hasAffiliateUrl =
                cleanAffiliateUrl.length > 0 &&
                isValidAffiliateUrl(cleanAffiliateUrl).valid;
              const discount = !product.isSample
                ? calculateDiscountPercent(product.price, product.originalPrice)
                : null;
              const HeadingTag = isCurrent ? 'h1' : 'h2';

              return (
                <article
                  key={product.id}
                  data-testid="hero-carousel-slide"
                  aria-hidden={!isCurrent}
                  className="w-full shrink-0"
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-4 sm:gap-6 lg:gap-8 p-4 sm:p-7 lg:p-10">
                    {/* Product Image */}
                    <div className="order-1 md:order-2 md:col-span-5">
                      <Link
                        to={`/product/${product.slug}`}
                        tabIndex={isCurrent ? 0 : -1}
                        className="block mx-auto w-full max-w-[340px] md:max-w-none rounded-xl overflow-hidden bg-white border border-gray-200/90 shadow-xs hover:border-[#F4A62A] transition-colors"
                      >
                        <ProductMedia
                          src={getPrimaryProductImage(product)}
                          alt={product.imageAlt || product.name}
                          illustration={product.fallbackIllustration}
                          aspectClass="aspect-[4/3]"
                          loading={idx === 0 || isCurrent ? 'eager' : 'lazy'}
                        />
                      </Link>
                    </div>

                    {/* Product Details & Affiliate CTA */}
                    <div className="order-2 md:order-1 md:col-span-7 flex flex-col justify-center min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#F4A62A]/20 text-[11px] sm:text-xs font-bold uppercase tracking-wider text-[#9A5B00]">
                          {product.category}
                        </span>
                        <span className="text-[11px] sm:text-xs font-medium text-[#6B7280]">
                          {product.isSample ? 'Preview Item' : 'Featured Pick'}
                        </span>
                      </div>

                      <HeadingTag className="mt-2 sm:mt-2.5 text-xl sm:text-3xl lg:text-[2.25rem] font-extrabold tracking-tight text-[#171A2C] leading-[1.16] line-clamp-2 text-balance">
                        <Link
                          to={`/product/${product.slug}`}
                          tabIndex={isCurrent ? 0 : -1}
                          className="hover:underline underline-offset-4"
                        >
                          {product.name}
                        </Link>
                      </HeadingTag>

                      <div className="mt-2.5 flex items-baseline flex-wrap gap-2.5">
                        <span className="text-xl sm:text-2xl font-extrabold text-[#171A2C] tabular-nums">
                          {formatInr(product.price)}
                        </span>
                        {discount && product.originalPrice && (
                          <>
                            <span className="text-sm text-[#6B7280] line-through tabular-nums">
                              {formatInr(product.originalPrice)}
                            </span>
                            <span className="text-xs font-bold text-[#15803D]">
                              {discount}% OFF
                            </span>
                          </>
                        )}
                      </div>

                      <p className="mt-2 text-xs sm:text-sm md:text-base text-[#4B5563] leading-relaxed line-clamp-2 max-w-xl">
                        {product.description}
                      </p>

                      <div className="mt-4 sm:mt-5 flex flex-wrap items-center gap-2.5 sm:gap-3">
                        {hasAffiliateUrl ? (
                          <ExternalButtonLink
                            href={product.affiliateUrl}
                            variant="accent"
                            size="md"
                            tabIndex={isCurrent ? 0 : -1}
                            onClick={() =>
                              recordSessionAffiliateClick(
                                product.id,
                                'hero_carousel',
                              )
                            }
                            className="font-bold sm:min-h-11 sm:px-6"
                          >
                            Buy on Meesho
                            <ExternalLink className="w-4 h-4" aria-hidden="true" />
                          </ExternalButtonLink>
                        ) : (
                          <Button
                            variant="accent"
                            size="md"
                            tabIndex={isCurrent ? 0 : -1}
                            className="font-bold sm:min-h-11 sm:px-6"
                            onClick={() => onSampleBuyClick(product)}
                          >
                            Buy on Meesho
                            <ExternalLink className="w-4 h-4" aria-hidden="true" />
                          </Button>
                        )}

                        <ButtonLink
                          to={`/product/${product.slug}`}
                          variant="outline"
                          size="md"
                          tabIndex={isCurrent ? 0 : -1}
                          className="bg-white/95 sm:min-h-11"
                        >
                          View Details
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </ButtonLink>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Carousel Controls Bar (Hidden when only 1 product is active) */}
          {slideCount > 1 && (
            <div className="px-4 sm:px-7 lg:px-10 py-3 border-t border-gray-200/80 bg-white/75 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div
                  role="tablist"
                  aria-label="Featured products pagination"
                  className="flex items-center gap-2"
                >
                  {slides.map((product, idx) => (
                    <button
                      key={`dot-${product.id}`}
                      type="button"
                      role="tab"
                      aria-selected={idx === safeIndex}
                      aria-label={`Show product ${idx + 1}: ${product.name}`}
                      onClick={() => goToSlide(idx)}
                      className={`h-2.5 rounded-full transition-all duration-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C] ${
                        idx === safeIndex
                          ? 'w-7 bg-[#F4A62A]'
                          : 'w-2.5 bg-[#171A2C]/25 hover:bg-[#171A2C]/50'
                      }`}
                    />
                  ))}
                </div>
                <span className="text-xs font-semibold text-[#4B5563] tabular-nums">
                  {safeIndex + 1} / {slideCount}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrev}
                  aria-label="Previous featured product"
                  className="inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white border border-gray-300 text-[#171A2C] hover:bg-[#F3F4F6] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C]"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  aria-label="Next featured product"
                  className="inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white border border-gray-300 text-[#171A2C] hover:bg-[#F3F4F6] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C]"
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
