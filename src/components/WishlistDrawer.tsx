import { AlertCircle, ExternalLink, Loader2, ShoppingBag, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCatalog } from '../context/CatalogContext';
import { useWishlist } from '../context/WishlistContext';
import { useResolvedWishlistProducts } from '../hooks/useCatalogQueries';
import type { Product } from '../types/catalog';
import { formatInr, isValidAffiliateUrl } from '../utils/catalog';
import { getPrimaryProductImage } from '../utils/productImages';
import { AffiliatePendingModal } from './AffiliatePendingModal';
import { Button, ButtonLink, ExternalButtonLink } from './Button';
import { ProductMedia } from './ProductMedia';

export function WishlistDrawer() {
  const { dataMode, products, recordSessionAffiliateClick } = useCatalog();
  const {
    wishlistIds,
    isDrawerOpen,
    closeDrawer,
    removeFromWishlist,
    clearWishlist,
    isLoadingWishlist,
    wishlistError,
    clearWishlistError,
  } = useWishlist();
  const [pendingProduct, setPendingProduct] = useState<Product | null>(null);

  const { savedProducts, isHydratingWishlistProducts } = useResolvedWishlistProducts({
    dataMode,
    isDrawerOpen,
    wishlistIds,
    localProducts: products,
  });

  if (!isDrawerOpen) {
    return (
      <AffiliatePendingModal
        product={pendingProduct}
        onClose={() => setPendingProduct(null)}
      />
    );
  }

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="wishlist-drawer-title"
        className="fixed inset-0 z-50 flex justify-end bg-[#171A2C]/50 backdrop-blur-[2px]"
      >
        <div
          className="flex-1"
          aria-hidden="true"
          onClick={closeDrawer}
        />
        <aside className="w-full max-w-md bg-white h-full flex flex-col border-l border-gray-200 shadow-2xl">
          <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <ShoppingBag className="w-5 h-5 text-[#F4A62A]" aria-hidden="true" />
              <h2
                id="wishlist-drawer-title"
                className="text-lg font-bold text-[#171A2C]"
              >
                Saved Picks Bag
              </h2>
              <span className="text-xs font-medium text-[#6B7280] tabular-nums">
                ({savedProducts.length})
              </span>
            </div>
            <button
              type="button"
              onClick={closeDrawer}
              aria-label="Close saved picks drawer"
              className="p-2 rounded-lg text-[#6B7280] hover:text-[#171A2C] hover:bg-[#F3F4F6] cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <div className="px-6 py-2.5 bg-[#F3F4F6] border-b border-gray-200 text-xs text-[#4B5563]">
            Saved for your shopping experience — Trending Picks does not process payments or orders. Every item opens on Meesho.
          </div>

          {wishlistError && (
            <div
              role="alert"
              data-testid="wishlist-sync-error"
              className="mx-6 mt-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex-1 leading-relaxed">{wishlistError}</div>
              <button
                type="button"
                onClick={clearWishlistError}
                aria-label="Dismiss wishlist sync notice"
                className="p-0.5 text-amber-700 hover:text-amber-950 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-6">
            {(isLoadingWishlist || isHydratingWishlistProducts) && savedProducts.length === 0 ? (
              <div
                data-testid="wishlist-loading"
                className="h-full flex flex-col items-center justify-center text-center py-12"
              >
                <Loader2 className="w-8 h-8 text-[#F4A62A] animate-spin mb-3" aria-hidden="true" />
                <p className="text-sm font-medium text-[#4B5563]">
                  Loading your saved picks...
                </p>
              </div>
            ) : savedProducts.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-12">
                <ShoppingBag className="w-10 h-10 text-gray-300 mb-3" aria-hidden="true" />
                <p className="text-base font-semibold text-[#171A2C]">
                  Your saved bag is empty
                </p>
                <p className="mt-1.5 text-sm text-[#4B5563] max-w-xs">
                  Save products as you explore, then select Buy on Meesho
                  whenever you are ready to shop.
                </p>
                <div className="mt-6">
                  <ButtonLink
                    to="/categories"
                    variant="primary"
                    size="md"
                    onClick={closeDrawer}
                  >
                    Explore Categories
                  </ButtonLink>
                </div>
              </div>
            ) : (
              <ul className="space-y-4">
                {savedProducts.map((item) => {
                  const cleanAffiliate = item.affiliateUrl.trim();
                  const hasAffiliate =
                    cleanAffiliate.length > 0 &&
                    isValidAffiliateUrl(cleanAffiliate).valid;
                  return (
                    <li
                      key={item.id}
                      className="flex gap-4 p-3.5 rounded-xl border border-gray-200 bg-white"
                    >
                      <Link
                        to={`/product/${item.slug}`}
                        onClick={closeDrawer}
                        className="w-24 shrink-0 rounded-lg overflow-hidden bg-[#F3F4F6]"
                      >
                        <ProductMedia
                          src={getPrimaryProductImage(item)}
                          alt={item.imageAlt}
                          illustration={item.fallbackIllustration}
                          aspectClass="aspect-[4/3]"
                        />
                      </Link>
                      <div className="flex-1 min-w-0 flex flex-col">
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            to={`/product/${item.slug}`}
                            onClick={closeDrawer}
                            className="text-sm font-semibold text-[#171A2C] hover:underline line-clamp-2"
                          >
                            {item.name}
                          </Link>
                          <button
                            type="button"
                            onClick={() => removeFromWishlist(item.id)}
                            aria-label={`Remove ${item.name} from saved picks`}
                            className="p-1 text-[#6B7280] hover:text-[#171A2C] rounded cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                        <p className="mt-1 text-xs text-[#6B7280]">
                          {item.category}
                        </p>
                        <div className="mt-auto pt-2 flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-[#171A2C] tabular-nums">
                            {formatInr(item.price)}
                          </span>
                          {hasAffiliate ? (
                            <ExternalButtonLink
                              href={item.affiliateUrl}
                              variant="accent"
                              size="sm"
                              onClick={() =>
                                recordSessionAffiliateClick(item.id, 'wishlist')
                              }
                            >
                              Buy on Meesho
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </ExternalButtonLink>
                          ) : (
                            <Button
                              variant="accent"
                              size="sm"
                              onClick={() => {
                                closeDrawer();
                                setPendingProduct(item);
                              }}
                            >
                              Buy on Meesho
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </Button>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {savedProducts.length > 0 && (
            <div className="p-5 border-t border-gray-200 bg-[#F3F4F6] flex items-center justify-between gap-3">
              <Button variant="outline" size="sm" onClick={clearWishlist}>
                Clear Saved
              </Button>
              <ButtonLink
                to="/categories"
                variant="primary"
                size="sm"
                onClick={closeDrawer}
              >
                Continue Exploring
              </ButtonLink>
            </div>
          )}
        </aside>
      </div>

      <AffiliatePendingModal
        product={pendingProduct}
        onClose={() => setPendingProduct(null)}
      />
    </>
  );
}
