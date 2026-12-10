import assert from 'node:assert/strict';
import test from 'node:test';
import type { Category } from '../types/catalog.ts';
import {
  buildBulkProductsCsvTemplate,
  parseBulkProductsCsv,
  parseCsvMatrix,
  serializeProductsToCsv,
} from './bulkProductsCsv.ts';

const TEST_CATEGORIES: Category[] = [
  {
    id: 'cat-women',
    slug: 'women',
    name: 'Women',
    description: 'Women fashion picks',
    active: true,
  },
  {
    id: 'cat-home',
    slug: 'home-living',
    name: 'Home & Living',
    description: 'Home decor and lamps',
    active: true,
  },
];

test('parseCsvMatrix handles quoted commas, escaped quotes, and UTF-8 BOM cleanly', () => {
  const raw =
    '\uFEFFname,description\r\n"Kurti, Handloom","Pure ""Organic"" Cotton"\r\nLamp,Ribbed';
  const matrix = parseCsvMatrix(raw);
  assert.equal(matrix.length, 3);
  assert.deepEqual(matrix[0], ['name', 'description']);
  assert.deepEqual(matrix[1], ['Kurti, Handloom', 'Pure "Organic" Cotton']);
  assert.deepEqual(matrix[2], ['Lamp', 'Ribbed']);
});

test('parseBulkProductsCsv validates prices, affiliate URLs, image URLs, categories, and duplicate slugs', () => {
  const csv = [
    'name,slug,category,price,original_price,affiliate_url,image_urls,description,highlights,active,featured',
    'Cotton Kurti,cotton-kurti,women,649,999,https://www.meesho.com/kurti/p/1,https://cdn.example.com/a-full.webp|https://cdn.example.com/b-full.webp,"Soft handloom kurti","100% Cotton|Breathable",true,true',
    'Brass Lamp,,Home & Living,899,,https://www.meesho.com/lamp/p/2,https://cdn.example.com/lamp.jpg,Warm bedside lamp,Solid Brass,false,no',
    'Duplicate Kurti,cotton-kurti,women,500,700,https://www.meesho.com/k/p/3,https://cdn.example.com/c.jpg,,,,',
    'Bad Price,bad-price,women,-10,,https://www.meesho.com/x/p/4,,,,,',
    'Bad Original,bad-orig,women,500,400,https://www.meesho.com/x/p/5,,,,,',
    'Bad Link,bad-link,women,500,700,http://insecure.meesho.com/p/6,,,,,',
    'Bad Image,bad-img,women,500,700,https://www.meesho.com/x/p/7,javascript:alert(1),,,,',
    'Unknown Cat,unknown-cat,nonexistent-cat,500,700,https://www.meesho.com/x/p/8,,,,,',
  ].join('\n');

  const result = parseBulkProductsCsv(csv, TEST_CATEGORIES);
  assert.equal(result.totalRows, 8);
  assert.equal(result.items.length, 2);
  assert.equal(result.errors.length, 6);

  assert.equal(result.items[0].slug, 'cotton-kurti');
  assert.equal(result.items[0].categoryId, 'cat-women');
  assert.equal(result.items[0].images.length, 2);
  assert.deepEqual(result.items[0].highlights, ['100% Cotton', 'Breathable']);
  assert.equal(result.items[0].active, true);
  assert.equal(result.items[0].featured, true);

  assert.equal(result.items[1].slug, 'brass-lamp');
  assert.equal(result.items[1].categoryId, 'cat-home');
  assert.equal(result.items[1].active, false);
  assert.equal(result.items[1].featured, false);

  assert.match(result.errors[0].message, /Duplicate slug/i);
  assert.match(result.errors[1].message, /positive number/i);
  assert.match(result.errors[2].message, /exceed selling price/i);
  assert.match(result.errors[3].message, /https/i);
  assert.match(result.errors[4].message, /Invalid image URL/i);
  assert.match(result.errors[5].message, /Unknown category/i);
});

test('buildBulkProductsCsvTemplate and serializeProductsToCsv roundtrip valid products without formula injection', () => {
  const template = buildBulkProductsCsvTemplate(TEST_CATEGORIES);
  const templateParsed = parseBulkProductsCsv(template, TEST_CATEGORIES);
  assert.equal(templateParsed.errors.length, 0);
  assert.equal(templateParsed.items.length, 1);

  const exported = serializeProductsToCsv([
    {
      id: 'p1',
      name: '=HYPERLINK("https://evil.example")',
      slug: 'safe-kurti',
      description: 'Safe description, with comma',
      price: 749,
      originalPrice: 1299,
      categoryId: 'cat-women',
      categoryName: 'Women',
      categorySlug: 'women',
      affiliateUrl: 'https://www.meesho.com/kurti/p/123',
      active: true,
      featured: true,
      images: [
        'https://cdn.example.com/1-full.webp',
        'https://cdn.example.com/2-full.webp',
      ],
      highlights: ['Pure cotton', 'Festive trim'],
      createdBy: null,
      createdAt: '2026-12-08T00:00:00Z',
      updatedAt: '2026-12-08T00:00:00Z',
    },
  ]);

  assert.match(exported, /'=HYPERLINK/);
  const reimported = parseBulkProductsCsv(exported, TEST_CATEGORIES);
  assert.equal(reimported.errors.length, 0);
  assert.equal(reimported.items.length, 1);
  assert.equal(reimported.items[0].price, 749);
  assert.equal(
    reimported.items[0].affiliateUrl,
    'https://www.meesho.com/kurti/p/123',
  );
  assert.equal(reimported.items[0].images.length, 2);
});
