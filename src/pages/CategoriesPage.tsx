import { Loader2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AffiliatePendingModal } from '../components/AffiliatePendingModal';
import { Button } from '../components/Button';
import { ProductCard } from '../components/ProductCard';
import { SearchBar } from '../components/SearchBar';
import { useCatalog } from '../context/CatalogContext';
import { searchPublicProductsPage } from '../services/productService';
import type { Product, SortOption } from '../types/catalog';
import {
  filterProducts,
  getCategoryBySlug,
  sortProducts,
} from '../utils/catalog';

const CATALOG_PAGE_SIZE = 24;
const SEARCH_DEBOUNCE_MS = 280;

export function CategoriesPage() {
  const {
    dataMode,
    supabaseSchemaMissing,
    products,
    categories,
    catalogError,
    refreshCatalog,
  } = useCatalog();
  const { slug } = useParams<{ slug?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialQuery = searchParams.get('q') ?? '';
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery.trim());
  const [sortBy, setSortBy] = useState<SortOption>('featured');
  const [visibleCount, setVisibleCount] = useState(CATALOG_PAGE_SIZE);
  const [pendingProduct, setPendingProduct] = useState<Product | null>(null);

  // Server-paginated state in Supabase mode
  const [serverItems, setServerItems] = useState<Product[]>([]);
  const [serverTotalCount, setServerTotalCount] = useState<number>(0);
  const [isLoadingServerPage, setIsLoadingServerPage] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [serverPageError, setServerPageError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);

  const useServerPagination = dataMode === 'supabase' && !supabaseSchemaMissing;

  useEffect(() => {
    const nextUrlQuery = searchParams.get('q') ?? '';
    setSearchQuery(nextUrlQuery);
    setDebouncedQuery(nextUrlQuery.trim());
  }, [searchParams]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed === debouncedQuery) return;
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [debouncedQuery, searchQuery]);

  const activeCategories = useMemo(
    () => categories.filter((c) => c.active !== false),
    [categories],
  );
  const activeCategorySlug = slug ?? 'all';
  const activeCategory = slug ? getCategoryBySlug(activeCategories, slug) : undefined;
  const clickSource = searchQuery.trim() ? 'search' : 'category';

  useEffect(() => {
    if (!useServerPagination) return;
    const reqId = ++requestSeqRef.current;
    setIsLoadingServerPage(true);
    setServerPageError(null);

    void searchPublicProductsPage({
      searchQuery: debouncedQuery,
      categorySlug: activeCategorySlug,
      sortBy,
      limit: CATALOG_PAGE_SIZE,
      offset: 0,
    })
      .then((res) => {
        if (requestSeqRef.current !== reqId) return;
        setServerItems(res.items);
        setServerTotalCount(res.totalCount);
      })
      .catch((err) => {
        if (requestSeqRef.current !== reqId) return;
        setServerPageError(
          err instanceof Error
            ? err.message
            : 'Unable to load catalog products right now.',
        );
      })
      .finally(() => {
        if (requestSeqRef.current === reqId) {
          setIsLoadingServerPage(false);
        }
      });
  }, [activeCategorySlug, debouncedQuery, sortBy, useServerPagination]);

  const handleLoadMoreServer = async () => {
    if (!useServerPagination || isLoadingMore) return;
    const reqId = requestSeqRef.current;
    setIsLoadingMore(true);
    setServerPageError(null);
    try {
      const res = await searchPublicProductsPage({
        searchQuery: debouncedQuery,
        categorySlug: activeCategorySlug,
        sortBy,
        limit: CATALOG_PAGE_SIZE,
        offset: serverItems.length,
      });
      if (requestSeqRef.current !== reqId) return;
      setServerItems((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        const next = [...prev];
        for (const item of res.items) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            next.push(item);
          }
        }
        return next;
      });
      setServerTotalCount(res.totalCount);
    } catch (err) {
      if (requestSeqRef.current === reqId) {
        setServerPageError(
          err instanceof Error
            ? err.message
            : 'Unable to load more products right now.',
        );
      }
    } finally {
      if (requestSeqRef.current === reqId) {
        setIsLoadingMore(false);
      }
    }
  };

  const filteredLocalProducts = useMemo(() => {
    if (useServerPagination && !serverPageError) return [];
    const matches = filterProducts(products, {
      categorySlug: activeCategorySlug,
      searchQuery: debouncedQuery,
      onlyActive: true,
    });
    return sortProducts(matches, sortBy);
  }, [
    activeCategorySlug,
    debouncedQuery,
    products,
    serverPageError,
    sortBy,
    useServerPagination,
  ]);

  useEffect(() => {
    setVisibleCount(CATALOG_PAGE_SIZE);
  }, [activeCategorySlug, debouncedQuery, sortBy]);

  const visibleProducts = useMemo(() => {
    if (useServerPagination && !serverPageError) {
      return serverItems;
    }
    return filteredLocalProducts.slice(0, visibleCount);
  }, [
    filteredLocalProducts,
    serverItems,
    serverPageError,
    useServerPagination,
    visibleCount,
  ]);

  const totalMatchingCount =
    useServerPagination && !serverPageError
      ? serverTotalCount
      : filteredLocalProducts.length;
  const remainingCount = Math.max(0, totalMatchingCount - visibleProducts.length);

  const handleSearchChange = (next: string) => {
    setSearchQuery(next);
    if (next.trim()) {
      setSearchParams({ q: next });
    } else {
      setDebouncedQuery('');
      setSearchParams({});
    }
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setDebouncedQuery('');
    setSortBy('featured');
    navigate('/categories');
  };

  const activeError = serverPageError ?? catalogError;

  return (
    <div className="bg-white min-h-[70vh]">
      <section className="bg-[#F3F4F6] border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
          <nav aria-label="Breadcrumb" className="text-xs text-[#6B7280] mb-3">
            <ol className="flex items-center gap-2">
              <li>
                <Link to="/" className="hover:text-[#171A2C]">
                  Home
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li className="font-medium text-[#171A2C]">
                {activeCategory ? activeCategory.name : 'Categories'}
              </li>
            </ol>
          </nav>

          <p className="text-xs font-semibold tracking-wide text-[#F4A62A] mb-1.5">
            Discover. Explore. Shop.
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#171A2C] text-balance">
            {activeCategory ? activeCategory.name : 'Explore All Categories'}
          </h1>
          <p className="mt-2 text-sm sm:text-base text-[#4B5563] max-w-2xl">
            {activeCategory
              ? activeCategory.description
              : 'Explore curated products across every Trending Picks category. Save your favorites to your wishlist or continue to partner retailers through our shopping links.'}
          </p>

          <div className="mt-6 flex flex-col md:flex-row md:items-center gap-4">
            <SearchBar
              id="categories-search-input"
              value={searchQuery}
              onChange={handleSearchChange}
              showSubmitButton={false}
              placeholder="Filter by product name, material, or category..."
              className="md:max-w-md"
            />

            <div className="flex items-center gap-2 md:ml-auto">
              <label
                htmlFor="catalog-sort-select"
                className="text-xs font-medium text-[#4B5563] whitespace-nowrap"
              >
                Sort by
              </label>
              <select
                id="catalog-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="min-h-11 px-3 py-2 text-sm text-[#171A2C] bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
              >
                <option value="featured">Featured Picks</option>
                <option value="newest">Newest Arrivals</option>
                <option value="price-asc">Price: Low to High</option>
                <option value="price-desc">Price: High to Low</option>
                <option value="rating-desc">Highest Rated</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div
            role="navigation"
            aria-label="Category filter tabs"
            className="flex items-center gap-2 overflow-x-auto pb-1"
          >
            <Link
              to="/categories"
              className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                activeCategorySlug === 'all'
                  ? 'bg-[#171A2C] text-white'
                  : 'bg-[#F3F4F6] text-[#171A2C] hover:bg-gray-200'
              }`}
            >
              All Categories
            </Link>
            {activeCategories.map((category) => (
              <Link
                key={category.id}
                to={`/categories/${category.slug}`}
                className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                  activeCategorySlug === category.slug
                    ? 'bg-[#171A2C] text-white'
                    : 'bg-[#F3F4F6] text-[#171A2C] hover:bg-gray-200'
                }`}
              >
                {category.name}
              </Link>
            ))}
          </div>

          <p className="text-xs font-medium text-[#6B7280] tabular-nums">
            Showing {totalMatchingCount}{' '}
            {totalMatchingCount === 1 ? 'item' : 'items'}
          </p>
        </div>

        {isLoadingServerPage && visibleProducts.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center text-center">
            <Loader2 className="w-8 h-8 text-[#F4A62A] animate-spin mb-3" aria-hidden="true" />
            <p className="text-sm font-medium text-[#4B5563]">
              Loading products...
            </p>
          </div>
        ) : visibleProducts.length > 0 ? (
          <>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
              {visibleProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  clickSource={clickSource}
                  onSampleBuyClick={setPendingProduct}
                />
              ))}
            </div>
            {remainingCount > 0 && (
              <div className="mt-8 flex flex-col items-center gap-2">
                <p className="text-xs text-[#6B7280] tabular-nums">
                  Showing {visibleProducts.length} of {totalMatchingCount} products
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  disabled={isLoadingMore}
                  onClick={() => {
                    if (useServerPagination) {
                      void handleLoadMoreServer();
                    } else {
                      setVisibleCount((prev) => prev + CATALOG_PAGE_SIZE);
                    }
                  }}
                >
                  {isLoadingMore
                    ? 'Loading more...'
                    : `Load More (${remainingCount} remaining)`}
                </Button>
              </div>
            )}
          </>
        ) : activeError && visibleProducts.length === 0 ? (
          <div className="bg-amber-50 rounded-xl border border-amber-200 p-10 text-center">
            <h2 className="text-lg font-bold text-[#171A2C]">
              Unable to load products right now
            </h2>
            <p className="mt-2 text-sm text-amber-900 max-w-md mx-auto">
              {activeError}
            </p>
            <div className="mt-6">
              <Button
                variant="primary"
                size="md"
                onClick={() => void refreshCatalog()}
              >
                Retry Loading
              </Button>
            </div>
          </div>
        ) : (
          <div className="bg-[#F3F4F6] rounded-xl border border-gray-200 p-12 text-center">
            <h2 className="text-lg font-bold text-[#171A2C]">
              No matching products found
            </h2>
            <p className="mt-2 text-sm text-[#4B5563] max-w-md mx-auto">
              Try clearing your search filter or switching to another category to
              explore more products.
            </p>
            <div className="mt-6">
              <Button variant="primary" size="md" onClick={handleResetFilters}>
                View All Products
              </Button>
            </div>
          </div>
        )}
      </section>

      <AffiliatePendingModal
        product={pendingProduct}
        onClose={() => setPendingProduct(null)}
      />
    </div>
  );
}
