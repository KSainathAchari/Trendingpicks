import type {
  AffiliateValidationResult,
  CatalogFilterState,
  Category,
  Product,
  SortOption,
} from '../types/catalog.ts';

export function formatInr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(safe);
}

export function calculateDiscountPercent(
  price: number,
  originalPrice?: number,
): number | null {
  if (
    !originalPrice ||
    !Number.isFinite(originalPrice) ||
    !Number.isFinite(price) ||
    originalPrice <= price ||
    price <= 0
  ) {
    return null;
  }
  const pct = Math.round(((originalPrice - price) / originalPrice) * 100);
  return pct > 0 ? pct : null;
}

const CATEGORY_SLUG_ALIASES: Record<string, string> = {
  'ethnic-wear': 'women',
  'bags-accessories': 'accessories',
  'home-decor': 'home-living',
  'kitchen-dining': 'home-living',
  'tech-audio': 'electronics',
};

export function normalizeCategorySlug(slug: string): string {
  const normalized = slug.trim().toLowerCase();
  return CATEGORY_SLUG_ALIASES[normalized] ?? normalized;
}

export function filterProducts(
  products: Product[],
  filter: CatalogFilterState,
): Product[] {
  const query = filter.searchQuery.trim().toLowerCase();
  const categorySlug = normalizeCategorySlug(filter.categorySlug);

  return products.filter((product) => {
    if (filter.onlyActive && !product.active) {
      return false;
    }

    if (categorySlug && categorySlug !== 'all') {
      const normalizedCatId = product.categoryId.replace(/^cat-/, '').toLowerCase();
      const normalizedCatName = product.category.toLowerCase();
      if (
        normalizedCatId !== categorySlug &&
        buildProductSlug(normalizedCatName) !== categorySlug
      ) {
        return false;
      }
    }

    if (filter.onlyConfiguredAffiliate && !product.affiliateUrl.trim()) {
      return false;
    }

    if (query) {
      const searchable = [
        product.name,
        product.category,
        product.description,
        ...product.highlights,
      ]
        .join(' ')
        .toLowerCase();
      if (!searchable.includes(query)) {
        return false;
      }
    }

    return true;
  });
}

export function sortProducts(
  products: Product[],
  sortBy: SortOption,
): Product[] {
  const copy = [...products];
  switch (sortBy) {
    case 'newest':
      return copy.sort(compareProductsByNewest);
    case 'price-asc':
      return copy.sort((a, b) => a.price - b.price);
    case 'price-desc':
      return copy.sort((a, b) => b.price - a.price);
    case 'rating-desc':
      return copy.sort((a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount);
    case 'featured':
    default:
      return copy.sort((a, b) => {
        if (a.featured !== b.featured) return a.featured ? -1 : 1;
        return b.rating - a.rating;
      });
  }
}

export function isValidAffiliateUrl(rawUrl: string): AffiliateValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: true };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      reason: 'Enter a complete URL starting with https://',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      reason: 'Official affiliate URLs must use https://',
    };
  }

  if (!parsed.hostname || !parsed.hostname.includes('.')) {
    return {
      valid: false,
      reason: 'Affiliate URL must contain a valid domain name',
    };
  }

  return { valid: true };
}

export function isValidImageSrc(rawImage: string): boolean {
  const trimmed = rawImage.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  if (/^data:image\/(jpeg|jpg|png|webp|avif);base64,/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'blob:';
  } catch {
    return false;
  }
}

export function buildProductSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function getCategoryBySlug(
  categories: Category[],
  slug: string,
): Category | undefined {
  const normalized = normalizeCategorySlug(slug);
  return categories.find((category) => category.slug.toLowerCase() === normalized);
}

export function getTrendingProducts(products: Product[], limit = 6): Product[] {
  const active = products.filter((p) => p.active);
  return sortProducts(active, 'featured').slice(0, limit);
}

export function getBestPicks(products: Product[], limit = 3): Product[] {
  const active = products.filter((p) => p.active);
  return sortProducts(active, 'rating-desc').slice(0, limit);
}

function parseTimestampMs(raw: string | undefined): number {
  if (!raw) return Number.NaN;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function compareProductsByNewest(a: Product, b: Product): number {
  const createdAStr = a.createdAt || a.updatedAt;
  const createdBStr = b.createdAt || b.updatedAt;
  const createdAMs = parseTimestampMs(createdAStr);
  const createdBMs = parseTimestampMs(createdBStr);

  if (!Number.isNaN(createdAMs) && !Number.isNaN(createdBMs)) {
    if (createdBMs !== createdAMs) {
      return createdBMs - createdAMs;
    }
  } else {
    const createdCmp = createdBStr.localeCompare(createdAStr);
    if (createdCmp !== 0) return createdCmp;
  }

  const updatedAMs = parseTimestampMs(a.updatedAt);
  const updatedBMs = parseTimestampMs(b.updatedAt);
  if (!Number.isNaN(updatedAMs) && !Number.isNaN(updatedBMs)) {
    if (updatedBMs !== updatedAMs) {
      return updatedBMs - updatedAMs;
    }
  } else {
    const updatedCmp = b.updatedAt.localeCompare(a.updatedAt);
    if (updatedCmp !== 0) return updatedCmp;
  }

  return b.id.localeCompare(a.id);
}

export function getHeroCarouselProducts(products: Product[], limit = 5): Product[] {
  const safeLimit = Math.min(Math.max(1, Math.floor(limit || 5)), 5);
  return products
    .filter((p) => p.active === true)
    .sort(compareProductsByNewest)
    .slice(0, safeLimit);
}

export function getRecentlyAddedProducts(products: Product[], limit = 3): Product[] {
  return products
    .filter((p) => p.active === true)
    .sort(compareProductsByNewest)
    .slice(0, limit);
}
