import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SAMPLE_PRODUCTS } from '../data/sampleCatalog';
import {
  isValidJsonCatalogPayload,
  shouldServeBundledPreviewCatalog,
} from './previewCatalogFallback';

test('isValidJsonCatalogPayload rejects HTML SPA fallback responses and accepts valid JSON catalog payloads', () => {
  assert.equal(isValidJsonCatalogPayload('text/html; charset=utf-8', null), false);
  assert.equal(
    isValidJsonCatalogPayload('text/html', { products: [], categories: [] }),
    false,
  );
  assert.equal(isValidJsonCatalogPayload('application/json', null), false);
  assert.equal(
    isValidJsonCatalogPayload('application/json; charset=utf-8', {
      categories: [{ id: 'cat-women' }],
      products: [{ id: 'tp-sample-01' }],
    }),
    true,
  );
});

test('shouldServeBundledPreviewCatalog keeps preview catalog active on both AI Studio Preview and Netlify production builds', () => {
  assert.equal(
    shouldServeBundledPreviewCatalog({
      dataMode: 'preview',
      isProd: true,
      reason: 'initial',
    }),
    true,
  );
  assert.equal(
    shouldServeBundledPreviewCatalog({
      dataMode: 'preview',
      isProd: true,
      reason: 'api_unavailable',
    }),
    true,
  );
  assert.equal(
    shouldServeBundledPreviewCatalog({
      dataMode: 'supabase',
      isProd: true,
      reason: 'supabase_schema_or_rls_fallback',
    }),
    true,
  );
  assert.equal(
    shouldServeBundledPreviewCatalog({
      dataMode: 'supabase',
      isProd: false,
      reason: 'supabase_schema_or_rls_fallback',
    }),
    true,
  );
  assert.equal(
    shouldServeBundledPreviewCatalog({
      dataMode: 'supabase',
      isProd: true,
      reason: 'api_unavailable',
    }),
    true,
  );

  const bundledSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/data/bundledSampleImages.ts'),
    'utf8',
  );
  assert.match(bundledSrc, /BUNDLED_CATEGORY_COVER_IMAGES_BY_SLUG/);
  assert.match(bundledSrc, /'home-living':\s*sampleBrassLampImg/);
});

test('every static sample image path exists with exact case-sensitive filename in src/assets/images', () => {
  const imagesDir = path.resolve(process.cwd(), 'src/assets/images');
  const actualFiles = new Set(fs.readdirSync(imagesDir));
  const referencedPaths = new Set<string>();

  for (const product of SAMPLE_PRODUCTS) {
    if (product.image) referencedPaths.add(product.image);
    for (const img of product.images) {
      if (img) referencedPaths.add(img);
    }
  }

  assert.ok(referencedPaths.size >= 10);
  for (const rawPath of referencedPaths) {
    assert.ok(
      rawPath.startsWith('/src/assets/images/'),
      `Unexpected non-local image path: ${rawPath}`,
    );
    const filename = rawPath.slice('/src/assets/images/'.length);
    assert.equal(
      actualFiles.has(filename),
      true,
      `Missing or case-mismatched asset file: ${filename}`,
    );
  }
});

test('Netlify SPA redirect configuration is present for direct loads and route refreshes', () => {
  const redirectsPath = path.resolve(process.cwd(), 'public/_redirects');
  const netlifyTomlPath = path.resolve(process.cwd(), 'netlify.toml');

  assert.equal(fs.existsSync(redirectsPath), true);
  assert.equal(fs.existsSync(netlifyTomlPath), true);

  const redirectsContent = fs.readFileSync(redirectsPath, 'utf8');
  const tomlContent = fs.readFileSync(netlifyTomlPath, 'utf8');

  assert.match(redirectsContent, /\/\*\s+\/index\.html\s+200/);
  assert.match(tomlContent, /publish\s*=\s*"dist"/);
  assert.match(tomlContent, /to\s*=\s*"\/index\.html"/);
});
