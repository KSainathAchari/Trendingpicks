import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getPrimaryProductImage,
  MAX_PRODUCT_IMAGE_BYTES,
  normalizeProductImages,
  removeImageAt,
  reorderImages,
  replaceImageAt,
  setPrimaryImage,
  validateImageFile,
  validateProductImageUrl,
} from './productImages.ts';

test('normalizeProductImages prioritizes ordered imageUrls, deduplicates, allows 5+ additional images up to 12, and supports legacy 1-image fallback', () => {
  const gallery = normalizeProductImages('https://cdn.example.com/legacy.jpg', [
    ' https://cdn.example.com/1.jpg ',
    'https://cdn.example.com/2.jpg',
    'https://cdn.example.com/1.jpg',
    'javascript:alert(1)',
    'https://cdn.example.com/3.jpg',
    'https://cdn.example.com/4.jpg',
    'https://cdn.example.com/5.jpg',
  ]);

  assert.deepEqual(gallery, [
    'https://cdn.example.com/1.jpg',
    'https://cdn.example.com/2.jpg',
    'https://cdn.example.com/3.jpg',
    'https://cdn.example.com/4.jpg',
    'https://cdn.example.com/5.jpg',
  ]);

  // Legacy product with only image_url continues working cleanly
  const legacyOnly = normalizeProductImages('/src/assets/images/sample.jpg', []);
  assert.deepEqual(legacyOnly, ['/src/assets/images/sample.jpg']);

  // Empty product stays empty without crashing or generating fake images
  assert.deepEqual(normalizeProductImages('', []), []);

  // Exact counts (1, 3, 4, 6) are preserved per product without padding or truncation below 12
  const makeUrls = (prefix: string, n: number) =>
    Array.from({ length: n }, (_, i) => `https://cdn.example.com/${prefix}-${i + 1}.jpg`);
  assert.equal(normalizeProductImages(null, makeUrls('prod-d', 1)).length, 1);
  assert.equal(normalizeProductImages(null, makeUrls('prod-b', 3)).length, 3);
  assert.equal(normalizeProductImages(null, makeUrls('prod-a', 4)).length, 4);
  assert.equal(normalizeProductImages(null, makeUrls('prod-c', 6)).length, 6);
});

test('getPrimaryProductImage always selects the first gallery image', () => {
  assert.equal(
    getPrimaryProductImage({
      image: 'https://cdn.example.com/old.jpg',
      images: [
        'https://cdn.example.com/first.jpg',
        'https://cdn.example.com/second.jpg',
      ],
    }),
    'https://cdn.example.com/first.jpg',
  );

  assert.equal(
    getPrimaryProductImage({
      image: '/src/assets/images/kurti.jpg',
      images: [],
    }),
    '/src/assets/images/kurti.jpg',
  );
});

test('validateImageFile enforces allowed formats and 5 MB max size', () => {
  assert.equal(
    validateImageFile({ name: 'kurti.jpg', type: 'image/jpeg', size: 500_000 })
      .valid,
    true,
  );
  assert.equal(
    validateImageFile({ name: 'kurti.webp', type: 'image/webp', size: 1_200_000 })
      .valid,
    true,
  );
  assert.equal(
    validateImageFile({
      name: 'huge.png',
      type: 'image/png',
      size: MAX_PRODUCT_IMAGE_BYTES + 1,
    }).valid,
    false,
  );
  assert.equal(
    validateImageFile({ name: 'empty.jpg', type: 'image/jpeg', size: 0 }).valid,
    false,
  );
  assert.equal(
    validateImageFile({ name: 'vector.svg', type: 'image/svg+xml', size: 1024 })
      .valid,
    false,
  );
});

test('validateProductImageUrl accepts HTTPS, relative paths, blob:, and raster data URIs while rejecting unsafe schemes', () => {
  assert.equal(
    validateProductImageUrl('https://cdn.example.com/photo.jpg').valid,
    true,
  );
  assert.equal(validateProductImageUrl('/src/assets/images/a.jpg').valid, true);
  assert.equal(
    validateProductImageUrl('blob:http://localhost:3000/1234-5678').valid,
    true,
  );
  assert.equal(
    validateProductImageUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==').valid,
    true,
  );
  assert.equal(
    validateProductImageUrl('data:image/svg+xml;base64,PHN2Zz4=').valid,
    false,
  );
  assert.equal(validateProductImageUrl('http://cdn.example.com/a.jpg').valid, false);
  assert.equal(validateProductImageUrl('javascript:alert(1)').valid, false);
});

test('reorderImages, setPrimaryImage, removeImageAt, and replaceImageAt maintain gallery integrity', () => {
  const initial = ['img1.jpg', 'img2.jpg', 'img3.jpg', 'img4.jpg'].map(
    (name) => `https://cdn.example.com/${name}`,
  );

  const reordered = reorderImages(initial, 2, 1);
  assert.deepEqual(reordered, [
    'https://cdn.example.com/img1.jpg',
    'https://cdn.example.com/img3.jpg',
    'https://cdn.example.com/img2.jpg',
    'https://cdn.example.com/img4.jpg',
  ]);

  const promoted = setPrimaryImage(reordered, 3);
  assert.equal(promoted[0], 'https://cdn.example.com/img4.jpg');
  assert.equal(promoted.length, 4);

  const removed = removeImageAt(promoted, 1);
  assert.equal(removed.length, 3);
  assert.equal(removed.includes('https://cdn.example.com/img1.jpg'), false);

  const replaced = replaceImageAt(
    removed,
    1,
    'https://cdn.example.com/replacement.webp',
  );
  assert.equal(replaced[1], 'https://cdn.example.com/replacement.webp');
  assert.equal(replaced.length, 3);
});
