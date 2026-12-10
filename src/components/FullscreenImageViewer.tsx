import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type TouchEvent,
} from 'react';
import { createPortal } from 'react-dom';
import type { Product } from '../types/catalog';
import { ProductMedia } from './ProductMedia';

export interface FullscreenImageViewerProps {
  isOpen: boolean;
  images: string[];
  activeIndex: number;
  productName: string;
  fallbackIllustration?: Product['fallbackIllustration'];
  loadedUrls: Record<string, boolean>;
  failedUrls: Record<string, boolean>;
  onSelectIndex: (index: number) => void;
  onImageLoad: (src: string) => void;
  onImageError: (src: string) => void;
  onClose: () => void;
}

const SWIPE_THRESHOLD_PX = 40;

export function FullscreenImageViewer({
  isOpen,
  images,
  activeIndex,
  productName,
  fallbackIllustration,
  loadedUrls,
  failedUrls,
  onSelectIndex,
  onImageLoad,
  onImageError,
  onClose,
}: FullscreenImageViewerProps) {
  const count = images.length;
  const safeIndex = count === 0 ? 0 : Math.max(0, Math.min(activeIndex, count - 1));

  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const viewerRef = useRef<HTMLDivElement>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const stageImgRefs = useRef<Record<string, HTMLImageElement | null>>({});
  const thumbRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const touchStartRef = useRef<{
    x: number;
    y: number;
    axis: 'pending' | 'horizontal' | 'vertical';
  } | null>(null);

  const goToIndex = useCallback(
    (index: number) => {
      if (count <= 1) return;
      const wrapped = ((index % count) + count) % count;
      onSelectIndex(wrapped);
    },
    [count, onSelectIndex],
  );

  const handlePrev = useCallback(() => {
    goToIndex(safeIndex - 1);
  }, [goToIndex, safeIndex]);

  const handleNext = useCallback(() => {
    goToIndex(safeIndex + 1);
  }, [goToIndex, safeIndex]);

  // Reset drag state whenever the viewer opens or closes
  useEffect(() => {
    if (!isOpen) {
      setDragOffsetPx(0);
      setIsDragging(false);
      touchStartRef.current = null;
    }
  }, [isOpen]);

  // Preload and mark already-cached images as loaded
  useEffect(() => {
    if (!isOpen || count === 0) return;
    for (const src of images) {
      const el = stageImgRefs.current[src];
      if (el && el.complete && el.naturalWidth > 0 && !loadedUrls[src]) {
        onImageLoad(src);
      }
    }
  }, [isOpen, count, images, loadedUrls, onImageLoad]);

  // Keep the active bottom thumbnail centered in view
  useEffect(() => {
    if (!isOpen || count <= 1) return;
    thumbRefs.current[safeIndex]?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'center',
    });
  }, [isOpen, count, safeIndex]);

  // Prevent background page scrolling while preserving exact product page scroll position
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }

    const savedScrollY = window.scrollY;
    const html = document.documentElement;
    const body = document.body;

    const prevHtmlOverflow = html.style.overflow;
    const prevHtmlOverscroll = html.style.overscrollBehavior;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyOverscroll = body.style.overscrollBehavior;
    const prevBodyPaddingRight = body.style.paddingRight;

    const scrollbarWidth = Math.max(0, window.innerWidth - html.clientWidth);
    const computedPaddingRight = Number.parseFloat(
      window.getComputedStyle(body).paddingRight || '0',
    );

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    if (scrollbarWidth > 0) {
      body.style.paddingRight = `${computedPaddingRight + scrollbarWidth}px`;
    }

    const focusTimer = window.requestAnimationFrame(() => {
      backButtonRef.current?.focus({ preventScroll: true });
    });

    const preventBackgroundTouchScroll = (event: globalThis.TouchEvent) => {
      if (event.touches.length > 1) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-testid="fullscreen-viewer-thumbnails"]')) {
        return;
      }
      event.preventDefault();
    };

    const viewerEl = viewerRef.current;
    viewerEl?.addEventListener('touchmove', preventBackgroundTouchScroll, {
      passive: false,
    });

    return () => {
      window.cancelAnimationFrame(focusTimer);
      viewerEl?.removeEventListener('touchmove', preventBackgroundTouchScroll);
      html.style.overflow = prevHtmlOverflow;
      html.style.overscrollBehavior = prevHtmlOverscroll;
      body.style.overflow = prevBodyOverflow;
      body.style.overscrollBehavior = prevBodyOverscroll;
      body.style.paddingRight = prevBodyPaddingRight;

      if (Math.abs(window.scrollY - savedScrollY) > 1) {
        window.scrollTo({
          top: savedScrollY,
          behavior: 'instant' as ScrollBehavior,
        });
      }
    };
  }, [isOpen]);

  // Keyboard navigation: Escape, ArrowLeft, ArrowRight, Home, End
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handlePrev();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleNext();
      } else if (event.key === 'Home' && count > 1) {
        event.preventDefault();
        onSelectIndex(0);
      } else if (event.key === 'End' && count > 1) {
        event.preventDefault();
        onSelectIndex(count - 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, count, onClose, handlePrev, handleNext, onSelectIndex]);

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (count <= 1) return;
    const touch = event.touches[0];
    if (!touch) return;
    touchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      axis: 'pending',
    };
    setIsDragging(true);
    setDragOffsetPx(0);
  };

  const handleTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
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
      setDragOffsetPx(dx);
    }
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    setIsDragging(false);
    setDragOffsetPx(0);

    if (!start || count <= 1) return;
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
    }
  };

  const handleTouchCancel = () => {
    touchStartRef.current = null;
    setIsDragging(false);
    setDragOffsetPx(0);
  };

  if (!isOpen || count === 0 || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      ref={viewerRef}
      data-testid="fullscreen-image-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={`${productName} full-screen image viewer`}
      className="fixed inset-0 z-[100] h-[100dvh] w-full bg-white text-[#171A2C] flex flex-col select-none overscroll-contain"
    >
      {/* Top Bar: Visible Top-Left Back/Close Button, Product Title & Position Counter */}
      <header className="shrink-0 bg-white border-b border-gray-100 pt-[env(safe-area-inset-top)]">
        <div className="h-14 sm:h-16 px-3 sm:px-6 flex items-center justify-between gap-3">
          <button
            ref={backButtonRef}
            type="button"
            data-testid="fullscreen-viewer-back"
            onClick={onClose}
            aria-label="Back to product page"
            className="inline-flex items-center justify-center gap-1.5 min-w-[44px] min-h-[44px] px-2.5 sm:px-3.5 rounded-full bg-white text-[#171A2C] border border-gray-200 hover:bg-[#F3F4F6] active:bg-gray-200 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C]"
          >
            <ArrowLeft className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="text-sm font-semibold">Back</span>
          </button>

          <p className="text-xs sm:text-sm font-medium text-[#4B5563] truncate text-center flex-1 min-w-0">
            {productName}
          </p>

          {count > 1 ? (
            <span
              data-testid="fullscreen-viewer-counter"
              aria-live="polite"
              className="text-xs sm:text-sm font-semibold text-[#171A2C] tabular-nums min-w-[44px] text-right whitespace-nowrap shrink-0"
            >
              {safeIndex + 1} / {count}
            </span>
          ) : (
            <span className="w-11 shrink-0" aria-hidden="true" />
          )}
        </div>
      </header>

      {/* Main Large Central Image Viewport (Swipeable, Original Aspect Ratio, No Cropping) */}
      <div
        data-testid="fullscreen-viewer-stage"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        className="relative flex-1 min-h-0 w-full bg-white overflow-hidden flex items-center touch-none"
      >
        <div
          data-testid="fullscreen-viewer-track"
          className={`flex w-full h-full will-change-transform ${
            isDragging
              ? 'transition-none'
              : 'transition-transform duration-300 ease-out motion-reduce:transition-none'
          }`}
          style={{
            transform: `translate3d(calc(-${safeIndex * 100}% + ${dragOffsetPx}px), 0, 0)`,
          }}
        >
          {images.map((src, idx) => {
            const altText =
              count > 1
                ? `${productName} — full view ${idx + 1} of ${count}`
                : `${productName} — full view`;
            const isFailed = Boolean(failedUrls[src]);
            const isLoaded = Boolean(loadedUrls[src]);

            return (
              <div
                key={`fs-slide-${src}-${idx}`}
                className="relative w-full h-full shrink-0 flex items-center justify-center p-3 sm:p-6 md:p-10 bg-white"
              >
                {isFailed ? (
                  <div className="w-full max-w-md aspect-[4/3] rounded-xl overflow-hidden border border-gray-100">
                    <ProductMedia
                      src=""
                      alt={altText}
                      illustration={fallbackIllustration}
                      aspectClass="w-full h-full"
                    />
                  </div>
                ) : (
                  <>
                    {!isLoaded && (
                      <div
                        data-testid="fullscreen-image-loading"
                        aria-hidden="true"
                        className="absolute inset-6 sm:inset-12 rounded-2xl bg-[#F3F4F6] animate-pulse pointer-events-none"
                      />
                    )}
                    <img
                      ref={(el) => {
                        stageImgRefs.current[src] = el;
                      }}
                      src={src}
                      alt={altText}
                      draggable={false}
                      referrerPolicy="no-referrer"
                      loading="eager"
                      decoding="async"
                      onLoad={() => onImageLoad(src)}
                      onError={() => onImageError(src)}
                      className={`max-w-full max-h-full w-auto h-auto object-contain select-none transition-opacity duration-200 ${
                        isLoaded ? 'opacity-100' : 'opacity-0'
                      }`}
                    />
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Previous / Next Navigation Buttons (Multi-image only) */}
        {count > 1 && (
          <>
            <button
              type="button"
              data-testid="fullscreen-viewer-prev"
              onClick={handlePrev}
              aria-label="Previous image"
              className="absolute left-2.5 sm:left-5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-11 h-11 rounded-full bg-white/95 text-[#171A2C] border border-gray-200 shadow-sm hover:bg-[#F3F4F6] active:scale-95 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C]"
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="fullscreen-viewer-next"
              onClick={handleNext}
              aria-label="Next image"
              className="absolute right-2.5 sm:right-5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-11 h-11 rounded-full bg-white/95 text-[#171A2C] border border-gray-200 shadow-sm hover:bg-[#F3F4F6] active:scale-95 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C]"
            >
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {/* Bottom Thumbnail Strip (Only rendered when multiple images exist for this product) */}
      {count > 1 && (
        <footer className="shrink-0 bg-white border-t border-gray-100 px-3 sm:px-6 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <div
            data-testid="fullscreen-viewer-thumbnails"
            role="tablist"
            aria-label="Product images"
            className="flex items-center justify-start sm:justify-center gap-2.5 overflow-x-auto overscroll-x-contain touch-pan-x max-w-full py-0.5"
          >
            {images.map((src, idx) => {
              const isSelected = idx === safeIndex;
              const isFailed = Boolean(failedUrls[src]);

              return (
                <button
                  key={`fs-thumb-${src}-${idx}`}
                  ref={(el) => {
                    thumbRefs.current[idx] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-label={`View image ${idx + 1} of ${count}`}
                  onClick={() => onSelectIndex(idx)}
                  className={`relative w-14 h-14 sm:w-16 sm:h-16 md:w-[72px] md:h-[72px] rounded-xl overflow-hidden bg-white p-0.5 shrink-0 cursor-pointer transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C] ${
                    isSelected
                      ? 'border-2 border-[#171A2C] ring-2 ring-[#F4A62A]/45 opacity-100'
                      : 'border border-gray-200 opacity-65 hover:opacity-100 hover:border-gray-400'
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
                      onError={() => onImageError(src)}
                      className="w-full h-full object-contain rounded-[9px] bg-[#F9FAFB]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </footer>
      )}
    </div>,
    document.body,
  );
}
