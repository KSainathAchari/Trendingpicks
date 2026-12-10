import { memo, useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import type { Product } from '../types/catalog';
import { getCardThumbnailUrl } from '../utils/productImages';

interface ProductMediaProps {
  src: string;
  alt: string;
  illustration?: Product['fallbackIllustration'];
  aspectClass?: string;
  className?: string;
  loading?: 'lazy' | 'eager';
}

function StudioIllustration({
  illustration,
  alt,
}: {
  illustration?: Product['fallbackIllustration'];
  alt: string;
}) {
  if (illustration === 'ceramic-vase') {
    return (
      <div
        role="img"
        aria-label={alt}
        className="w-full h-full flex items-center justify-center bg-[#F3F4F6] p-6"
      >
        <svg viewBox="0 0 240 180" className="w-full h-full max-w-[220px]" fill="none">
          <rect x="24" y="138" width="192" height="12" rx="4" fill="#E5E7EB" />
          <path
            d="M120 42C109 42 103 48 103 58C103 66 86 78 86 106C86 126 99 138 120 138C141 138 154 126 154 106C154 78 137 66 137 58C137 48 131 42 120 42Z"
            fill="#FFFFFF"
            stroke="#171A2C"
            strokeWidth="2.5"
          />
          <ellipse cx="120" cy="43" rx="14" ry="4" fill="#F4A62A" fillOpacity="0.35" stroke="#171A2C" strokeWidth="2" />
          <circle cx="106" cy="96" r="2" fill="#9CA3AF" />
          <circle cx="132" cy="112" r="2" fill="#9CA3AF" />
          <circle cx="115" cy="120" r="1.5" fill="#9CA3AF" />
          <circle cx="127" cy="86" r="1.5" fill="#9CA3AF" />
          <path d="M120 42C120 28 132 22 140 18" stroke="#171A2C" strokeWidth="2" strokeLinecap="round" />
          <ellipse cx="143" cy="17" rx="5" ry="3" transform="rotate(-25 143 17)" fill="#F4A62A" />
        </svg>
      </div>
    );
  }

  return (
    <div
      role="img"
      aria-label={alt}
      className="w-full h-full flex flex-col items-center justify-center gap-2 bg-[#F3F4F6] text-[#171A2C]/60 p-6 text-center"
    >
      <Package className="w-8 h-8 text-[#171A2C]/45" aria-hidden="true" />
      <span className="text-xs font-medium text-[#4B5563] line-clamp-2 max-w-[180px]">
        {alt}
      </span>
    </div>
  );
}

export const ProductMedia = memo(function ProductMedia({
  src,
  alt,
  illustration,
  aspectClass = 'aspect-[4/3]',
  className = '',
  loading = 'lazy',
}: ProductMediaProps) {
  const [hasError, setHasError] = useState(false);
  const resolvedSrc = getCardThumbnailUrl(src);

  useEffect(() => {
    setHasError(false);
  }, [resolvedSrc]);

  const showImage = Boolean(resolvedSrc) && !hasError;

  return (
    <div
      className={`relative overflow-hidden bg-[#F3F4F6] ${aspectClass} ${className}`}
    >
      {showImage ? (
        <img
          src={resolvedSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          loading={loading}
          decoding="async"
          fetchPriority={loading === 'eager' ? 'high' : 'auto'}
          onError={() => setHasError(true)}
          className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
        />
      ) : (
        <StudioIllustration illustration={illustration} alt={alt} />
      )}
    </div>
  );
});
