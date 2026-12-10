import { ChevronLeft, ChevronRight, Expand, ImageIcon } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type TouchEvent,
} from 'react';
import type { Product } from '../types/catalog';
import { normalizeProductImages } from '../utils/productImages';
import { FullscreenImageViewer } from './FullscreenImageViewer';
import { ProductMedia } from './ProductMedia';

interface ProductImageGalleryProps {
  productId?: string;
  images: string[];
  primaryImage?: string;
  productName: string;
  fallbackIllustration?: Product['fallbackIllustration'];
}

const SWIPE_THRESHOLD_PX = 36;

export function ProductImageGallery({
  productId,
  images,
  primaryImage,
  productName,
  fallbackIllustration,
}: ProductImageGalleryProps) {
  const galleryImages = useMemo(
    () => normalizeProductImages(primaryImage, images),
    [primaryImage, images],
  );
  const count = galleryImages.length;

  const [activeIndex, setActiveIndex] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [loadedUrls, setLoadedUrls] = useState<Record<string, boolean>>({});
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  const [mainDragOffsetPx, setMainDragOffsetPx] = useState(0);
  const [isMainDragging, setIsMainDragging] = useState(false);

  const mainTouchStartRef = useRef<{
    x: number;
    y: number;
    axis: 'pending' | 'horizontal' | 'vertical';
  } | null>(null);
  const suppressNextClickRef = useRef(false);
  const mainImgRefs = useRef<Record<string, HTMLImageElement | null>>({});
  const thumbRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);

  const gallerySignature = galleryImages.join('|');

  useEffect(() => {
    setActiveIndex(0);
    setViewerOpen(false);
    setFailedUrls({});
    setMainDragOffsetPx(0);
    setIsMainDragging(false);
  }, [productId, productName, gallerySignature]);

  const safeIndex = count === 0 ? 0 : Math.min(activeIndex, count - 1);

  const markImageLoaded = useCallback((src: string) => {
    setLoadedUrls((prev) => (prev[src] ? prev : { ...prev, [src]: true }));
  }, []);

  const markImageFailed = useCallback((src: string) => {
    setFailedUrls((prev) => (prev[src] ? prev : { ...prev, [src]: true }));
  }, []);

  // Detect cached DOM image completion and preload additional product photos cleanly
  useEffect(() => {
    const newlyLoaded: string[] = [];
    for (const src of galleryImages) {
      const el = mainImgRefs.current[src];
      if (el && el.complete && el.naturalWidth > 0 && !loadedUrls[src]) {
        newlyLoaded.push(src);
      }
    }
    if (newlyLoaded.length > 0) {
      setLoadedUrls((prev) => {
        const next = { ...prev };
        for (const src of newlyLoaded) next[src] = true;
        return next;
      });
    }
  }, [galleryImages, loadedUrls]);

  useEffect(() => {
    if (typeof window === 'undefined' || count <= 1) return;
    let active = true;
    const preloadedImages: HTMLImageElement[] = [];

    const candidateIndices = Array.from(
      new Set([
        safeIndex,
        (safeIndex + 1) % count,
        (safeIndex - 1 + count) % count,
      ]),
    );

    for (const idx of candidateIndices) {
      const src = galleryImages[idx];
      if (!src || loadedUrls[src] || failedUrls[src]) continue;
      const img = new window.Image();
      img.referrerPolicy = 'no-referrer';
      img.onload = () => {
        if (active) markImageLoaded(src);
      };
      img.onerror = () => {
        if (active) markImageFailed(src);
      };
      img.src = src;
      preloadedImages.push(img);
    }

    return () => {
      active = false;
      for (const img of preloadedImages) {
        img.onload = null;
        img.onerror = null;
      }
    };
  }, [count, safeIndex, galleryImages, loadedUrls, failedUrls, markImageLoaded, markImageFailed]);

  useEffect(() => {
    if (count > 1) {
      thumbRefs.current[safeIndex]?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'center',
      });
    }
  }, [count, safeIndex]);

  const goToIndex = useCallback(
    (index: number) => {
      if (count <= 1) return;
      const wrapped = ((index % count) + count) % count;
      setActiveIndex(wrapped);
    },
    [count],
  );

  const handlePrev = useCallback(() => {
    goToIndex(safeIndex - 1);
  }, [goToIndex, safeIndex]);

  const handleNext = useCallback(() => {
    goToIndex(safeIndex + 1);
  }, [goToIndex, safeIndex]);

  const openViewerAt = useCallback(
    (index: number, trigger?: HTMLButtonElement | null) => {
      if (trigger) {
        lastTriggerRef.current = trigger;
      }
      setActiveIndex(count === 0 ? 0 : Math.max(0, Math.min(index, count - 1)));
      setViewerOpen(true);
    },
    [count],
  );

  const closeViewer = useCallback(() => {
    setViewerOpen(false);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        lastTriggerRef.current?.focus({ preventScroll: true });
      });
    }
  }, []);

  const handleMainTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (count <= 1) return;
    const touch = event.touches[0];
    if (!touch) return;
    mainTouchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      axis: 'pending',
    };
    suppressNextClickRef.current = false;
    setIsMainDragging(true);
    setMainDragOffsetPx(0);
  };

  const handleMainTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    const start = mainTouchStartRef.current;
    if (!start || count <= 1) return;
    const touch = event.touches[0];
    if (!touch) return;

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (start.axis === 'pending') {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      start.axis = Math.abs(dx) >= Math.abs(dy) ? 'horizontal' : 'vertical';
    }

    if (start.axis === 'horizontal') {
      suppressNextClickRef.current = true;
      setMainDragOffsetPx(dx);
    }
  };

  const handleMainTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = mainTouchStartRef.current;
    mainTouchStartRef.current = null;
    setIsMainDragging(false);
    setMainDragOffsetPx(0);

    if (!start || count <= 1) return;
    const touch = event.changedTouches[0];
    if (!touch) return;

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (Math.abs(dx) >= SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy)) {
      suppressNextClickRef.current = true;
      if (dx < 0) {
        handleNext();
      } else {
        handlePrev();
      }
    }
  };

  const handleMainTouchCancel = () => {
    mainTouchStartRef.current = null;
    setIsMainDragging(false);
    setMainDragOffsetPx(0);
  };

  if (count === 0) {
    return (
      <div className="rounded-2xl overflow-hidden border border-gray-200 bg-[#F3F4F6]">
        <ProductMedia
          src=""
          alt={productName}
          illustration={fallbackIllustration}
          aspectClass="aspect-[4/3]"
        />
      </div>
    );
  }

  return (
    <div
      data-testid="product-gallery"
      data-product-id={productId}
      className="space-y-3"
    >
      {/* Main Interactive Slider Viewport */}
      <div
        data-testid="gallery-swipe-viewport"
        role="region"
        aria-roledescription={count > 1 ? 'carousel' : undefined}
        aria-label={`${productName} image gallery`}
        onTouchStart={handleMainTouchStart}
        onTouchMove={handleMainTouchMove}
        onTouchEnd={handleMainTouchEnd}
        onTouchCancel={handleMainTouchCancel}
        className="relative group rounded-2xl overflow-hidden border border-gray-200 bg-[#F3F4F6] select-none touch-pan-y"
      >
        <div
          data-testid="product-gallery-track"
          className={`flex will-change-transform ${
            isMainDragging
              ? 'transition-none'
              : 'transition-transform duration-300 ease-out motion-reduce:transition-none'
          }`}
          style={{
            transform: `translate3d(calc(-${safeIndex * 100}% + ${mainDragOffsetPx}px), 0, 0)`,
          }}
        >
          {galleryImages.map((src, idx) => {
            const altText =
              count > 1
                ? `${productName} — view ${idx + 1} of ${count}`
                : productName;
            const isFailed = Boolean(failedUrls[src]);
            const isLoaded = Boolean(loadedUrls[src]);

            return (
              <div
                key={`${src}-${idx}`}
                className="relative w-full shrink-0 aspect-[4/3] bg-[#F3F4F6] flex items-center justify-center"
              >
                {isFailed ? (
                  <ProductMedia
                    src=""
                    alt={altText}
                    illustration={fallbackIllustration}
                    aspectClass="w-full h-full aspect-[4/3]"
                  />
                ) : (
                  <>
                    {!isLoaded && (
                      <div
                        data-testid="gallery-image-loading"
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-r from-[#F3F4F6] via-[#E5E7EB]/80 to-[#F3F4F6] animate-pulse pointer-events-none"
                      />
                    )}
                    <button
                      type="button"
                      data-testid={`gallery-image-trigger-${idx}`}
                      onClick={(event) => {
                        if (suppressNextClickRef.current) {
                          suppressNextClickRef.current = false;
                          return;
                        }
                        openViewerAt(idx, event.currentTarget);
                      }}
                      aria-label={`Open full-screen viewer for ${altText}`}
                      className="relative w-full h-full flex items-center justify-center cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#171A2C]"
                    >
                      <img
                        ref={(el) => {
                          mainImgRefs.current[src] = el;
                        }}
                        src={src}
                        alt={altText}
                        draggable={false}
                        referrerPolicy="no-referrer"
                        onLoad={() => markImageLoaded(src)}
                        onError={() => markImageFailed(src)}
                        className={`w-full h-full object-contain transition-opacity duration-200 ${
                          isLoaded ? 'opacity-100' : 'opacity-0'
                        }`}
                      />
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Full-Screen Preview Button */}
        <button
          type="button"
          data-testid="gallery-expand-button"
          onClick={(event) => openViewerAt(safeIndex, event.currentTarget)}
          aria-label="Open full-screen image viewer"
          className="absolute top-3 right-3 inline-flex items-center justify-center w-9 h-9 rounded-full bg-white/90 text-[#171A2C] border border-gray-200 shadow-xs hover:bg-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C]"
        >
          <Expand className="w-4 h-4" aria-hidden="true" />
        </button>

        {/* Left / Right Arrows (when multiple images exist) */}
        {count > 1 && (
          <>
            <button
              type="button"
              onClick={handlePrev}
              aria-label="Previous product image"
              className="absolute left-2.5 bottom-3 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 inline-flex items-center justify-center w-10 h-10 rounded-full bg-white/95 text-[#171A2C] border border-gray-200 shadow-sm hover:bg-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C]"
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="Next product image"
              className="absolute left-14 bottom-3 sm:left-auto sm:right-2.5 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 inline-flex items-center justify-center w-10 h-10 rounded-full bg-white/95 text-[#171A2C] border border-gray-200 shadow-sm hover:bg-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C]"
            >
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </>
        )}

        {/* Position Indicator (1/4, 2/4, etc.) */}
        {count > 1 && (
          <div
            data-testid="gallery-counter"
            aria-live="polite"
            className="absolute bottom-3 right-3 px-2.5 py-1 rounded-md bg-[#171A2C]/85 text-white text-xs font-semibold tabular-nums"
          >
            {safeIndex + 1} / {count}
          </div>
        )}
      </div>

      {/* Single-image notice when only one product photo exists */}
      {count === 1 && (
        <p
          data-testid="single-image-notice"
          className="text-xs text-[#6B7280] flex items-center gap-1.5 px-1"
        >
          <ImageIcon className="w-3.5 h-3.5 text-[#6B7280] shrink-0" aria-hidden="true" />
          <span>Additional photos are not available for this product yet.</span>
        </p>
      )}

      {/* Interactive Position Indicator Dots */}
      {count > 1 && (
        <div
          data-testid="gallery-dots"
          role="group"
          aria-label="Gallery image position"
          className="flex items-center justify-center gap-1.5 pt-0.5"
        >
          {galleryImages.map((src, idx) => {
            const isActive = idx === safeIndex;
            return (
              <button
                key={`dot-${src}-${idx}`}
                type="button"
                aria-label={`Go to image ${idx + 1} of ${count}`}
                aria-current={isActive ? 'true' : undefined}
                onClick={() => setActiveIndex(idx)}
                className={`h-2 rounded-full transition-all duration-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C] ${
                  isActive
                    ? 'w-6 bg-[#171A2C]'
                    : 'w-2 bg-gray-300 hover:bg-gray-400'
                }`}
              />
            );
          })}
        </div>
      )}

      {/* Scrollable Thumbnail Strip Below Main Image */}
      {count > 1 && (
        <div
          data-testid="gallery-thumbnails"
          role="tablist"
          aria-label="Product image thumbnails"
          className="flex items-center gap-2.5 overflow-x-auto pb-1"
        >
          {galleryImages.map((src, idx) => {
            const isSelected = idx === safeIndex;
            const isFailed = Boolean(failedUrls[src]);

            return (
              <button
                key={`thumb-${src}-${idx}`}
                ref={(el) => {
                  thumbRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-label={`View image ${idx + 1} of ${count}`}
                onClick={() => setActiveIndex(idx)}
                className={`relative w-20 sm:w-24 shrink-0 aspect-[4/3] rounded-xl overflow-hidden bg-[#F3F4F6] border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C] ${
                  isSelected
                    ? 'border-[#171A2C] ring-2 ring-[#F4A62A]'
                    : 'border-gray-200 opacity-80 hover:opacity-100 hover:border-gray-400'
                }`}
              >
                {isFailed ? (
                  <ProductMedia
                    src=""
                    alt={`${productName} thumbnail ${idx + 1}`}
                    illustration={fallbackIllustration}
                    aspectClass="w-full h-full"
                  />
                ) : (
                  <img
                    src={src}
                    alt={`${productName} thumbnail ${idx + 1}`}
                    draggable={false}
                    referrerPolicy="no-referrer"
                    onLoad={() => markImageLoaded(src)}
                    onError={() => markImageFailed(src)}
                    className="w-full h-full object-contain"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Meesho-Style Full-Screen Product Image Viewer */}
      <FullscreenImageViewer
        isOpen={viewerOpen}
        images={galleryImages}
        activeIndex={safeIndex}
        productName={productName}
        fallbackIllustration={fallbackIllustration}
        loadedUrls={loadedUrls}
        failedUrls={failedUrls}
        onSelectIndex={setActiveIndex}
        onImageLoad={markImageLoaded}
        onImageError={markImageFailed}
        onClose={closeViewer}
      />
    </div>
  );
}
