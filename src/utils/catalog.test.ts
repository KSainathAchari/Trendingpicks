import test from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_CATEGORIES, SAMPLE_PRODUCTS } from '../data/sampleCatalog';
import {
  buildProductSlug,
  calculateDiscountPercent,
  filterProducts,
  formatInr,
  getBestPicks,
  getCategoryBySlug,
  getHeroCarouselProducts,
  getRecentlyAddedProducts,
  getTrendingProducts,
  isValidAffiliateUrl,
  isValidImageSrc,
  sortProducts,
} from './catalog';

test('formatInr formats Indian rupee amounts cleanly without decimals', () => {
  assert.equal(formatInr(649), '₹649');
  assert.equal(formatInr(1299), '₹1,299');
  assert.equal(formatInr(-20), '₹0');
});

test('calculateDiscountPercent computes valid discount percentages and ignores invalid pairs', () => {
  assert.equal(calculateDiscountPercent(600, 1000), 40);
  assert.equal(calculateDiscountPercent(1000, 1000), null);
  assert.equal(calculateDiscountPercent(1200, 900), null);
  assert.equal(calculateDiscountPercent(500, undefined), null);
});

test('filterProducts filters across the 8 categories, legacy aliases, active state, and search query', () => {
  assert.equal(SAMPLE_CATEGORIES.length, 8);

  const women = filterProducts(SAMPLE_PRODUCTS, {
    categorySlug: 'women',
    searchQuery: '',
    onlyActive: true,
  });
  assert.equal(women.length, 1);
  assert.equal(women[0].id, 'tp-sample-01');

  const legacyWomen = filterProducts(SAMPLE_PRODUCTS, {
    categorySlug: 'ethnic-wear',
    searchQuery: '',
    onlyActive: true,
  });
  assert.equal(legacyWomen[0].id, 'tp-sample-01');

  const withInactive = [
    ...SAMPLE_PRODUCTS,
    { ...SAMPLE_PRODUCTS[0], id: 'inactive-item', active: false },
  ];
  const activeOnly = filterProducts(withInactive, {
    categorySlug: 'all',
    searchQuery: '',
    onlyActive: true,
  });
  assert.equal(activeOnly.length, SAMPLE_PRODUCTS.length);

  const brassResults = filterProducts(SAMPLE_PRODUCTS, {
    categorySlug: 'all',
    searchQuery: 'brass',
  });
  assert.ok(brassResults.some((item) => item.id === 'tp-sample-02'));
});

test('sortProducts sorts by price ascending, descending, and rating', () => {
  const asc = sortProducts(SAMPLE_PRODUCTS, 'price-asc');
  assert.ok(asc[0].price <= asc[1].price);
  assert.ok(asc[asc.length - 2].price <= asc[asc.length - 1].price);

  const desc = sortProducts(SAMPLE_PRODUCTS, 'price-desc');
  assert.ok(desc[0].price >= desc[1].price);

  const rated = sortProducts(SAMPLE_PRODUCTS, 'rating-desc');
  assert.equal(rated[0].rating, 4.8);
});

test('isValidAffiliateUrl preserves tracking query parameters and isValidImageSrc blocks unsafe schemes', () => {
  assert.equal(isValidAffiliateUrl('').valid, true);
  assert.equal(
    isValidAffiliateUrl(
      'https://www.meesho.com/example-item/p/123?utm_source=trending_picks&aff_id=tp_01',
    ).valid,
    true,
  );
  assert.equal(isValidAffiliateUrl('http://meesho.com/item').valid, false);
  assert.equal(isValidAffiliateUrl('javascript:alert(1)').valid, false);

  assert.equal(isValidImageSrc('/src/assets/images/sample.jpg'), true);
  assert.equal(isValidImageSrc('https://cdn.example.com/item.jpg'), true);
  assert.equal(isValidImageSrc('javascript:alert(1)'), false);
  assert.equal(isValidImageSrc('//evil.example.com/a.jpg'), false);
});

test('curated homepage selectors return active subsets in expected order', () => {
  const trending = getTrendingProducts(SAMPLE_PRODUCTS, 4);
  assert.equal(trending.length, 4);
  assert.ok(trending.every((item) => item.active));

  const best = getBestPicks(SAMPLE_PRODUCTS, 3);
  assert.equal(best.length, 3);
  assert.equal(best[0].rating, 4.8);

  const newest = getRecentlyAddedProducts(
    [
      ...SAMPLE_PRODUCTS,
      {
        ...SAMPLE_PRODUCTS[0],
        id: 'tp-newest',
        createdAt: '2026-12-10T10:00:00.000Z',
        updatedAt: '2026-12-10',
      },
    ],
    2,
  );
  assert.equal(newest[0].id, 'tp-newest');
});

test('getHeroCarouselProducts selects up to 5 newest active products across 0, 1, 3, 5, and >5 counts', () => {
  // 0 products
  assert.deepEqual(getHeroCarouselProducts([], 5), []);

  // 1 product
  const one = getHeroCarouselProducts([SAMPLE_PRODUCTS[0]], 5);
  assert.equal(one.length, 1);
  assert.equal(one[0].id, SAMPLE_PRODUCTS[0].id);

  // 3 products sorted newest first
  const three = getHeroCarouselProducts(SAMPLE_PRODUCTS.slice(0, 3), 5);
  assert.equal(three.length, 3);
  assert.ok(three[0].createdAt >= three[1].createdAt);
  assert.ok(three[1].createdAt >= three[2].createdAt);

  // 5 products
  const five = getHeroCarouselProducts(SAMPLE_PRODUCTS.slice(0, 5), 5);
  assert.equal(five.length, 5);

  // >5 products capped at 5 newest active, skipping inactive items
  const withInactiveAndExtra = [
    ...SAMPLE_PRODUCTS,
    {
      ...SAMPLE_PRODUCTS[0],
      id: 'tp-inactive-newest',
      active: false,
      createdAt: '2026-12-20T12:00:00.000Z',
    },
    {
      ...SAMPLE_PRODUCTS[1],
      id: 'tp-active-newest',
      active: true,
      createdAt: '2026-12-19T12:00:00.000Z',
    },
  ];
  const heroTop5 = getHeroCarouselProducts(withInactiveAndExtra, 5);
  assert.equal(heroTop5.length, 5);
  assert.equal(heroTop5[0].id, 'tp-active-newest');
  assert.ok(heroTop5.every((item) => item.active));
  assert.ok(!heroTop5.some((item) => item.id === 'tp-inactive-newest'));
});

test('buildProductSlug and getCategoryBySlug normalize inputs and legacy aliases cleanly', () => {
  assert.equal(buildProductSlug('  Handloom Cotton Kurti! '), 'handloom-cotton-kurti');
  const found = getCategoryBySlug(SAMPLE_CATEGORIES, 'home-living');
  assert.equal(found?.name, 'Home & Living');
  const legacyFound = getCategoryBySlug(SAMPLE_CATEGORIES, 'home-decor');
  assert.equal(legacyFound?.name, 'Home & Living');
  assert.equal(getCategoryBySlug(SAMPLE_CATEGORIES, 'non-existent'), undefined);
});

test('Automatic Hero Carousel rotates across Owner, Admin 1, and Admin 2 uploads in newest-first order and excludes unpublished items', () => {
  const base = SAMPLE_PRODUCTS[0];
  const initialFive = [
    {
      ...base,
      id: 'old-1',
      name: 'Old Product 1',
      active: true,
      carouselEnabled: true,
      carouselOrder: 1,
      createdAt: '2026-12-01T10:00:00.000+00:00',
    },
    {
      ...base,
      id: 'old-2',
      name: 'Old Product 2',
      active: true,
      carouselEnabled: true,
      carouselOrder: 2,
      createdAt: '2026-12-02T10:00:00.000+00:00',
    },
    {
      ...base,
      id: 'old-3',
      name: 'Old Product 3',
      active: true,
      createdAt: '2026-12-03T10:00:00.000+00:00',
    },
    {
      ...base,
      id: 'old-4',
      name: 'Old Product 4',
      active: true,
      createdAt: '2026-12-04T10:00:00.000+00:00',
    },
    {
      ...base,
      id: 'old-5',
      name: 'Old Product 5',
      active: true,
      createdAt: '2026-12-05T10:00:00.000+00:00',
    },
  ];

  // 1. Owner uploads a new published product
  const ownerUpload = {
    ...base,
    id: 'owner-new',
    name: 'Owner Silk Saree',
    affiliateUrl: 'https://www.meesho.com/owner-saree/p/901?ref=tp_owner',
    active: true,
    createdAt: '2026-12-06T09:00:00.000Z',
  };
  // 2. Admin 1 uploads a new published product
  const admin1Upload = {
    ...base,
    id: 'admin1-new',
    name: 'Admin 1 Leather Tote',
    affiliateUrl: 'https://www.meesho.com/admin1-tote/p/902?ref=tp_a1',
    active: true,
    createdAt: '2026-12-07T09:00:00.000+00:00',
  };
  // 3. Admin 2 uploads a new published product (newest) + 1 unpublished draft
  const admin2Upload = {
    ...base,
    id: 'admin2-new',
    name: 'Admin 2 Smart Lamp',
    affiliateUrl: 'https://www.meesho.com/admin2-lamp/p/903?ref=tp_a2',
    active: true,
    createdAt: '2026-12-08T09:00:00.000Z',
  };
  const admin2Draft = {
    ...base,
    id: 'admin2-draft',
    name: 'Admin 2 Unpublished Draft',
    active: false,
    createdAt: '2026-12-09T09:00:00.000Z',
  };

  const slides = getHeroCarouselProducts(
    [...initialFive, ownerUpload, admin1Upload, admin2Upload, admin2Draft],
    5,
  );

  assert.equal(slides.length, 5);
  assert.deepEqual(
    slides.map((p) => p.id),
    ['admin2-new', 'admin1-new', 'owner-new', 'old-5', 'old-4'],
  );
  // Old manually pinned products moved out; unpublished draft excluded; exact affiliate URLs preserved
  assert.ok(!slides.some((p) => p.id === 'old-1' || p.id === 'old-2' || p.id === 'admin2-draft'));
  assert.equal(slides[0].affiliateUrl, 'https://www.meesho.com/admin2-lamp/p/903?ref=tp_a2');
  assert.equal(slides[1].affiliateUrl, 'https://www.meesho.com/admin1-tote/p/902?ref=tp_a1');
  assert.equal(slides[2].affiliateUrl, 'https://www.meesho.com/owner-saree/p/901?ref=tp_owner');

  // Unpublishing Admin 2's newest product removes it and brings old-3 back automatically
  const afterUnpublish = getHeroCarouselProducts(
    [
      ...initialFive,
      ownerUpload,
      admin1Upload,
      { ...admin2Upload, active: false },
      admin2Draft,
    ],
    5,
  );
  assert.deepEqual(
    afterUnpublish.map((p) => p.id),
    ['admin1-new', 'owner-new', 'old-5', 'old-4', 'old-3'],
  );
});

