import { memo } from 'react';
import { ArrowRight, ExternalLink, Heart } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useCatalog } from '../context/CatalogContext';
import { useWishlist } from '../context/WishlistContext';
import type { Product } from '../types/catalog';
import {
  calculateDiscountPercent,
  formatInr,
  isValidAffiliateUrl,
} from '../utils/catalog';
import { getPrimaryProductImage } from '../utils/productImages';
import { Button, ExternalButtonLink } from './Button';
import { ProductMedia } from './ProductMedia';

interface ProductCardProps {
  product: Product;
  onSampleBuyClick: (product: Product) => void;
  clickSource?: string;
}

export const ProductCard = memo(function ProductCard({
  product,
  onSampleBuyClick,
  clickSource = 'product_card',
}: ProductCardProps) {
  const { recordSessionAffiliateClick } = useCatalog();
  const { isWishlisted, toggleWishlist } = useWishlist();
  const saved = isWishlisted(product.id);
  const primaryImage = getPrimaryProductImage(product);
  const discount = calculateDiscountPercent(product.price, product.originalPrice);
  const showVerifiedDiscount = Boolean(
    !product.isSample && product.originalPrice && discount,
  );
  const cleanAffiliateUrl = product.affiliateUrl.trim();
  const hasAffiliateUrl =
    cleanAffiliateUrl.length > 0 && isValidAffiliateUrl(cleanAffiliateUrl).valid;

  return (
    <article
      data-testid="product-card"
      className="group flex flex-col bg-white border border-gray-200 rounded-xl overflow-hidden transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md"
    >
      <div className="relative bg-[#F3F4F6]">
        <Link
          to={`/product/${product.slug}`}
          className="block focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#171A2C]"
        >
          <ProductMedia
            src={primaryImage}
            alt={product.imageAlt}
            illustration={product.fallbackIllustration}
            aspectClass="aspect-[4/3]"
          />
        </Link>

        <button
          type="button"
          onClick={() => toggleWishlist(product.id)}
          aria-pressed={saved}
          aria-label={
            saved
              ? `Remove ${product.name} from wishlist`
              : `Save ${product.name} to wishlist`
          }
          className="absolute top-2 right-2 sm:top-2.5 sm:right-2.5 inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/95 text-[#171A2C] border border-gray-200 shadow-xs hover:bg-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C]"
        >
          <Heart
            className={`w-4 h-4 transition-colors ${
              saved ? 'fill-[#F4A62A] text-[#F4A62A]' : 'text-[#171A2C]'
            }`}
            aria-hidden="true"
          />
        </button>
      </div>

      <div className="flex flex-col flex-1 p-3 sm:p-4">
        <p className="text-[11px] font-medium text-[#6B7280] truncate">
          {product.category} · {product.isSample ? 'Preview Item' : 'Curated Pick'}
        </p>

        <h3 className="mt-1 text-xs sm:text-sm font-semibold text-[#171A2C] leading-snug line-clamp-2 min-h-[2.4em]">
          <Link
            to={`/product/${product.slug}`}
            className="hover:underline underline-offset-4"
          >
            {product.name}
          </Link>
        </h3>

        <div className="mt-auto pt-2.5 flex items-baseline flex-wrap gap-x-2 gap-y-0.5 tabular-nums">
          <span className="text-sm sm:text-base font-extrabold text-[#171A2C]">
            {formatInr(product.price)}
          </span>
          {showVerifiedDiscount && product.originalPrice && (
            <>
              <span className="text-[11px] sm:text-xs text-[#6B7280] line-through">
                {formatInr(product.originalPrice)}
              </span>
              <span className="text-[11px] sm:text-xs font-bold text-[#15803D]">
                {discount}% OFF
              </span>
            </>
          )}
        </div>

        <div className="mt-3 pt-2.5 border-t border-gray-100">
          {hasAffiliateUrl ? (
            <ExternalButtonLink
              href={product.affiliateUrl}
              variant="accent"
              size="md"
              onClick={() => recordSessionAffiliateClick(product.id, clickSource)}
              className="w-full min-h-9 sm:min-h-10 px-2.5 sm:px-4 text-xs sm:text-sm font-bold"
              aria-label={`Buy ${product.name} on Meesho`}
            >
              <span>Buy on Meesho</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </ExternalButtonLink>
          ) : (
            <Button
              variant="accent"
              size="md"
              className="w-full min-h-9 sm:min-h-10 px-2.5 sm:px-4 text-xs sm:text-sm font-bold"
              onClick={() => onSampleBuyClick(product)}
              aria-label={`Buy ${product.name} on Meesho (preview item)`}
            >
              <span>Buy on Meesho</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
    </article>
  );
});
