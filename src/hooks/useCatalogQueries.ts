import { useEffect, useMemo, useState } from 'react';
import {
  fetchActiveProductBySlug,
  fetchActiveProductsByIds,
  searchPublicProductsPage,
} from '../services/productService';
import type { DataMode, Product } from '../types/catalog';
import { getFullResolutionImageUrl } from '../utils/productImages';

function upgradeCardToFullResPreview(product: Product): Product {
  const fullImages = product.images.map(getFullResolutionImageUrl);
  return {
    ...product,
    image: fullImages[0] ?? getFullResolutionImageUrl(product.image),
    images: fullImages,
  };
}

export function useResolvedProductDetail(
  slug: string | undefined,
  options: {
    dataMode: DataMode;
    localProducts: Product[];
  },
): {
  product: Product | undefined;
  relatedProducts: Product[];
  isLoadingDetail: boolean;
} {
  const { dataMode, localProducts } = options;
  const cleanSlug = (slug ?? '').trim();

  const localMatch = useMemo(
    () => localProducts.find((item) => item.slug === cleanSlug && item.active),
    [localProducts, cleanSlug],
  );

  const [fetchedDetail, setFetchedDetail] = useState<{
    slug: string;
    product: Product | null;
    done: boolean;
  } | null>(null);
  const [fetchedRelated, setFetchedRelated] = useState<{
    productId: string;
    items: Product[];
  } | null>(null);

  useEffect(() => {
    if (dataMode !== 'supabase' || !cleanSlug) {
      return;
    }

    let cancelled = false;
    void fetchActiveProductBySlug(cleanSlug)
      .then((detail) => {
        if (cancelled) return;
        setFetchedDetail({
          slug: cleanSlug,
          product: detail,
          done: true,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setFetchedDetail({
          slug: cleanSlug,
          product: null,
          done: true,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [cleanSlug, dataMode]);

  const resolvedProduct = useMemo(() => {
    if (dataMode !== 'supabase') {
      return localMatch;
    }
    if (fetchedDetail && fetchedDetail.slug === cleanSlug && fetchedDetail.product) {
      return upgradeCardToFullResPreview(fetchedDetail.product);
    }
    if (fetchedDetail && fetchedDetail.slug === cleanSlug && fetchedDetail.done && !localMatch) {
      return undefined;
    }
    return localMatch ? upgradeCardToFullResPreview(localMatch) : undefined;
  }, [cleanSlug, dataMode, fetchedDetail, localMatch]);

  const isLoadingDetail = Boolean(
    dataMode === 'supabase' &&
      cleanSlug &&
      !localMatch &&
      (!fetchedDetail || fetchedDetail.slug !== cleanSlug || !fetchedDetail.done),
  );

  const localRelated = useMemo(() => {
    if (!resolvedProduct) return [];
    const sameCategory = localProducts.filter(
      (item) =>
        item.id !== resolvedProduct.id &&
        item.active &&
        item.categoryId === resolvedProduct.categoryId,
    );
    const others = localProducts.filter(
      (item) =>
        item.id !== resolvedProduct.id &&
        item.active &&
        item.categoryId !== resolvedProduct.categoryId,
    );
    return [...sameCategory, ...others].slice(0, 3);
  }, [localProducts, resolvedProduct]);

  useEffect(() => {
    if (dataMode !== 'supabase' || !resolvedProduct) {
      return;
    }
    const sameCatCount = localProducts.filter(
      (item) =>
        item.id !== resolvedProduct.id &&
        item.active &&
        item.categoryId === resolvedProduct.categoryId,
    ).length;

    if (sameCatCount >= 3) {
      return;
    }

    let cancelled = false;
    void searchPublicProductsPage({
      categorySlug: resolvedProduct.category
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, ''),
      sortBy: 'featured',
      limit: 6,
      offset: 0,
    })
      .then((res) => {
        if (cancelled) return;
        const filtered = res.items
          .filter((item) => item.id !== resolvedProduct.id && item.active)
          .slice(0, 3);
        if (filtered.length > 0) {
          setFetchedRelated({ productId: resolvedProduct.id, items: filtered });
        }
      })
      .catch(() => {
        // Keep local related products on transient failure
      });

    return () => {
      cancelled = true;
    };
  }, [dataMode, localProducts, resolvedProduct]);

  const relatedProducts = useMemo(() => {
    if (
      resolvedProduct &&
      fetchedRelated &&
      fetchedRelated.productId === resolvedProduct.id &&
      fetchedRelated.items.length > 0
    ) {
      return fetchedRelated.items;
    }
    return localRelated;
  }, [fetchedRelated, localRelated, resolvedProduct]);

  return {
    product: resolvedProduct,
    relatedProducts,
    isLoadingDetail,
  };
}

export function useResolvedWishlistProducts(options: {
  dataMode: DataMode;
  isDrawerOpen: boolean;
  wishlistIds: ReadonlyArray<string>;
  localProducts: Product[];
}): {
  savedProducts: Product[];
  isHydratingWishlistProducts: boolean;
} {
  const { dataMode, isDrawerOpen, wishlistIds, localProducts } = options;
  const [extraById, setExtraById] = useState<Record<string, Product>>({});
  const [isHydratingWishlistProducts, setIsHydratingWishlistProducts] =
    useState(false);

  const missingIds = useMemo(() => {
    if (dataMode !== 'supabase' || !isDrawerOpen || wishlistIds.length === 0) {
      return [];
    }
    const localIds = new Set(localProducts.map((p) => p.id));
    return wishlistIds.filter((id) => !localIds.has(id) && !extraById[id]);
  }, [dataMode, extraById, isDrawerOpen, localProducts, wishlistIds]);

  const missingKey = missingIds.join(',');

  useEffect(() => {
    if (!missingKey) return;
    let cancelled = false;
    setIsHydratingWishlistProducts(true);

    void fetchActiveProductsByIds(missingKey.split(','))
      .then((rows) => {
        if (cancelled) return;
        setExtraById((prev) => {
          const next = { ...prev };
          for (const item of rows) {
            next[item.id] = item;
          }
          return next;
        });
      })
      .catch(() => {
        // Ignore transient hydration failures; cached local items remain visible
      })
      .finally(() => {
        if (!cancelled) {
          setIsHydratingWishlistProducts(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [missingKey]);

  const savedProducts = useMemo(() => {
    const activeMap = new Map<string, Product>();
    for (const p of localProducts) {
      if (p.active) activeMap.set(p.id, p);
    }
    for (const p of Object.values(extraById)) {
      if (p.active && !activeMap.has(p.id)) {
        activeMap.set(p.id, p);
      }
    }
    return wishlistIds
      .map((id) => activeMap.get(id))
      .filter((p): p is Product => Boolean(p));
  }, [extraById, localProducts, wishlistIds]);

  return {
    savedProducts,
    isHydratingWishlistProducts,
  };
}
