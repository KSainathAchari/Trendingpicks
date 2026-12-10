import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  formatSupabaseAuthError,
  isMissingColumnError,
  isMissingSupabaseSchemaError,
  isSupabasePermissionError,
} from './supabaseErrors.ts';
import {
  evaluateSupabaseConfig,
  getSupabaseConfigStatus,
  isSupabaseConfigured,
} from '../lib/supabase.ts';
import {
  clearClickDedupeLocks,
  fetchLiveClickAnalyticsFromSupabase,
  recordAffiliateClick,
  sanitizeClickSource,
  summarizeClickEvents,
} from './analyticsService.ts';
import {
  deleteCategoryInSupabase,
  mapCategoryRow,
  updateCategoryInSupabase,
} from './categoryService.ts';
import {
  createProductInSupabase,
  deleteProductInSupabase,
  fetchActiveProducts,
  fetchAdminProductsAndCounts,
  mapProductRow,
  updateProductInSupabase,
} from './productService.ts';
import { mapActivityLogRow } from './activityLogService.ts';
import { uploadProductOrCategoryImage } from './storageService.ts';
import {
  getLatestAdminRequest,
  resolveUserDisplayName,
} from '../utils/profileMenu.ts';
import { formatDashboardRoleLabel } from '../utils/roleDisplay.ts';
import {
  addCustomerWishlistItem,
  clearCustomerWishlistInSupabase,
  fetchCustomerPreferences,
  fetchCustomerWishlistIds,
  fetchOwnerCustomerSummaries,
  isValidUuid,
  mergeCustomerWishlistItems,
  removeCustomerWishlistItem,
  upsertCustomerPreferences,
  WishlistSchemaMissingError,
} from './customerService.ts';

test('supabase client wrapper stays safe when env vars are unset or hold deleted project, and activates for new credentials', () => {
  const status = getSupabaseConfigStatus();
  assert.equal(typeof status.configured, 'boolean');
  assert.equal(isSupabaseConfigured(), status.configured);

  assert.equal(evaluateSupabaseConfig({}).configured, false);
  assert.equal(
    evaluateSupabaseConfig({
      VITE_SUPABASE_URL: 'https://lolaqjjckycrofrrclau.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'legacy-key',
    }).configured,
    false,
  );
  assert.equal(
    evaluateSupabaseConfig({
      VITE_SUPABASE_URL: 'https://newprojectref.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_new_example',
    }).configured,
    true,
  );
});

test('mapCategoryRow and mapProductRow normalize PostgreSQL rows for single and multi-image products cleanly', () => {
  const category = mapCategoryRow({
    id: '11111111-1111-1111-1111-111111111111',
    name: 'Festive Ethnic',
    slug: 'festive-ethnic',
    description: 'Curated festive ensembles',
    image_url: 'https://cdn.example.com/ethnic.jpg',
    active: true,
    created_at: '2026-12-02T01:00:00.000Z',
  });
  assert.equal(category.slug, 'festive-ethnic');
  assert.equal(category.imageUrl, 'https://cdn.example.com/ethnic.jpg');
  assert.equal(category.active, true);

  const multiImageProduct = mapProductRow({
    id: '22222222-2222-2222-2222-222222222222',
    name: 'Silk Kurti Set',
    slug: 'silk-kurti-set',
    description: 'Breathable festive cotton-silk kurti set',
    price: '849.00',
    original_price: '1299.00',
    image_url: 'https://cdn.example.com/legacy.jpg',
    image_urls: [
      'https://cdn.example.com/kurti-1.jpg',
      'https://cdn.example.com/kurti-2.jpg',
      'https://cdn.example.com/kurti-3.jpg',
      'https://cdn.example.com/kurti-4.jpg',
    ],
    category_id: category.id,
    affiliate_url:
      'https://www.meesho.com/silk-kurti/p/101?utm_source=tp&aff_id=42',
    active: true,
    featured: true,
    highlights: ['Handwoven border', 'Matching dupatta'],
    created_at: '2026-12-02T02:00:00.000Z',
    updated_at: '2026-12-02T03:00:00.000Z',
    categories: { id: category.id, name: category.name, slug: category.slug },
  });

  assert.equal(multiImageProduct.price, 849);
  assert.equal(multiImageProduct.originalPrice, 1299);
  assert.equal(multiImageProduct.category, 'Festive Ethnic');
  assert.equal(multiImageProduct.isSample, false);
  assert.equal(multiImageProduct.image, 'https://cdn.example.com/kurti-1.jpg');
  assert.equal(multiImageProduct.images.length, 4);
  assert.equal(
    multiImageProduct.affiliateUrl,
    'https://www.meesho.com/silk-kurti/p/101?utm_source=tp&aff_id=42',
  );
  assert.equal(multiImageProduct.updatedAt, '2026-12-02');

  // Legacy single-image row without image_urls continues working seamlessly
  const legacyProduct = mapProductRow({
    id: '33333333-3333-3333-3333-333333333333',
    name: 'Legacy Brass Lamp',
    slug: 'legacy-brass-lamp',
    price: 999,
    image_url: 'https://cdn.example.com/brass-lamp.jpg',
    category_id: category.id,
    affiliate_url: 'https://www.meesho.com/brass-lamp/p/202',
  });
  assert.equal(legacyProduct.image, 'https://cdn.example.com/brass-lamp.jpg');
  assert.deepEqual(legacyProduct.images, ['https://cdn.example.com/brass-lamp.jpg']);
});

test('sanitizeClickSource and summarizeClickEvents aggregate Meesho click events accurately', () => {
  assert.equal(sanitizeClickSource('  product_details?x=1 '), 'product_details_x_1');
  assert.equal(sanitizeClickSource(''), 'product_details');

  const overview = summarizeClickEvents([
    {
      id: 'c1',
      productId: 'p1',
      productName: 'Silk Kurti',
      clickedAt: '2026-12-02T04:00:00.000Z',
      source: 'product_details',
    },
    {
      id: 'c2',
      productId: 'p1',
      productName: 'Silk Kurti',
      clickedAt: '2026-12-02T05:00:00.000Z',
      source: 'hero_carousel',
    },
    {
      id: 'c3',
      productId: 'p2',
      productName: 'Brass Lamp',
      clickedAt: '2026-12-02T04:30:00.000Z',
      source: 'product_card',
    },
  ]);

  assert.equal(overview.totalClicks, 3);
  assert.equal(overview.topProductId, 'p1');
  assert.equal(overview.topProductName, 'Silk Kurti');
  assert.equal(overview.byProduct.p1.totalClicks, 2);
  assert.equal(overview.byProduct.p1.lastClickedAt, '2026-12-02T05:00:00.000Z');
  assert.equal(overview.byProduct.p2.totalClicks, 1);
  assert.equal(overview.byDate.length, 1);
  assert.equal(overview.byDate[0].date, '2026-12-02');
  assert.equal(overview.byDate[0].totalClicks, 3);
  assert.equal(overview.byDate[0].uniqueProducts, 2);
  assert.equal(overview.recentEvents.length, 3);
});

test('supabase error classifiers distinguish missing schema, missing columns, permission errors, and auth errors cleanly', () => {
  assert.equal(
    isMissingSupabaseSchemaError({
      code: 'PGRST205',
      message: "Could not find the table 'public.products' in the schema cache",
    }),
    true,
  );
  assert.equal(
    isMissingColumnError(
      { code: '42703', message: 'column products.image_urls does not exist' },
      'image_urls',
    ),
    true,
  );
  assert.equal(
    isSupabasePermissionError(new Error('42501: permission denied for table categories')),
    true,
  );
  assert.equal(
    isSupabasePermissionError(new Error('Invalid API key')),
    true,
  );
  assert.match(
    formatSupabaseAuthError({ message: 'Invalid login credentials' }),
    /Incorrect email address or password/i,
  );
  assert.match(
    formatSupabaseAuthError({ message: 'Email not confirmed' }),
    /not been confirmed/i,
  );
});

test('new Supabase SQL migrations, multi-image gallery, admin dashboard sections, and RBAC routes are wired properly', () => {
  const appTsx = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const detailsTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/ProductDetailsPage.tsx'),
    'utf8',
  );
  const dashboardTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/AdminDashboardPage.tsx'),
    'utf8',
  );
  const footerTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/Footer.tsx'),
    'utf8',
  );
  const productsSectionTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/AdminProductsSection.tsx'),
    'utf8',
  );
  const galleryTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ProductImageGallery.tsx'),
    'utf8',
  );
  const productServiceTs = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/productService.ts'),
    'utf8',
  );
  const migration001 = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/001_initial_schema.sql'),
    'utf8',
  );
  const migration002 = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/002_admin_profiles_and_roles.sql'),
    'utf8',
  );
  const migration003 = fs.readFileSync(
    path.resolve(
      process.cwd(),
      'supabase/migrations/003_gallery_carousel_activity_logs_and_storage.sql',
    ),
    'utf8',
  );

  assert.match(appTsx, /\/admin/);
  assert.match(appTsx, /\/admin\/dashboard/);
  assert.match(appTsx, /\/admin\/login/);
  assert.match(appTsx, /\/admin\/register/);
  assert.match(appTsx, /\/admin\/reset-password/);
  assert.doesNotMatch(appTsx, /\/gallery-studio|FrontendGalleryStudioPage/);
  assert.doesNotMatch(footerTsx, /Gallery Studio|\/gallery-studio/);
  assert.match(detailsTsx, /ProductImageGallery/);
  assert.match(galleryTsx, /gallery-dots/);
  assert.match(galleryTsx, /single-image-notice/);
  assert.match(dashboardTsx, /AdminProductsSection/);
  assert.match(dashboardTsx, /AdminCategoriesSection/);
  assert.match(dashboardTsx, /AdminCarouselSection/);
  assert.match(dashboardTsx, /AdminAffiliateSection/);
  assert.match(dashboardTsx, /AdminAffiliateSalesSection/);
  assert.match(dashboardTsx, /AdminUsersSection/);
  assert.match(productsSectionTsx, /AdminImageManager/);

  // New SQL migrations prepare all tables, triggers, storage bucket, and RLS policies
  assert.match(migration001, /create table if not exists public\.categories/i);
  assert.match(migration001, /create table if not exists public\.products/i);
  assert.match(migration001, /create table if not exists public\.admin_users/i);
  assert.match(migration001, /create table if not exists public\.click_analytics/i);
  assert.match(migration001, /record_affiliate_click/i);
  assert.match(migration002, /create table if not exists public\.user_profiles/i);
  assert.match(migration002, /handle_auth_user_profile/i);
  assert.match(migration002, /prevent_last_super_admin_removal/i);
  assert.match(migration003, /add column if not exists image_urls/i);
  assert.match(migration003, /add column if not exists carousel_enabled/i);
  assert.match(migration003, /create table if not exists public\.admin_activity_logs/i);
  assert.match(migration003, /enforce_admin_activity_log_actor/i);
  assert.match(migration003, /product-images/i);

  // productService reads and writes multi-image image_urls + carousel fields while preserving legacy fallback
  assert.match(productServiceTs, /PRODUCT_SELECT[\s\S]*image_urls/);
  assert.match(productServiceTs, /fullPayload[\s\S]*image_urls/);
  assert.match(productServiceTs, /LEGACY_PRODUCT_SELECT/);

  const activity = mapActivityLogRow({
    id: 'log-1',
    actor_user_id: 'u-1',
    actor_name: 'Owner',
    actor_email: 'owner@example.com',
    actor_role: 'admin',
    action: 'Created product',
    target_type: 'product',
    target_id: 'p-1',
    target_name: 'Kurti Set',
    created_at: '2026-12-05T08:00:00.000Z',
  });
  assert.equal(activity.actorRole, 'admin');
  assert.equal(activity.targetType, 'product');
  assert.equal(activity.targetName, 'Kurti Set');
});

test('frontend Supabase client never exposes service_role, hardcoded project URLs, or ADMIN_PASSCODE', () => {
  const supabaseLib = fs.readFileSync(
    path.resolve(process.cwd(), 'src/lib/supabase.ts'),
    'utf8',
  );
  const adminAuthTs = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/adminAuthService.ts'),
    'utf8',
  );
  const codeOnly = supabaseLib
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.match(codeOnly, /VITE_SUPABASE_URL/);
  assert.match(codeOnly, /VITE_SUPABASE_ANON_KEY/);
  assert.match(codeOnly, /VITE_SUPABASE_PUBLISHABLE_KEY/);
  assert.doesNotMatch(codeOnly, /ADMIN_PASSCODE/);
  assert.doesNotMatch(codeOnly, /service_role/i);
  assert.doesNotMatch(adminAuthTs, /ADMIN_PASSCODE/);
  assert.doesNotMatch(adminAuthTs, /service_role/i);
});

test('existing hamburger menu includes Admin Dashboard in order with icon, active highlight, and single responsive trigger', () => {
  const headerTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/Header.tsx'),
    'utf8',
  );
  const navigationTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/Navigation.tsx'),
    'utf8',
  );

  // Preserve single hamburger trigger in Header across devices
  const triggerMatches = headerTsx.match(/hamburger-menu-trigger/g) ?? [];
  assert.equal(triggerMatches.length, 1);

  // Preserve exact menu order: Home -> All Categories -> How It Works -> Admin Dashboard
  const homeIdx = navigationTsx.indexOf("{ label: 'Home', to: '/' }");
  const categoriesIdx = navigationTsx.indexOf(
    "{ label: 'All Categories', to: '/categories' }",
  );
  const howItWorksIdx = navigationTsx.indexOf(
    "{ label: 'How It Works', to: '/#how-it-works' }",
  );
  const adminIdx = navigationTsx.indexOf(
    "{ label: 'Admin Dashboard', to: '/admin/dashboard', icon: 'dashboard' }",
  );

  assert.ok(homeIdx !== -1 && categoriesIdx > homeIdx);
  assert.ok(howItWorksIdx > categoriesIdx);
  assert.ok(adminIdx > howItWorksIdx);
  assert.match(navigationTsx, /LayoutDashboard/);
  assert.match(navigationTsx, /pathname === '\/admin\/dashboard'/);
});

test('recordAffiliateClick invokes public.record_affiliate_click RPC only, avoids direct inserts, and deduplicates rapid double-clicks', async () => {
  clearClickDedupeLocks();
  const rpcCalls: Array<{ fn: string; args: unknown }> = [];
  let directInsertCalled = false;

  const mockClient = {
    rpc: async (fn: string, args: unknown) => {
      rpcCalls.push({ fn, args });
      return { data: 'click-uuid-101', error: null };
    },
    from: () => ({
      insert: async () => {
        directInsertCalled = true;
        return { error: null };
      },
    }),
  };

  const first = await recordAffiliateClick('prod-uuid-1', 'product_details?ref=1', true, {
    client: mockClient as never,
    productName: 'Kurti Set',
  });
  const secondRapid = await recordAffiliateClick('prod-uuid-1', 'product_details?ref=1', true, {
    client: mockClient as never,
    productName: 'Kurti Set',
  });

  assert.equal(directInsertCalled, false);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].fn, 'record_affiliate_click');
  assert.deepEqual(rpcCalls[0].args, {
    p_product_id: 'prod-uuid-1',
    p_source: 'product_details_ref_1',
  });
  assert.equal(first.ok, true);
  assert.equal(first.clickId, 'click-uuid-101');
  assert.equal(first.event?.productId, 'prod-uuid-1');
  assert.equal(secondRapid.ok, true);
  assert.equal(secondRapid.deduplicated, true);

  // Different product records cleanly without interfering
  const otherProduct = await recordAffiliateClick('prod-uuid-2', 'product_card', true, {
    client: mockClient as never,
    productName: 'Brass Lamp',
  });
  assert.equal(otherProduct.ok, true);
  assert.equal(rpcCalls.length, 2);
});

test('fetchAdminProductsAndCounts and fetchLiveClickAnalyticsFromSupabase return exact DB counts (including 0) and throw clear errors on failure', async () => {
  const emptyClient = {
    from: (table: string) => {
      const builder = {
        select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
          if (opts?.head) {
            return {
              eq: async () => ({ count: 0, error: null }),
              gte: async () => ({ count: 0, error: null }),
              then: (resolve: (val: unknown) => void) =>
                resolve({ count: 0, error: null }),
            };
          }
          return {
            order: () => ({
              range: async () => ({ data: [], error: null }),
            }),
          };
        },
      };
      assert.ok(table === 'products' || table === 'click_analytics');
      return builder;
    },
  };

  const emptyProducts = await fetchAdminProductsAndCounts(emptyClient as never);
  assert.deepEqual(emptyProducts.counts, { total: 0, active: 0, inactive: 0 });
  assert.equal(emptyProducts.products.length, 0);

  const emptyClicks = await fetchLiveClickAnalyticsFromSupabase({
    client: emptyClient as never,
  });
  assert.deepEqual(emptyClicks.exactCounts, {
    totalClicks: 0,
    todayClicks: 0,
    last7DaysClicks: 0,
    last30DaysClicks: 0,
  });
  assert.equal(emptyClicks.events.length, 0);

  const failingClient = {
    from: () => ({
      select: () => ({
        eq: async () => ({ count: null, error: { code: '42501', message: 'permission denied' } }),
        gte: async () => ({ count: null, error: { code: '42501', message: 'permission denied' } }),
        then: (resolve: (val: unknown) => void) =>
          resolve({ count: null, error: { code: '42501', message: 'permission denied' } }),
      }),
    }),
  };

  await assert.rejects(
    () => fetchAdminProductsAndCounts(failingClient as never),
    /permission denied/i,
  );
  await assert.rejects(
    () => fetchLiveClickAnalyticsFromSupabase({ client: failingClient as never }),
    /permission denied/i,
  );
});

test('storefront removes demo click seed data, wires all Buy on Meesho CTAs, and never counts page visits as clicks', () => {
  const catalogContextTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/context/CatalogContext.tsx'),
    'utf8',
  );
  const productDetailsTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/ProductDetailsPage.tsx'),
    'utf8',
  );
  const productCardTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ProductCard.tsx'),
    'utf8',
  );
  const heroCarouselTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/HeroProductCarousel.tsx'),
    'utf8',
  );
  const wishlistDrawerTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/WishlistDrawer.tsx'),
    'utf8',
  );

  // Zero demo click history in CatalogContext
  assert.doesNotMatch(catalogContextTsx, /createInitialDemoClickEvents/);

  // Every storefront Buy on Meesho CTA records affiliate click and validates HTTPS affiliate URL
  for (const source of [productDetailsTsx, productCardTsx, heroCarouselTsx, wishlistDrawerTsx]) {
    assert.match(source, /recordSessionAffiliateClick/);
    assert.match(source, /isValidAffiliateUrl/);
  }

  // Visiting ProductDetailsPage must never trigger click recording in an effect on load
  assert.doesNotMatch(productDetailsTsx, /useEffect/);
});

test('setup_complete.sql bundles all migrations idempotently and verifyAdminAccountForUser surfaces clear missing-table error', async () => {
  const setupSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/setup_complete.sql'),
    'utf8',
  );
  assert.match(setupSql, /create table if not exists public\.categories/i);
  assert.match(setupSql, /create table if not exists public\.products/i);
  assert.match(setupSql, /create table if not exists public\.admin_users/i);
  assert.match(setupSql, /create table if not exists public\.user_profiles/i);
  assert.match(setupSql, /create table if not exists public\.click_analytics/i);
  assert.match(setupSql, /create table if not exists public\.admin_activity_logs/i);
  assert.match(setupSql, /notify pgrst, 'reload schema';/i);

  const { verifyAdminAccountForUser } = await import('./adminAuthService.ts');
  const mockMissingSchemaClient = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: null,
            error: {
              code: 'PGRST205',
              message: "Could not find the table 'public.admin_users' in the schema cache",
            },
          }),
        }),
      }),
    }),
  };

  await assert.rejects(
    () =>
      verifyAdminAccountForUser(
        { id: 'user-1', email: 'admin@example.com' } as never,
        mockMissingSchemaClient as never,
      ),
    /Database tables are not initialized yet/i,
  );
});

test('signInAdminWithEmail authorizes verified admin (and normalizes pre-migration super_admin row) while rejecting customers/users', async () => {
  const {
    checkSupabaseAdminSchemaStatus,
    fetchTeamDirectory,
    signInAdminWithEmail,
    UNAUTHORIZED_ADMIN_MESSAGE,
    UnauthorizedAdminError,
  } = await import('./adminAuthService.ts');

  assert.equal(typeof fetchTeamDirectory, 'function');

  const buildAuthClient = (opts: {
    user: { id: string; email: string; email_confirmed_at: string | null; user_metadata?: { full_name?: string } };
    adminRow: { id: string; user_id: string; role: string; created_at?: string } | null;
    missingSchema?: boolean;
  }) => {
    let signedOut = false;
    return {
      wasSignedOut: () => signedOut,
      auth: {
        signInWithPassword: async () => ({
          data: {
            user: opts.user,
            session: { access_token: 'jwt-token', user: opts.user },
          },
          error: null,
        }),
        signOut: async () => {
          signedOut = true;
          return { error: null };
        },
      },
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: table === 'admin_users' ? opts.adminRow : null,
              error: null,
            }),
          }),
          limit: async () => {
            if (opts.missingSchema && (table === 'user_profiles' || table === 'admin_activity_logs')) {
              return { data: null, error: { code: 'PGRST205', message: `Could not find ${table}` } };
            }
            if (table === 'admin_users' || table === 'user_profiles' || table === 'admin_activity_logs') {
              return { data: null, error: { code: '42501', message: 'permission denied' } };
            }
            return { data: [], error: null };
          },
        }),
      }),
    };
  };

  // 1. Existing owner row with 'owner' (or legacy 'super_admin') authenticates with 'owner' privileges
  const legacyOwnerClient = buildAuthClient({
    user: {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'owner@trendingpicks.com',
      email_confirmed_at: '2026-12-05T00:00:00Z',
      user_metadata: { full_name: 'Website Owner' },
    },
    adminRow: {
      id: 'adm-1',
      user_id: '11111111-1111-4111-8111-111111111111',
      role: 'owner',
    },
  });
  const ownerProfile = await signInAdminWithEmail(
    'owner@trendingpicks.com',
    'StrongPass!99',
    legacyOwnerClient as never,
  );
  assert.equal(ownerProfile.role, 'owner');
  assert.equal(ownerProfile.userId, '11111111-1111-4111-8111-111111111111');
  assert.equal(legacyOwnerClient.wasSignedOut(), false);

  // 2. Confirmed Owner-approved Admin succeeds cleanly (even with mixed whitespace/case)
  const adminClient = buildAuthClient({
    user: {
      id: '22222222-2222-4222-8222-222222222222',
      email: 'approved-admin@trendingpicks.com',
      email_confirmed_at: '2026-12-05T00:00:00Z',
    },
    adminRow: {
      id: 'adm-2',
      user_id: '22222222-2222-4222-8222-222222222222',
      role: ' Admin ',
    },
  });
  const verifiedProfile = await signInAdminWithEmail(
    'approved-admin@trendingpicks.com',
    'StrongPass!99',
    adminClient as never,
  );
  assert.equal(verifiedProfile.role, 'admin');
  assert.equal(adminClient.wasSignedOut(), false);

  // 3. Ordinary confirmed customer without public.admin_users row is rejected and signed out
  const unauthorizedClient = buildAuthClient({
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'customer@example.com',
      email_confirmed_at: '2026-12-05T00:00:00Z',
    },
    adminRow: null,
    missingSchema: true,
  });
  await assert.rejects(
    () =>
      signInAdminWithEmail(
        'customer@example.com',
        'StrongPass!99',
        unauthorizedClient as never,
      ),
    (err: unknown) => {
      assert.ok(err instanceof UnauthorizedAdminError);
      assert.equal(err.message, UNAUTHORIZED_ADMIN_MESSAGE);
      assert.equal(err.authUserId, '33333333-3333-4333-8333-333333333333');
      assert.ok(err.missingSchemaParts.includes('002: public.user_profiles'));
      return true;
    },
  );
  assert.equal(unauthorizedClient.wasSignedOut(), true);

  // 4. Non-admin 'user' role is rejected and signed out
  const customerRoleClient = buildAuthClient({
    user: {
      id: '44444444-4444-4444-8444-444444444444',
      email: 'user@example.com',
      email_confirmed_at: '2026-12-05T00:00:00Z',
    },
    adminRow: {
      id: 'adm-4',
      user_id: '44444444-4444-4444-8444-444444444444',
      role: 'user',
    },
  });
  await assert.rejects(
    () =>
      signInAdminWithEmail('user@example.com', 'StrongPass!99', customerRoleClient as never),
    (err: unknown) => err instanceof UnauthorizedAdminError,
  );
  assert.equal(customerRoleClient.wasSignedOut(), true);

  // 5. Unconfirmed email is rejected and signed out before admin check
  const unconfirmedClient = buildAuthClient({
    user: {
      id: '55555555-5555-4555-8555-555555555555',
      email: 'pending@example.com',
      email_confirmed_at: null,
    },
    adminRow: {
      id: 'adm-5',
      user_id: '55555555-5555-4555-8555-555555555555',
      role: 'admin',
    },
  });
  await assert.rejects(
    () =>
      signInAdminWithEmail(
        'pending@example.com',
        'StrongPass!99',
        unconfirmedClient as never,
      ),
    /not been confirmed/i,
  );
  assert.equal(unconfirmedClient.wasSignedOut(), true);

  // 6. Schema readiness helper catches missing 002/003/005 and passes when complete
  const partialReadiness = await checkSupabaseAdminSchemaStatus(
    unauthorizedClient as never,
  );
  assert.equal(partialReadiness.ready, false);
  assert.ok(partialReadiness.missingParts.includes('002: public.user_profiles'));

  const completeReadiness = await checkSupabaseAdminSchemaStatus(
    legacyOwnerClient as never,
  );
  assert.equal(completeReadiness.ready, true);
  assert.deepEqual(completeReadiness.missingParts, []);
});

test('Owner-controlled Admin Approval RPCs enforce Owner-only approvals, rejection, duplicate prevention, User portal auth, and instant revocation', async () => {
  const {
    approveAdminRequestAsOwner,
    fetchTeamDirectory,
    mapAdminRequestRow,
    markAdminRequestNotificationRead,
    promoteUserToAdminAsOwner,
    rejectAdminRequestAsOwner,
    revokeAdminAccessAsOwner,
    signInUserAccount,
    submitAdminAccessRequest,
    verifyAdminAccountForUser,
  } = await import('./adminAuthService.ts');

  const ownerUid = '11111111-1111-4111-8111-111111111111';
  const adminUid = '22222222-2222-4222-8222-222222222222';
  const normalUid = '33333333-3333-4333-8333-333333333333';

  let currentCallerUid = normalUid;
  const adminRoles = new Map<string, 'owner' | 'admin'>([[ownerUid, 'owner']]);
  const requestStore = new Map<
    string,
    {
      id: string;
      user_id: string;
      requester_name: string;
      requester_email: string;
      request_note: string;
      status: 'pending' | 'approved' | 'rejected';
      decision_note: string;
      reviewed_by: string | null;
      reviewed_at: string | null;
      notification_read: boolean;
      created_at: string;
      updated_at: string;
    }
  >();

  const mockRbacClient = {
    auth: {
      signInWithPassword: async () => ({
        data: {
          user: {
            id: currentCallerUid,
            email:
              currentCallerUid === ownerUid
                ? 'owner@trendingpicks.com'
                : currentCallerUid === adminUid
                  ? 'admin@trendingpicks.com'
                  : 'customer@example.com',
            email_confirmed_at: '2026-12-06T00:00:00Z',
            user_metadata: { full_name: 'Registered User' },
          },
          session: { access_token: 'tok' },
        },
        error: null,
      }),
      signOut: async () => ({ error: null }),
    },
    rpc: async (fn: string, args: Record<string, string>) => {
      if (fn === 'submit_admin_request') {
        if (adminRoles.has(currentCallerUid)) {
          return { data: null, error: { message: 'Your account already holds admin privileges' } };
        }
        const hasPending = [...requestStore.values()].some(
          (r) => r.user_id === currentCallerUid && r.status === 'pending',
        );
        if (hasPending) {
          return {
            data: null,
            error: {
              message: 'You already have a pending Admin access request awaiting Owner review',
            },
          };
        }
        const id = `req-${requestStore.size + 1}`;
        requestStore.set(id, {
          id,
          user_id: currentCallerUid,
          requester_name: 'Registered User',
          requester_email: 'customer@example.com',
          request_note: args.p_request_note ?? '',
          status: 'pending',
          decision_note: '',
          reviewed_by: null,
          reviewed_at: null,
          notification_read: false,
          created_at: '2026-12-06T01:00:00Z',
          updated_at: '2026-12-06T01:00:00Z',
        });
        return { data: id, error: null };
      }

      if (fn === 'approve_admin_request') {
        if (adminRoles.get(currentCallerUid) !== 'owner') {
          return { data: null, error: { message: 'Only the Website Owner can approve Admin access requests' } };
        }
        const req = requestStore.get(args.p_request_id);
        if (!req || req.status !== 'pending') {
          return { data: null, error: { message: 'Only pending Admin requests can be approved' } };
        }
        adminRoles.set(req.user_id, 'admin');
        req.status = 'approved';
        req.decision_note = args.p_decision_note ?? '';
        req.reviewed_by = currentCallerUid;
        req.reviewed_at = '2026-12-06T02:00:00Z';
        req.notification_read = false;
        return { data: null, error: null };
      }

      if (fn === 'reject_admin_request') {
        if (adminRoles.get(currentCallerUid) !== 'owner') {
          return { data: null, error: { message: 'Only the Website Owner can reject Admin access requests' } };
        }
        const req = requestStore.get(args.p_request_id);
        if (!req || req.status !== 'pending') {
          return { data: null, error: { message: 'Only pending Admin requests can be rejected' } };
        }
        req.status = 'rejected';
        req.decision_note = args.p_decision_note ?? '';
        req.reviewed_by = currentCallerUid;
        req.reviewed_at = '2026-12-06T02:05:00Z';
        req.notification_read = false;
        return { data: null, error: null };
      }

      if (fn === 'promote_user_to_admin') {
        if (adminRoles.get(currentCallerUid) !== 'owner') {
          return { data: null, error: { message: 'Only the Website Owner can promote users to Admin' } };
        }
        if (adminRoles.get(args.p_target_user_id) === 'owner') {
          return { data: null, error: { message: 'Website Owner privileges cannot be modified' } };
        }
        adminRoles.set(args.p_target_user_id, 'admin');
        return { data: null, error: null };
      }

      if (fn === 'revoke_admin_access') {
        if (adminRoles.get(currentCallerUid) !== 'owner') {
          return { data: null, error: { message: 'Only the Website Owner can revoke Admin access' } };
        }
        if (adminRoles.get(args.p_target_user_id) === 'owner') {
          return { data: null, error: { message: 'Website Owner privileges are permanent and cannot be revoked' } };
        }
        adminRoles.delete(args.p_target_user_id);
        return { data: null, error: null };
      }

      if (fn === 'mark_admin_request_notification_read') {
        const req = requestStore.get(args.p_request_id);
        if (req && req.user_id === currentCallerUid) {
          req.notification_read = true;
        }
        return { data: null, error: null };
      }

      return { data: null, error: { message: `Unknown RPC ${fn}` } };
    },
    from: (table: string) => {
      if (table === 'admin_users') {
        return {
          select: () => ({
            eq: (_col: string, uid: string) => ({
              maybeSingle: async () => {
                const role = adminRoles.get(uid);
                return {
                  data: role ? { id: `adm-${uid}`, user_id: uid, role } : null,
                  error: null,
                };
              },
            }),
            then: (resolve: (val: unknown) => void) =>
              resolve({
                data: [...adminRoles.entries()].map(([uid, role]) => ({
                  id: `adm-${uid}`,
                  user_id: uid,
                  role,
                })),
                error: null,
              }),
          }),
        };
      }
      if (table === 'user_profiles') {
        return {
          select: () => ({
            order: async () => ({
              data: [
                { user_id: ownerUid, full_name: 'Website Owner', email: 'owner@trendingpicks.com', created_at: '2026-12-01T00:00:00Z' },
                { user_id: adminUid, full_name: 'Helper Admin', email: 'admin@trendingpicks.com', created_at: '2026-12-02T00:00:00Z' },
                { user_id: normalUid, full_name: 'Registered User', email: 'customer@example.com', created_at: '2026-12-03T00:00:00Z' },
              ],
              error: null,
            }),
          }),
        };
      }
      return { select: async () => ({ data: [], error: null }) };
    },
  };

  // User stays signed in via User Account portal without gaining admin privileges
  currentCallerUid = normalUid;
  const userSession = await signInUserAccount(
    'customer@example.com',
    'StrongPass!99',
    mockRbacClient as never,
  );
  assert.equal(userSession.adminProfile, null);

  // User submits Admin request and cannot submit a duplicate pending request
  const firstReqId = await submitAdminAccessRequest('Please let me edit products', mockRbacClient as never);
  assert.equal(firstReqId, 'req-1');
  await assert.rejects(
    () => submitAdminAccessRequest('Duplicate request', mockRbacClient as never),
    /already have a pending Admin access request/i,
  );

  // Regular Admin CANNOT approve/reject requests, promote users, or revoke Owner/Admins
  currentCallerUid = ownerUid;
  await promoteUserToAdminAsOwner(adminUid, 'Direct promotion', mockRbacClient as never);
  currentCallerUid = adminUid;
  await assert.rejects(
    () => approveAdminRequestAsOwner(firstReqId, 'Self approve', mockRbacClient as never),
    /Only the Website Owner/i,
  );
  await assert.rejects(
    () => rejectAdminRequestAsOwner(firstReqId, 'Denied', mockRbacClient as never),
    /Only the Website Owner/i,
  );
  await assert.rejects(
    () => promoteUserToAdminAsOwner(normalUid, 'Promote', mockRbacClient as never),
    /Only the Website Owner/i,
  );
  await assert.rejects(
    () => revokeAdminAccessAsOwner(ownerUid, 'Attack', mockRbacClient as never),
    /Only the Website Owner/i,
  );

  // Owner approves User request -> User becomes Admin, notificationRead defaults to false until dismissed
  currentCallerUid = ownerUid;
  await approveAdminRequestAsOwner(firstReqId, 'Welcome to catalog management', mockRbacClient as never);
  const approvedAdminProfile = await verifyAdminAccountForUser(
    { id: normalUid, email: 'customer@example.com' } as never,
    mockRbacClient as never,
  );
  assert.equal(approvedAdminProfile?.role, 'admin');
  const mappedReq = mapAdminRequestRow(requestStore.get(firstReqId)!);
  assert.equal(mappedReq.status, 'approved');
  assert.equal(mappedReq.reviewedBy, ownerUid);
  assert.equal(mappedReq.notificationRead, false);

  // Requester marks decision notification as read
  currentCallerUid = normalUid;
  await markAdminRequestNotificationRead(firstReqId, mockRbacClient as never);
  assert.equal(requestStore.get(firstReqId)!.notification_read, true);

  // Team directory lists Owner -> Admins -> Users cleanly
  const directory = await fetchTeamDirectory(mockRbacClient as never);
  assert.deepEqual(
    directory.map((d) => d.role),
    ['owner', 'admin', 'admin'],
  );

  // Owner revokes Admin access -> target immediately loses Admin privileges; Owner cannot be revoked
  currentCallerUid = ownerUid;
  await revokeAdminAccessAsOwner(normalUid, 'Rotation complete', mockRbacClient as never);
  const revokedCheck = await verifyAdminAccountForUser(
    { id: normalUid, email: 'customer@example.com' } as never,
    mockRbacClient as never,
  );
  assert.equal(revokedCheck, null);
  await assert.rejects(
    () => revokeAdminAccessAsOwner(ownerUid, 'Cannot remove owner', mockRbacClient as never),
    /Website Owner privileges are permanent/i,
  );

  // Rejection flow preserves rejected status and keeps Admin access denied
  currentCallerUid = normalUid;
  const secondReqId = await submitAdminAccessRequest('Second try', mockRbacClient as never);
  currentCallerUid = ownerUid;
  await rejectAdminRequestAsOwner(secondReqId, 'Not needed right now', mockRbacClient as never);
  const rejectedRow = mapAdminRequestRow(requestStore.get(secondReqId)!);
  assert.equal(rejectedRow.status, 'rejected');
  assert.equal(rejectedRow.decisionNote, 'Not needed right now');
  assert.equal(
    await verifyAdminAccountForUser(
      { id: normalUid, email: 'customer@example.com' } as never,
      mockRbacClient as never,
    ),
    null,
  );
});

test('three-role DB model keeps owner/admin/user intact while UI displays owner as SUPER ADMIN and SQL migration 005 validates cleanly without destructive DDL', () => {
  assert.equal(formatDashboardRoleLabel('owner'), 'SUPER ADMIN');
  assert.equal(formatDashboardRoleLabel('admin'), 'Admin');
  assert.equal(formatDashboardRoleLabel('user'), 'User');

  const sidebarSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/AdminSidebarNav.tsx'),
    'utf8',
  );
  const dashboardSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/AdminDashboardPage.tsx'),
    'utf8',
  );
  const usersSectionSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/AdminUsersSection.tsx'),
    'utf8',
  );
  assert.match(sidebarSrc, /formatDashboardRoleLabel/);
  assert.match(dashboardSrc, /formatDashboardRoleLabel/);
  assert.match(usersSectionSrc, /formatDashboardRoleLabel/);

  for (const relPath of [
    'src/types/catalog.ts',
    'src/pages/AdminLoginPage.tsx',
    'src/pages/CustomerAccountPage.tsx',
    'src/components/admin/AdminRequestsSection.tsx',
    'src/components/admin/AdminOverviewSection.tsx',
    'src/context/CatalogContext.tsx',
  ]) {
    const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.doesNotMatch(
      content,
      /super_admin/,
      `Found prohibited super_admin DB role literal in ${relPath}`,
    );
  }

  const setupSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/setup_complete.sql'),
    'utf8',
  );
  const migration005 = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/005_owner_controlled_admin_approvals.sql'),
    'utf8',
  );
  const adminOnlySql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/admin_only_setup.sql'),
    'utf8',
  );

  for (const [label, sqlText] of [
    ['setup_complete.sql', setupSql],
    ['005_owner_controlled_admin_approvals.sql', migration005],
    ['admin_only_setup.sql', adminOnlySql],
  ] as const) {
    const noComments = sqlText.replace(/--.*$/gm, '');
    const dollarTags = noComments.match(/\$[a-zA-Z0-9_]*\$/g) ?? [];
    assert.ok(dollarTags.length >= 6, `${label} missing dollar tags`);
    const tagCounts = new Map<string, number>();
    for (const tag of dollarTags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
    for (const [tag, count] of tagCounts.entries()) {
      assert.equal(count % 2, 0, `${label}: unmatched dollar-quote tag ${tag}`);
    }

    const withoutDollarBodies = noComments.replace(
      /(\$[a-zA-Z0-9_]*\$)[\s\S]*?\1/g,
      '$$BODY$$',
    );
    const singleQuotes = (withoutDollarBodies.match(/'/g) ?? []).length;
    assert.equal(singleQuotes % 2, 0, `${label}: unbalanced single quotes`);

    assert.doesNotMatch(noComments, /\bdrop\s+table\b/i);
    assert.doesNotMatch(noComments, /\btruncate\b/i);
    assert.doesNotMatch(withoutDollarBodies, /\bdelete\s+from\b/i);
    assert.match(noComments, /create\s+or\s+replace\s+function\s+public\.is_owner/i);
    assert.match(noComments, /create\s+or\s+replace\s+function\s+public\.is_admin/i);
    assert.match(noComments, /create\s+or\s+replace\s+function\s+public\.protect_owner_admin_record/i);
    assert.match(noComments, /idx_admin_users_single_owner/i);
    assert.match(noComments, /idx_admin_requests_one_pending_per_user/i);
  }

  for (const [label, sqlText] of [
    ['setup_complete.sql', setupSql],
    ['005_owner_controlled_admin_approvals.sql', migration005],
  ] as const) {
    assert.match(sqlText, /public\.admin_requests/i, `${label} missing admin_requests`);
    assert.match(sqlText, /public\.submit_admin_request/i, `${label} missing submit_admin_request`);
    assert.match(sqlText, /public\.approve_admin_request/i, `${label} missing approve_admin_request`);
    assert.match(sqlText, /public\.reject_admin_request/i, `${label} missing reject_admin_request`);
    assert.match(sqlText, /public\.promote_user_to_admin/i, `${label} missing promote_user_to_admin`);
    assert.match(sqlText, /public\.revoke_admin_access/i, `${label} missing revoke_admin_access`);
    assert.match(sqlText, /public\.mark_admin_request_notification_read/i, `${label} missing mark_admin_request_notification_read`);
  }

  // Verify setup_complete.sql RLS targets all 9 real tables
  const setupNoComments = setupSql.replace(/--.*$/gm, '');
  const allowedRlsTables = new Set([
    'public.categories',
    'public.products',
    'public.admin_users',
    'public.user_profiles',
    'public.customer_wishlists',
    'public.customer_preferences',
    'public.click_analytics',
    'public.admin_activity_logs',
    'public.admin_requests',
  ]);
  const rlsMatches = [
    ...setupNoComments.matchAll(/alter\s+table\s+([a-zA-Z0-9_.]+)\s+enable\s+row\s+level\s+security/gi),
  ];
  assert.equal(rlsMatches.length, 9);
  for (const match of rlsMatches) {
    assert.ok(
      allowedRlsTables.has(match[1].toLowerCase()),
      `Unexpected RLS table target: ${match[1]}`,
    );
  }
});

test('strict per-Admin data isolation isolates products, categories, and click analytics while allowing Owner full oversight and public storefront access', async () => {
  const ownerId = '00000000-0000-0000-0000-000000000001';
  const admin1Id = '11111111-1111-1111-1111-111111111111';
  const admin2Id = '22222222-2222-2222-2222-222222222222';

  const productRows = [
    {
      id: 'prod-1',
      name: 'Admin 1 Cotton Kurti',
      slug: 'admin-1-kurti',
      description: 'Owned by Admin 1',
      price: 599,
      original_price: 999,
      image_url: 'https://cdn.example.com/a1.jpg',
      image_urls: ['https://cdn.example.com/a1.jpg'],
      category_id: 'cat-shared',
      affiliate_url: 'https://www.meesho.com/a1',
      active: true,
      featured: true,
      carousel_enabled: false,
      carousel_order: null,
      highlights: ['Pure cotton'],
      created_by: admin1Id,
      created_at: '2026-12-03T10:00:00Z',
      updated_at: '2026-12-03T10:00:00Z',
      categories: { id: 'cat-shared', name: 'Women', slug: 'women' },
    },
    {
      id: 'prod-2',
      name: 'Admin 2 Brass Diya',
      slug: 'admin-2-brass-diya',
      description: 'Owned by Admin 2',
      price: 399,
      original_price: 699,
      image_url: 'https://cdn.example.com/a2.jpg',
      image_urls: ['https://cdn.example.com/a2.jpg'],
      category_id: 'cat-admin2',
      affiliate_url: 'https://www.meesho.com/a2',
      active: true,
      featured: false,
      carousel_enabled: false,
      carousel_order: null,
      highlights: ['Solid brass'],
      created_by: admin2Id,
      created_at: '2026-12-04T10:00:00Z',
      updated_at: '2026-12-04T10:00:00Z',
      categories: { id: 'cat-admin2', name: 'Festive Brass', slug: 'festive-brass' },
    },
  ];

  const categoryRows = [
    {
      id: 'cat-shared',
      name: 'Women',
      slug: 'women',
      description: 'Owner shared category',
      image_url: '',
      active: true,
      created_by: ownerId,
      created_at: '2026-12-01T00:00:00Z',
    },
    {
      id: 'cat-admin2',
      name: 'Festive Brass',
      slug: 'festive-brass',
      description: 'Admin 2 private category',
      image_url: '',
      active: true,
      created_by: admin2Id,
      created_at: '2026-12-02T00:00:00Z',
    },
  ];

  const clickRows = [
    {
      id: 'clk-1',
      product_id: 'prod-1',
      product_owner_id: admin1Id,
      clicked_at: '2026-12-05T08:00:00Z',
      source: 'product_details',
    },
    {
      id: 'clk-2',
      product_id: 'prod-2',
      product_owner_id: admin2Id,
      clicked_at: '2026-12-05T09:00:00Z',
      source: 'hero_carousel',
    },
  ];

  let lastInsertedProductPayload: Record<string, unknown> | null = null;
  let lastSelectStringForPublic: string | null = null;

  const createQueryBuilder = (
    initialRows: Record<string, unknown>[],
    options?: { isHeadCount?: boolean },
  ) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let isUpdateMode = false;
    let isDeleteMode = false;
    let updatePatch: Record<string, unknown> = {};

    const applyFilters = () =>
      initialRows.filter((r) => filters.every((fn) => fn(r)));

    const builder: Record<string, unknown> = {
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      gte(col: string, val: unknown) {
        filters.push((r) => String(r[col] ?? '') >= String(val ?? ''));
        return builder;
      },
      order() {
        return builder;
      },
      range(from: number, to: number) {
        const matched = applyFilters().slice(from, to + 1);
        return Promise.resolve({ data: matched, error: null });
      },
      limit(n: number) {
        return Promise.resolve({ data: applyFilters().slice(0, n), error: null });
      },
      select(cols?: string, opts?: { head?: boolean }) {
        if (cols && !opts?.head) {
          lastSelectStringForPublic = cols;
        }
        if (opts?.head) {
          return createQueryBuilder(initialRows, { isHeadCount: true });
        }
        return builder;
      },
      single() {
        if (lastInsertedProductPayload) {
          return Promise.resolve({
            data: {
              ...productRows[0],
              id: 'prod-new',
              ...lastInsertedProductPayload,
              created_by: admin1Id,
            },
            error: null,
          });
        }
        const first = applyFilters()[0] ?? null;
        return Promise.resolve({ data: first, error: null });
      },
      maybeSingle() {
        const matched = applyFilters();
        if (matched.length === 0) {
          return Promise.resolve({ data: null, error: null });
        }
        if (isUpdateMode) {
          Object.assign(matched[0], updatePatch);
        } else if (isDeleteMode) {
          const idx = initialRows.indexOf(matched[0]);
          if (idx >= 0) initialRows.splice(idx, 1);
        }
        return Promise.resolve({ data: matched[0], error: null });
      },
      then(resolve: (val: unknown) => unknown) {
        const matched = applyFilters();
        if (options?.isHeadCount) {
          return Promise.resolve({ count: matched.length, error: null }).then(resolve);
        }
        return Promise.resolve({ data: matched, error: null }).then(resolve);
      },
    };

    return {
      builder,
      markUpdate(patch: Record<string, unknown>) {
        isUpdateMode = true;
        updatePatch = patch;
        return builder;
      },
      markDelete() {
        isDeleteMode = true;
        return builder;
      },
    };
  };

  const mockClient = {
    from(table: string) {
      if (table === 'products') {
        return {
          select(cols?: string, opts?: { head?: boolean }) {
            if (cols && !opts?.head) {
              lastSelectStringForPublic = cols;
            }
            return createQueryBuilder(productRows, { isHeadCount: opts?.head }).builder;
          },
          insert(payload: Record<string, unknown>) {
            lastInsertedProductPayload = payload;
            return createQueryBuilder(productRows).builder;
          },
          update(patch: Record<string, unknown>) {
            return createQueryBuilder(productRows).markUpdate(patch);
          },
          delete() {
            return createQueryBuilder(productRows).markDelete();
          },
        };
      }
      if (table === 'categories') {
        return {
          update(patch: Record<string, unknown>) {
            return createQueryBuilder(categoryRows).markUpdate(patch);
          },
          delete() {
            return createQueryBuilder(categoryRows).markDelete();
          },
        };
      }
      if (table === 'click_analytics') {
        return {
          select(_cols?: string, opts?: { head?: boolean }) {
            return createQueryBuilder(clickRows, { isHeadCount: opts?.head }).builder;
          },
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };

  // 1. Public storefront sees all active products across Admins without created_by metadata
  const publicProducts = await fetchActiveProducts(mockClient as never);
  assert.equal(publicProducts.length, 2);
  const capturedSelect = String(lastSelectStringForPublic ?? '');
  assert.ok(capturedSelect.length > 0 && !capturedSelect.includes('created_by'));

  // 2. Admin 1 sees ONLY Admin 1 products and clicks; Admin 2 sees ONLY Admin 2 products and clicks
  const admin1Data = await fetchAdminProductsAndCounts({
    client: mockClient as never,
    scopeUserId: admin1Id,
    isOwner: false,
  });
  assert.deepEqual(
    admin1Data.products.map((p) => p.id),
    ['prod-1'],
  );
  assert.equal(admin1Data.counts.total, 1);

  const admin2Data = await fetchAdminProductsAndCounts({
    client: mockClient as never,
    scopeUserId: admin2Id,
    isOwner: false,
  });
  assert.deepEqual(
    admin2Data.products.map((p) => p.id),
    ['prod-2'],
  );

  // Missing scopeUserId for non-Owner fails closed
  await assert.rejects(
    () =>
      fetchAdminProductsAndCounts({
        client: mockClient as never,
        isOwner: false,
      }),
    /Authenticated Admin user ID is required/i,
  );

  // 3. Click analytics are strictly isolated per Admin
  const admin1Clicks = await fetchLiveClickAnalyticsFromSupabase({
    client: mockClient as never,
    ownerUserId: admin1Id,
    isOwner: false,
  });
  assert.deepEqual(
    admin1Clicks.events.map((e) => e.id),
    ['clk-1'],
  );
  assert.equal(admin1Clicks.exactCounts.totalClicks, 1);

  // 4. Cross-Admin update/delete fails closed even if product/category UUID is guessed
  await assert.rejects(
    () =>
      updateProductInSupabase(
        'prod-2',
        {
          name: 'Tampered',
          slug: 'tampered',
          description: 'Attempt',
          price: 100,
          images: ['https://cdn.example.com/x.jpg'],
          categoryId: 'cat-shared',
          affiliateUrl: 'https://www.meesho.com/tamper',
          active: true,
          featured: false,
          highlights: [],
        },
        { client: mockClient as never, scopeUserId: admin1Id, isOwner: false },
      ),
    /Access denied/i,
  );

  await assert.rejects(
    () =>
      deleteProductInSupabase('prod-2', {
        client: mockClient as never,
        scopeUserId: admin1Id,
        isOwner: false,
      }),
    /Access denied/i,
  );

  await assert.rejects(
    () =>
      updateCategoryInSupabase(
        'cat-admin2',
        { name: 'Hijacked', slug: 'hijacked', description: '', active: false },
        { client: mockClient as never, scopeUserId: admin1Id, isOwner: false },
      ),
    /Access denied/i,
  );

  await assert.rejects(
    () =>
      deleteCategoryInSupabase('cat-shared', {
        client: mockClient as never,
        scopeUserId: admin1Id,
        isOwner: false,
      }),
    /Access denied/i,
  );

  // 5. createProductInSupabase never sends client-spoofable created_by
  await createProductInSupabase(
    {
      name: 'Fresh Kurti',
      slug: 'fresh-kurti',
      description: 'Desc',
      price: 549,
      images: ['https://cdn.example.com/fresh.jpg'],
      categoryId: 'cat-shared',
      affiliateUrl: 'https://www.meesho.com/fresh',
      active: true,
      featured: true,
      highlights: [],
    },
    mockClient as never,
  );
  assert.equal(
    Object.prototype.hasOwnProperty.call(lastInsertedProductPayload ?? {}, 'created_by'),
    false,
  );

  // 6. Owner sees all workspaces or filters cleanly to a specific Admin, and can edit any Admin product
  const ownerAllData = await fetchAdminProductsAndCounts({
    client: mockClient as never,
    isOwner: true,
    filterByAdminId: 'all',
  });
  assert.equal(ownerAllData.products.length, 2);

  const ownerFilteredAdmin2 = await fetchAdminProductsAndCounts({
    client: mockClient as never,
    isOwner: true,
    filterByAdminId: admin2Id,
  });
  assert.deepEqual(
    ownerFilteredAdmin2.products.map((p) => p.id),
    ['prod-2'],
  );

  const ownerEditedAdmin2 = await updateProductInSupabase(
    'prod-2',
    {
      name: 'Owner Edited Brass Diya',
      slug: 'admin-2-brass-diya',
      description: 'Updated by Owner',
      price: 449,
      images: ['https://cdn.example.com/a2.jpg'],
      categoryId: 'cat-admin2',
      affiliateUrl: 'https://www.meesho.com/a2',
      active: true,
      featured: true,
      highlights: ['Solid brass'],
    },
    { client: mockClient as never, scopeUserId: ownerId, isOwner: true },
  );
  assert.equal(ownerEditedAdmin2.name, 'Owner Edited Brass Diya');
});

test('SQL migration 006_per_admin_data_isolation.sql and setup_complete.sql enforce isolation triggers, RPCs, and storage policies without assigning super_admin DB roles', () => {
  for (const relPath of [
    'src/pages/AdminDashboardPage.tsx',
    'src/components/admin/AdminProductsSection.tsx',
    'src/components/admin/AdminCategoriesSection.tsx',
    'src/components/admin/AdminUsersSection.tsx',
    'src/components/admin/AdminOverviewSection.tsx',
    'src/components/admin/AdminAffiliateSection.tsx',
  ]) {
    const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.doesNotMatch(
      content,
      /super_admin/,
      `Found prohibited super_admin DB role literal in ${relPath}`,
    );
  }

  const setupSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/setup_complete.sql'),
    'utf8',
  );
  const migration006 = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/006_per_admin_data_isolation.sql'),
    'utf8',
  );

  for (const [label, sqlText] of [
    ['setup_complete.sql', setupSql],
    ['006_per_admin_data_isolation.sql', migration006],
  ] as const) {
    const noComments = sqlText.replace(/--.*$/gm, '');
    const dollarTags = noComments.match(/\$[a-zA-Z0-9_]*\$/g) ?? [];
    assert.ok(dollarTags.length >= 6, `${label} missing dollar tags`);
    const tagCounts = new Map<string, number>();
    for (const tag of dollarTags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
    for (const [tag, count] of tagCounts.entries()) {
      assert.equal(count % 2, 0, `${label}: unmatched dollar-quote tag ${tag}`);
    }

    const withoutDollarBodies = noComments.replace(
      /(\$[a-zA-Z0-9_]*\$)[\s\S]*?\1/g,
      '$$BODY$$',
    );
    const singleQuotes = (withoutDollarBodies.match(/'/g) ?? []).length;
    assert.equal(singleQuotes % 2, 0, `${label}: unbalanced single quotes`);

    assert.doesNotMatch(noComments, /\bdrop\s+table\b/i);
    assert.doesNotMatch(noComments, /\btruncate\b/i);
    assert.doesNotMatch(withoutDollarBodies, /\bdelete\s+from\b/i);

    assert.match(noComments, /public\.owner_user_id/i, `${label} missing owner_user_id`);
    assert.match(noComments, /public\.enforce_product_ownership/i, `${label} missing enforce_product_ownership`);
    assert.match(noComments, /public\.enforce_category_ownership/i, `${label} missing enforce_category_ownership`);
    assert.match(noComments, /public\.sync_click_analytics_product_owner/i, `${label} missing sync_click_analytics_product_owner`);
    assert.match(noComments, /public\.get_admin_workspace_products/i, `${label} missing get_admin_workspace_products`);
    assert.match(noComments, /product_owner_id/i, `${label} missing product_owner_id`);
    assert.match(noComments, /split_part\(name,\s*'\/',\s*2\)\s*=\s*auth\.uid\(\)::text/i, `${label} missing per-Admin storage isolation`);
  }
});

test('uploadProductOrCategoryImage validates files, resolves session owner without redundant network checks, and formats storage errors clearly', async () => {
  const invalidMimeFile = new File(['abc'], 'anim.gif', { type: 'image/gif' });
  await assert.rejects(
    () => uploadProductOrCategoryImage(invalidMimeFile, 'products'),
    /JPG, PNG, WebP, or AVIF/i,
  );

  const oversizedFile = new File([new Uint8Array(5 * 1024 * 1024 + 10)], 'big.png', {
    type: 'image/png',
  });
  await assert.rejects(
    () => uploadProductOrCategoryImage(oversizedFile, 'products'),
    /5 MB/i,
  );

  let getSessionCalls = 0;
  let getUserCalls = 0;
  const uploadedPaths: string[] = [];

  const mockStorageClient = {
    auth: {
      getSession: async () => {
        getSessionCalls += 1;
        return { data: { session: { user: { id: 'admin-session-1' } } } };
      },
      getUser: async () => {
        getUserCalls += 1;
        return { data: { user: { id: 'admin-session-1' } } };
      },
    },
    storage: {
      from: (_bucket: string) => ({
        upload: async (objectPath: string) => {
          uploadedPaths.push(objectPath);
          return { error: null };
        },
        getPublicUrl: (objectPath: string) => ({
          data: { publicUrl: `https://cdn.example.com/${objectPath}` },
        }),
      }),
    },
  };

  const validFile = new File(['hello-img'], 'Kurti Front.jpg', {
    type: 'image/jpeg',
  });

  const sessionResult = await uploadProductOrCategoryImage(validFile, 'products', {
    client: mockStorageClient as never,
  });
  assert.equal(getSessionCalls, 1);
  assert.equal(getUserCalls, 0);
  assert.equal(sessionResult.storedInBucket, true);
  assert.match(
    sessionResult.objectPath ?? '',
    /^products\/admin-session-1\/\d+-[a-z0-9]+-kurti-front\.jpg$/,
  );

  const directOwnerResult = await uploadProductOrCategoryImage(
    validFile,
    'products',
    {
      ownerUserId: 'explicit-admin-9',
      client: mockStorageClient as never,
    },
  );
  assert.equal(getSessionCalls, 1);
  assert.equal(getUserCalls, 0);
  assert.match(
    directOwnerResult.objectPath ?? '',
    /^products\/explicit-admin-9\//,
  );

  const errorClient = (message: string) =>
    ({
      auth: mockStorageClient.auth,
      storage: {
        from: () => ({
          upload: async () => ({ error: { message } }),
          getPublicUrl: () => ({ data: { publicUrl: '' } }),
        }),
      },
    }) as never;

  await assert.rejects(
    () =>
      uploadProductOrCategoryImage(validFile, 'products', {
        ownerUserId: 'explicit-admin-9',
        client: errorClient('Bucket not found'),
      }),
    /Supabase Storage bucket "product-images" was not found/i,
  );

  await assert.rejects(
    () =>
      uploadProductOrCategoryImage(validFile, 'products', {
        ownerUserId: 'explicit-admin-9',
        client: errorClient('new row violates row-level security policy'),
      }),
    /blocked by Supabase security rules/i,
  );
});

test('Admin product image selection does not trigger focus re-auth unmount and preserves form state with immediate previews', () => {
  const catalogContextSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/context/CatalogContext.tsx'),
    'utf8',
  );
  assert.match(catalogContextSrc, /hasVerifiedInitialSessionRef/);
  assert.match(
    catalogContextSrc,
    /refreshAdminSession\(\s*\{\s*silent:\s*Boolean\(adminProfileRef\.current\)\s*\|\|\s*event\s*===\s*'TOKEN_REFRESHED'/,
  );
  assert.match(
    catalogContextSrc,
    /refreshAdminSession\(\s*\{\s*silent:\s*true\s*\}\)/,
  );

  const imageManagerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AdminImageManager.tsx'),
    'utf8',
  );
  assert.match(imageManagerSrc, /data-testid="upload-image-button"/);
  assert.match(imageManagerSrc, /'Upload Image'/);
  assert.match(imageManagerSrc, /multiple/);
  assert.match(imageManagerSrc, /URL\.createObjectURL/);
  assert.match(imageManagerSrc, /pendingUploads/);
  assert.match(imageManagerSrc, /data-testid="admin-image-upload-progress"/);
  assert.match(imageManagerSrc, /data-testid="admin-image-upload-success"/);
  assert.match(imageManagerSrc, /event\.key === 'Enter'/);
  assert.match(imageManagerSrc, /stopPropagation\(\)/);

  const productsSectionSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/AdminProductsSection.tsx'),
    'utf8',
  );
  assert.match(productsSectionSrc, /ownerUserId=\{currentUserId\}/);
  assert.match(productsSectionSrc, /onUploadStateChange=\{setIsUploadingImages\}/);
  assert.match(productsSectionSrc, /disabled=\{isSaving \|\| isUploadingImages\}/);
});

test('ProductImageGallery and FullscreenImageViewer implement Meesho-style white full-screen viewer, swipe, scroll lock, and product-scoped isolation', () => {
  const viewerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/FullscreenImageViewer.tsx'),
    'utf8',
  );
  const gallerySrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ProductImageGallery.tsx'),
    'utf8',
  );
  const detailsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/ProductDetailsPage.tsx'),
    'utf8',
  );

  // Clean white full-screen canvas + uncropped aspect-ratio image presentation
  assert.match(viewerSrc, /data-testid="fullscreen-image-viewer"/);
  assert.match(viewerSrc, /fixed inset-0 z-\[100\] h-\[100dvh\] w-full bg-white/);
  assert.match(viewerSrc, /max-w-full max-h-full w-auto h-auto object-contain/);
  assert.match(viewerSrc, /data-testid="fullscreen-image-loading"/);

  // Top-left back/close button + bottom thumbnails hidden when count === 1
  assert.match(viewerSrc, /data-testid="fullscreen-viewer-back"/);
  assert.match(viewerSrc, /data-testid="fullscreen-viewer-prev"/);
  assert.match(viewerSrc, /data-testid="fullscreen-viewer-next"/);
  assert.match(viewerSrc, /data-testid="fullscreen-viewer-thumbnails"/);
  assert.match(viewerSrc, /\{count > 1 && \([\s\S]*data-testid="fullscreen-viewer-thumbnails"/);

  // Swipe gestures + keyboard nav + background scroll lock preserving exact scrollY
  assert.match(viewerSrc, /onTouchStart=\{handleTouchStart\}/);
  assert.match(viewerSrc, /onTouchMove=\{handleTouchMove\}/);
  assert.match(viewerSrc, /onTouchEnd=\{handleTouchEnd\}/);
  assert.match(viewerSrc, /event\.key === 'Escape'/);
  assert.match(viewerSrc, /event\.key === 'ArrowLeft'/);
  assert.match(viewerSrc, /event\.key === 'ArrowRight'/);
  assert.match(viewerSrc, /const savedScrollY = window\.scrollY;/);
  assert.match(viewerSrc, /html\.style\.overflow = 'hidden'/);
  assert.match(viewerSrc, /body\.style\.overflow = 'hidden'/);
  assert.match(viewerSrc, /top: savedScrollY/);
  assert.match(viewerSrc, /preventScroll: true/);

  // Clicking product image opens viewer instead of Meesho external link; keyed by product.id
  assert.match(gallerySrc, /<FullscreenImageViewer/);
  assert.match(gallerySrc, /openViewerAt\(idx, event\.currentTarget\)/);
  assert.match(gallerySrc, /normalizeProductImages\(primaryImage, images\)/);
  assert.doesNotMatch(gallerySrc, /meesho\.com|affiliateUrl/i);
  assert.match(detailsSrc, /<ProductImageGallery[\s\S]*key=\{product\.id\}/);
  assert.doesNotMatch(detailsSrc, /reviewCount\}\s*reviews/i);
});

test('Header ProfileMenu resolves real display names, renders desktop dropdown & mobile drawer, and links strictly to real Supabase auth actions without My Orders', () => {
  assert.equal(resolveUserDisplayName(null, null), 'User');
  assert.equal(
    resolveUserDisplayName(
      { email: 'sainath@example.com', user_metadata: { full_name: 'Sainath Achari' } },
      null,
    ),
    'Sainath Achari',
  );
  assert.equal(
    resolveUserDisplayName(
      { email: 'owner@example.com', user_metadata: {} },
      { fullName: 'Website Owner', role: 'owner' },
    ),
    'Website Owner',
  );
  assert.equal(
    resolveUserDisplayName(
      { email: 'shopper.ananya@example.com', user_metadata: {} },
      null,
    ),
    'shopper.ananya',
  );

  assert.equal(getLatestAdminRequest([]), null);
  const latest = getLatestAdminRequest([
    {
      id: 'req-1',
      userId: 'u-1',
      requesterName: 'Test',
      requesterEmail: 'test@example.com',
      requestNote: '',
      status: 'rejected',
      reviewedBy: null,
      reviewedAt: null,
      decisionNote: '',
      notificationRead: true,
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-01T10:00:00Z',
    },
    {
      id: 'req-2',
      userId: 'u-1',
      requesterName: 'Test',
      requesterEmail: 'test@example.com',
      requestNote: 'Manage bags',
      status: 'pending',
      reviewedBy: null,
      reviewedAt: null,
      decisionNote: '',
      notificationRead: false,
      createdAt: '2026-12-06T12:00:00Z',
      updatedAt: '2026-12-06T12:00:00Z',
    },
  ]);
  assert.equal(latest?.id, 'req-2');
  assert.equal(latest?.status, 'pending');

  const headerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/Header.tsx'),
    'utf8',
  );
  const profileMenuSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ProfileMenu.tsx'),
    'utf8',
  );

  const profileIdx = headerSrc.indexOf('<ProfileMenu');
  const wishlistIdx = headerSrc.indexOf('data-testid="wishlist-count"');
  const hamburgerIdx = headerSrc.indexOf('data-testid="hamburger-menu-trigger"');
  assert.ok(profileIdx !== -1 && wishlistIdx > profileIdx && hamburgerIdx > wishlistIdx);

  // Required signed-out & signed-in elements + outside-click/Escape closing + no My Orders
  assert.match(profileMenuSrc, /data-testid="header-profile-trigger"/);
  assert.match(profileMenuSrc, /data-testid="profile-dropdown"/);
  assert.match(profileMenuSrc, /data-testid="profile-mobile-drawer"/);
  assert.match(profileMenuSrc, /Hello, User/);
  assert.match(profileMenuSrc, /Sign In \/ Sign Up/);
  assert.match(profileMenuSrc, /Hello, \{displayName\}/);
  assert.match(profileMenuSrc, /My Account/);
  assert.match(profileMenuSrc, /My Wishlist/);
  assert.match(profileMenuSrc, /Admin Request Status/);
  assert.match(profileMenuSrc, /Admin Dashboard/);
  assert.match(profileMenuSrc, /Sign Out/);
  assert.match(profileMenuSrc, /signOutAdminSession/);
  assert.match(profileMenuSrc, /refreshAdminSession/);
  assert.match(profileMenuSrc, /mousedown/);
  assert.match(profileMenuSrc, /Escape/);
  assert.doesNotMatch(profileMenuSrc, /My Orders/i);
});

test('Migration 007, setup_complete.sql, and admin_only_setup.sql enforce three logical areas, Customer Management RLS, anti-self-approval, and non-destructive SQL', () => {
  const migration007 = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/007_final_role_and_customer_architecture.sql'),
    'utf8',
  );
  const setupSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/setup_complete.sql'),
    'utf8',
  );
  const adminOnlySql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/admin_only_setup.sql'),
    'utf8',
  );

  for (const [label, sqlText] of [
    ['007_final_role_and_customer_architecture.sql', migration007],
    ['setup_complete.sql', setupSql],
    ['admin_only_setup.sql', adminOnlySql],
  ] as const) {
    const noComments = sqlText.replace(/--.*$/gm, '');
    const dollarTags = noComments.match(/\$[a-zA-Z0-9_]*\$/g) ?? [];
    assert.ok(dollarTags.length >= 4, `${label} missing dollar tags`);
    const tagCounts = new Map<string, number>();
    for (const tag of dollarTags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
    for (const [tag, count] of tagCounts.entries()) {
      assert.equal(count % 2, 0, `${label}: unmatched dollar-quote tag ${tag}`);
    }

    const withoutDollarBodies = noComments.replace(
      /(\$[a-zA-Z0-9_]*\$)[\s\S]*?\1/g,
      '$$BODY$$',
    );
    const singleQuotes = (withoutDollarBodies.match(/'/g) ?? []).length;
    assert.equal(singleQuotes % 2, 0, `${label}: unbalanced single quotes`);

    assert.doesNotMatch(noComments, /\bdrop\s+table\b/i);
    assert.doesNotMatch(noComments, /\btruncate\b/i);
    assert.doesNotMatch(withoutDollarBodies, /\bdelete\s+from\b/i);
  }

  for (const [label, sqlText] of [
    ['007_final_role_and_customer_architecture.sql', migration007],
    ['setup_complete.sql', setupSql],
  ] as const) {
    const noComments = sqlText.replace(/--.*$/gm, '');
    assert.match(noComments, /create table if not exists public\.customer_wishlists/i, `${label} missing customer_wishlists`);
    assert.match(noComments, /create table if not exists public\.customer_preferences/i, `${label} missing customer_preferences`);
    assert.match(noComments, /public\.enforce_customer_record_owner/i, `${label} missing enforce_customer_record_owner`);
    assert.match(noComments, /Self-approval of Admin requests is prohibited/i, `${label} missing anti-self-approval guard`);
    assert.match(noComments, /using \(user_id = auth\.uid\(\) or public\.is_owner\(\)\)/i, `${label} missing Owner/Self customer RLS`);
    for (const tbl of [
      'categories',
      'products',
      'admin_users',
      'user_profiles',
      'customer_wishlists',
      'customer_preferences',
      'click_analytics',
      'admin_activity_logs',
      'admin_requests',
    ]) {
      assert.match(
        noComments,
        new RegExp(`alter table public\\.${tbl} enable row level security`, 'i'),
        `${label} missing RLS on ${tbl}`,
      );
    }
  }

  // Ensure admin_only_setup.sql no longer uses is_admin() on user_profiles or admin_users SELECT policies
  assert.doesNotMatch(
    adminOnlySql,
    /on public\.user_profiles[\s\S]*using \(user_id = auth\.uid\(\) or public\.is_admin\(\)\)/i,
  );
  assert.doesNotMatch(
    adminOnlySql,
    /on public\.admin_users[\s\S]*using \(user_id = auth\.uid\(\) or public\.is_admin\(\)\)/i,
  );
});

test('customerService enforces strict Customer 1 vs Customer 2 wishlist/preferences isolation and Owner summary oversight', async () => {
  const ownerId = 'owner-uid-1';
  const admin1Id = 'admin-uid-1';
  const cust1Id = 'customer-uid-1';
  const cust2Id = 'customer-uid-2';

  let currentUid = cust1Id;
  const wishlists: Array<{ id: string; user_id: string; product_id: string; created_at: string }> = [];
  const preferences: Record<
    string,
    {
      user_id: string;
      product_alerts_enabled: boolean;
      wishlist_alerts_enabled: boolean;
      preferred_category_slugs: string[];
      created_at: string;
      updated_at: string;
    }
  > = {};

  const canReadRow = (rowUserId: string) =>
    currentUid === ownerId || currentUid === rowUserId;

  const mockClient = {
    from: (table: string) => {
      if (table === 'customer_wishlists') {
        return {
          select: (_cols: string) => {
            let filterUserId: string | null = null;
            const query = {
              eq: (col: string, val: string) => {
                if (col === 'user_id') filterUserId = val;
                return query;
              },
              order: async () => {
                const rows = wishlists.filter(
                  (r) => canReadRow(r.user_id) && (!filterUserId || r.user_id === filterUserId),
                );
                return { data: rows, error: null };
              },
              then: (resolve: (res: { data: typeof wishlists; error: null }) => void) => {
                const rows = wishlists.filter(
                  (r) => canReadRow(r.user_id) && (!filterUserId || r.user_id === filterUserId),
                );
                resolve({ data: rows, error: null });
              },
            };
            return query;
          },
          upsert: async (payload: { user_id: string; product_id: string }) => {
            if (payload.user_id !== currentUid) {
              return { error: { message: 'new row violates row-level security policy' } };
            }
            const exists = wishlists.some(
              (r) => r.user_id === payload.user_id && r.product_id === payload.product_id,
            );
            if (!exists) {
              wishlists.unshift({
                id: `wl-${wishlists.length + 1}`,
                user_id: payload.user_id,
                product_id: payload.product_id,
                created_at: new Date().toISOString(),
              });
            }
            return { error: null };
          },
          delete: () => {
            const filters: Array<[string, string]> = [];
            const delBuilder = {
              eq: (col: string, val: string) => {
                filters.push([col, val]);
                return delBuilder;
              },
              then: (resolve: (res: { error: null }) => void) => {
                for (let i = wishlists.length - 1; i >= 0; i -= 1) {
                  const row = wishlists[i];
                  if (!canReadRow(row.user_id)) continue;
                  const match = filters.every(([c, v]) =>
                    c === 'user_id' ? row.user_id === v : row.product_id === v,
                  );
                  if (match) wishlists.splice(i, 1);
                }
                resolve({ error: null });
              },
            };
            return delBuilder;
          },
        };
      }

      if (table === 'customer_preferences') {
        return {
          select: (_cols: string) => {
            let filterUserId: string | null = null;
            const query = {
              eq: (col: string, val: string) => {
                if (col === 'user_id') filterUserId = val;
                return query;
              },
              maybeSingle: async () => {
                if (!filterUserId || !canReadRow(filterUserId)) {
                  return { data: null, error: null };
                }
                return { data: preferences[filterUserId] ?? null, error: null };
              },
              then: (resolve: (res: { data: unknown[]; error: null }) => void) => {
                const rows = Object.values(preferences).filter((p) =>
                  canReadRow(p.user_id),
                );
                resolve({ data: rows, error: null });
              },
            };
            return query;
          },
          upsert: (payload: {
            user_id: string;
            product_alerts_enabled: boolean;
            wishlist_alerts_enabled: boolean;
            preferred_category_slugs: string[];
          }) => ({
            select: () => ({
              single: async () => {
                if (!canReadRow(payload.user_id)) {
                  return { data: null, error: { message: 'new row violates row-level security policy' } };
                }
                const saved = {
                  ...payload,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                };
                preferences[payload.user_id] = saved;
                return { data: saved, error: null };
              },
            }),
          }),
        };
      }

      throw new Error(`Unexpected table ${table}`);
    },
  };

  const prodAUuid = 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  const prodBUuid = 'bbbbbbb2-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
  const prodSpoofUuid = 'ccccccc3-cccc-4ccc-8ccc-ccccccccccc3';

  // Customer 1 adds product A and disables product alerts
  currentUid = cust1Id;
  await addCustomerWishlistItem(cust1Id, prodAUuid, mockClient as never);
  const cust1Prefs = await upsertCustomerPreferences(
    cust1Id,
    { productAlertsEnabled: false, wishlistAlertsEnabled: true },
    mockClient as never,
  );
  assert.equal(cust1Prefs.productAlertsEnabled, false);

  // Customer 2 adds product B and has separate wishlist & preferences
  currentUid = cust2Id;
  await addCustomerWishlistItem(cust2Id, prodBUuid, mockClient as never);
  assert.deepEqual(await fetchCustomerWishlistIds(cust2Id, mockClient as never), [prodBUuid]);
  // Customer 2 cannot read Customer 1's wishlist or preferences
  assert.deepEqual(await fetchCustomerWishlistIds(cust1Id, mockClient as never), []);
  assert.equal((await fetchCustomerPreferences(cust1Id, mockClient as never)).productAlertsEnabled, true);
  // Customer 2 cannot insert wishlist row impersonating Customer 1
  await assert.rejects(
    () => addCustomerWishlistItem(cust1Id, prodSpoofUuid, mockClient as never),
    /row-level security/i,
  );

  // Approved Admin cannot read Customer 1's wishlist or preferences
  currentUid = admin1Id;
  assert.deepEqual(await fetchCustomerWishlistIds(cust1Id, mockClient as never), []);

  // SUPER ADMIN (Owner) can audit customer wishlist counts and preferences across customers
  currentUid = ownerId;
  const ownerSummaries = await fetchOwnerCustomerSummaries(mockClient as never);
  assert.equal(ownerSummaries[cust1Id]?.wishlistCount, 1);
  assert.equal(ownerSummaries[cust1Id]?.productAlertsEnabled, false);
  assert.equal(ownerSummaries[cust2Id]?.wishlistCount, 1);

  // Customer 1 can remove and clear only their own wishlist without affecting Customer 2
  currentUid = cust1Id;
  await removeCustomerWishlistItem(cust1Id, prodAUuid, mockClient as never);
  assert.deepEqual(await fetchCustomerWishlistIds(cust1Id, mockClient as never), []);
  currentUid = cust2Id;
  assert.deepEqual(await fetchCustomerWishlistIds(cust2Id, mockClient as never), [prodBUuid]);
  await clearCustomerWishlistInSupabase(cust2Id, mockClient as never);
  assert.deepEqual(await fetchCustomerWishlistIds(cust2Id, mockClient as never), []);
});

test('Migration 008 and setup_complete.sql enforce permanent customer wishlists, RLS, UPDATE block, Realtime replication, and non-destructive SQL', () => {
  const migration008 = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/008_permanent_customer_wishlists.sql'),
    'utf8',
  );
  const setupSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/setup_complete.sql'),
    'utf8',
  );

  for (const [label, sqlText] of [
    ['008_permanent_customer_wishlists.sql', migration008],
    ['setup_complete.sql', setupSql],
  ] as const) {
    const noComments = sqlText.replace(/--.*$/gm, '');
    const dollarTags = noComments.match(/\$[a-zA-Z0-9_]*\$/g) ?? [];
    assert.ok(dollarTags.length >= 2, `${label} missing dollar tags`);
    const tagCounts = new Map<string, number>();
    for (const tag of dollarTags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
    for (const [tag, count] of tagCounts.entries()) {
      assert.equal(count % 2, 0, `${label}: unmatched dollar-quote tag ${tag}`);
    }

    const withoutDollarBodies = noComments.replace(
      /(\$[a-zA-Z0-9_]*\$)[\s\S]*?\1/g,
      '$$BODY$$',
    );
    const singleQuotes = (withoutDollarBodies.match(/'/g) ?? []).length;
    assert.equal(singleQuotes % 2, 0, `${label}: unbalanced single quotes`);

    assert.doesNotMatch(noComments, /\bdrop\s+table\b/i);
    assert.doesNotMatch(noComments, /\btruncate\b/i);
    assert.doesNotMatch(withoutDollarBodies, /\bdelete\s+from\b/i);

    assert.match(noComments, /unique\s*\(\s*user_id\s*,\s*product_id\s*\)/i);
    assert.match(noComments, /revoke\s+update\s+on\s+(?:table\s+)?public\.customer_wishlists\s+from\s+authenticated/i);
    assert.match(noComments, /alter\s+table\s+public\.customer_wishlists\s+enable\s+row\s+level\s+security/i);
    assert.match(noComments, /alter\s+table\s+public\.customer_wishlists\s+replica\s+identity\s+full/i);
    assert.match(noComments, /alter\s+publication\s+supabase_realtime\s+add\s+table\s+public\.customer_wishlists/i);
    assert.match(noComments, /public\.enforce_customer_record_owner/i);
    assert.match(noComments, /using\s*\(\s*user_id\s*=\s*auth\.uid\(\)\s+or\s+public\.is_owner\(\)\s*\)/i);
  }
});

test('Permanent wishlist persistence preserves User A and User B lists across sign-out/sign-in, merges guest items safely, and surfaces missing schema errors', async () => {
  const { checkSupabaseAdminSchemaStatus } = await import('./adminAuthService.ts');

  const userA = '11111111-1111-4111-8111-111111111111';
  const userB = '22222222-2222-4222-8222-222222222222';
  const p1 = '00000001-0000-4000-8000-000000000001';
  const p2 = '00000002-0000-4000-8000-000000000002';
  const p3 = '00000003-0000-4000-8000-000000000003';
  const p4 = '00000004-0000-4000-8000-000000000004';
  const p5 = '00000005-0000-4000-8000-000000000005';
  const p6 = '00000006-0000-4000-8000-000000000006';
  const p7 = '00000007-0000-4000-8000-000000000007';
  const activeProducts = new Set([p1, p2, p3, p4, p5, p6, p7]);

  assert.equal(isValidUuid(p1), true);
  assert.equal(isValidUuid('tp-sample-01'), false);

  let activeSessionUid: string | null = userA;
  const rows: Array<{ id: string; user_id: string; product_id: string; created_at: string }> = [];

  const mockDb = {
    from: (table: string) => {
      if (table === 'products') {
        return {
          select: () => ({
            in: (_col: string, ids: string[]) => ({
              eq: async () => ({
                data: ids.filter((id) => activeProducts.has(id)).map((id) => ({ id })),
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === 'customer_wishlists') {
        return {
          select: () => {
            let filterUid: string | null = null;
            const query = {
              eq: (col: string, val: string) => {
                if (col === 'user_id') filterUid = val;
                return query;
              },
              order: async () => ({
                data: rows.filter(
                  (r) =>
                    activeSessionUid !== null &&
                    r.user_id === activeSessionUid &&
                    (!filterUid || r.user_id === filterUid),
                ),
                error: null,
              }),
            };
            return query;
          },
          upsert: async (
            payload:
              | { user_id: string; product_id: string }
              | Array<{ user_id: string; product_id: string }>,
          ) => {
            const list = Array.isArray(payload) ? payload : [payload];
            for (const item of list) {
              if (!activeSessionUid || item.user_id !== activeSessionUid) {
                return { error: { message: 'new row violates row-level security policy' } };
              }
              if (!activeProducts.has(item.product_id)) {
                return { error: { message: 'new row violates row-level security policy' } };
              }
              const duplicate = rows.some(
                (r) => r.user_id === item.user_id && r.product_id === item.product_id,
              );
              if (!duplicate) {
                rows.unshift({
                  id: `wl-${rows.length + 1}`,
                  user_id: item.user_id,
                  product_id: item.product_id,
                  created_at: new Date().toISOString(),
                });
              }
            }
            return { error: null };
          },
          delete: () => {
            const filters: Array<[string, string]> = [];
            const delQuery = {
              eq: (col: string, val: string) => {
                filters.push([col, val]);
                return delQuery;
              },
              then: (resolve: (res: { error: null }) => void) => {
                for (let i = rows.length - 1; i >= 0; i -= 1) {
                  const row = rows[i];
                  if (row.user_id !== activeSessionUid) continue;
                  const matches = filters.every(([c, v]) =>
                    c === 'user_id' ? row.user_id === v : row.product_id === v,
                  );
                  if (matches) rows.splice(i, 1);
                }
                resolve({ error: null });
              },
            };
            return delQuery;
          },
        };
      }

      throw new Error(`Unexpected table ${table}`);
    },
  };

  // User A saves 5 products -> signs out -> signs back in -> all 5 restored
  activeSessionUid = userA;
  for (const pid of [p1, p2, p3, p4, p5]) {
    await addCustomerWishlistItem(userA, pid, mockDb as never);
  }
  activeSessionUid = null; // Sign out does not delete DB records
  assert.equal(rows.filter((r) => r.user_id === userA).length, 5);

  activeSessionUid = userA;
  const restoredA = await fetchCustomerWishlistIds(userA, mockDb as never);
  assert.equal(restoredA.length, 5);
  assert.deepEqual([...restoredA].sort(), [p1, p2, p3, p4, p5]);

  // User B signs in -> empty wishlist, never sees User A's 5 items, saves p6
  activeSessionUid = userB;
  assert.deepEqual(await fetchCustomerWishlistIds(userB, mockDb as never), []);
  assert.deepEqual(await fetchCustomerWishlistIds(userA, mockDb as never), []);
  await addCustomerWishlistItem(userB, p6, mockDb as never);
  assert.deepEqual(await fetchCustomerWishlistIds(userB, mockDb as never), [p6]);

  // User A signs in again with guest items [p1 (duplicate), p7 (new), 'tp-sample-01' (non-UUID)]
  // -> merges safely without duplicating p1 or overwriting User A's saved items (total 6)
  activeSessionUid = userA;
  const mergedA = await mergeCustomerWishlistItems(
    userA,
    [p1, p7, 'tp-sample-01'],
    mockDb as never,
  );
  assert.equal(mergedA.length, 6);
  assert.deepEqual([...mergedA].sort(), [p1, p2, p3, p4, p5, p7]);

  // User B's wishlist remains untouched
  activeSessionUid = userB;
  assert.deepEqual(await fetchCustomerWishlistIds(userB, mockDb as never), [p6]);

  // Missing customer_wishlists schema throws WishlistSchemaMissingError and flags readiness 008
  const missingWishlistDb = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          order: async () => ({
            data: null,
            error: {
              code: 'PGRST205',
              message: "Could not find the table 'public.customer_wishlists' in the schema cache",
            },
          }),
        }),
        limit: async () =>
          table === 'customer_wishlists'
            ? {
                data: null,
                error: {
                  code: 'PGRST205',
                  message: "Could not find the table 'public.customer_wishlists' in the schema cache",
                },
              }
            : { data: [], error: null },
      }),
    }),
  };

  await assert.rejects(
    () => fetchCustomerWishlistIds(userA, missingWishlistDb as never),
    (err: unknown) => err instanceof WishlistSchemaMissingError,
  );
  const schemaStatus = await checkSupabaseAdminSchemaStatus(missingWishlistDb as never);
  assert.equal(schemaStatus.ready, false);
  assert.ok(schemaStatus.missingParts.includes('008: public.customer_wishlists'));

  // Verify WishlistContext & WishlistDrawer handle sign-out preservation, guest cleanup, Realtime sync & errors
  const wishlistContextSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/context/WishlistContext.tsx'),
    'utf8',
  );
  const wishlistDrawerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/WishlistDrawer.tsx'),
    'utf8',
  );
  assert.match(wishlistContextSrc, /mergeCustomerWishlistItems/);
  assert.match(wishlistContextSrc, /clearGuestWishlistStorage/);
  assert.match(wishlistContextSrc, /subscribeToCustomerWishlist/);
  assert.match(wishlistContextSrc, /WishlistSchemaMissingError/);
  assert.match(wishlistDrawerSrc, /data-testid="wishlist-sync-error"/);
  assert.match(wishlistDrawerSrc, /data-testid="wishlist-loading"/);
});

test('migration 009 defines non-destructive indexes and security-definer workspace aggregation RPCs cleanly', () => {
  const migration009 = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/009_high_scale_performance_and_rate_limits.sql'),
    'utf8',
  );
  const setupSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/setup_complete.sql'),
    'utf8',
  );

  for (const [label, sqlText] of [
    ['009_high_scale_performance_and_rate_limits.sql', migration009],
    ['setup_complete.sql', setupSql],
  ] as const) {
    const noComments = sqlText.replace(/--.*$/gm, '');
    const dollarTags = noComments.match(/\$[a-zA-Z0-9_]*\$/g) ?? [];
    assert.ok(dollarTags.length >= 4, `${label} missing dollar tags`);
    const tagCounts = new Map<string, number>();
    for (const tag of dollarTags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
    for (const [tag, count] of tagCounts.entries()) {
      assert.equal(count % 2, 0, `${label}: unmatched dollar tag ${tag}`);
    }

    const withoutDollarBodies = noComments.replace(
      /(\$[a-zA-Z0-9_]*\$)[\s\S]*?\1/g,
      '$$BODY$$',
    );
    const singleQuotes = (withoutDollarBodies.match(/'/g) ?? []).length;
    assert.equal(singleQuotes % 2, 0, `${label}: unbalanced single quotes`);
    assert.doesNotMatch(noComments, /\bdrop\s+table\b/i);
    assert.doesNotMatch(noComments, /\btruncate\b/i);

    for (const idxName of [
      'idx_products_active_only_created_at',
      'idx_products_active_category_created',
      'idx_products_active_slug',
      'idx_products_name_trgm',
      'idx_products_description_trgm',
      'idx_categories_name_trgm',
      'idx_click_analytics_product_clicked',
      'idx_click_analytics_owner_product_clicked',
      'idx_admin_activity_logs_actor_created',
    ]) {
      assert.match(sqlText, new RegExp(idxName, 'i'), `${label} missing index ${idxName}`);
    }

    assert.match(sqlText, /public\.get_workspace_product_counts/i);
    assert.match(sqlText, /public\.get_workspace_click_analytics_summary/i);
    assert.match(sqlText, /revoke all on function public\.get_workspace_product_counts/i);
    assert.match(sqlText, /revoke all on function public\.get_workspace_click_analytics_summary/i);
  }
});

test('single-roundtrip aggregation RPC fast-paths work cleanly for Owner/Admin analytics and counts', async () => {
  const rpcCalls: Array<{ fn: string; params: Record<string, unknown> }> = [];
  const adminId = 'aaaaaaaa-1111-2222-3333-444444444444';

  const rpcCapableClient = {
    rpc: async (fn: string, params: Record<string, unknown>) => {
      rpcCalls.push({ fn, params });
      if (fn === 'get_workspace_product_counts') {
        return { data: { total: 45, active: 40, inactive: 5 }, error: null };
      }
      if (fn === 'get_workspace_click_analytics_summary') {
        return {
          data: {
            totalClicks: 1200,
            todayClicks: 38,
            last7DaysClicks: 320,
            last30DaysClicks: 980,
          },
          error: null,
        };
      }
      return { data: null, error: { message: 'unknown rpc' } };
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            range: async () => ({
              data:
                table === 'click_analytics'
                  ? [
                      {
                        id: 'clk-rpc-1',
                        product_id: 'prod-1',
                        product_owner_id: adminId,
                        clicked_at: '2026-12-06T10:00:00Z',
                        source: 'homepage',
                      },
                    ]
                  : [],
              error: null,
            }),
          }),
        }),
        order: () => ({
          range: async () => ({ data: [], error: null }),
        }),
      }),
    }),
  };

  const productRes = await fetchAdminProductsAndCounts({
    client: rpcCapableClient as never,
    scopeUserId: adminId,
    isOwner: false,
  });
  assert.deepEqual(productRes.counts, { total: 45, active: 40, inactive: 5 });

  const clickRes = await fetchLiveClickAnalyticsFromSupabase({
    client: rpcCapableClient as never,
    ownerUserId: adminId,
    isOwner: false,
  });
  assert.deepEqual(clickRes.exactCounts, {
    totalClicks: 1200,
    todayClicks: 38,
    last7DaysClicks: 320,
    last30DaysClicks: 980,
  });
  assert.equal(clickRes.events.length, 1);

  assert.equal(
    rpcCalls.some(
      (c) =>
        c.fn === 'get_workspace_product_counts' &&
        c.params.p_filter_admin_id === adminId,
    ),
    true,
  );
  assert.equal(
    rpcCalls.some(
      (c) =>
        c.fn === 'get_workspace_click_analytics_summary' &&
        c.params.p_filter_admin_id === adminId,
    ),
    true,
  );
});

test('high-scale client/server optimizations enforce lazy routes, gated Realtime sockets, and caching headers', () => {
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const catalogCtxSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/context/CatalogContext.tsx'), 'utf8');
  const wishlistCtxSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/context/WishlistContext.tsx'), 'utf8');
  const viteConfigSrc = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
  const netlifySrc = fs.readFileSync(path.resolve(process.cwd(), 'netlify.toml'), 'utf8');
  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');

  assert.match(appSrc, /lazy\(\(\) =>/);
  assert.match(appSrc, /Suspense fallback/);
  assert.match(catalogCtxSrc, /shouldOpenRbacRealtime/);
  assert.match(catalogCtxSrc, /storefrontCache/);
  assert.match(wishlistCtxSrc, /WISHLIST_BROADCAST_CHANNEL/);
  assert.match(wishlistCtxSrc, /isDrawerOpen\s*\?\s*subscribeToCustomerWishlist/);
  assert.match(viteConfigSrc, /manualChunks/);
  assert.match(netlifySrc, /immutable/);
  assert.match(netlifySrc, /X-Content-Type-Options/);
  assert.match(serverSrc, /SlidingWindowRateLimiter/);
  assert.match(serverSrc, /\/api\/health/);
});

test('migration 010 and setup_complete.sql add 100k catalog indexes, search/bulk RPCs cleanly without destructive DDL', () => {
  const migration010 = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/010_large_catalog_100k_optimization.sql'),
    'utf8',
  );
  const setupSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/setup_complete.sql'),
    'utf8',
  );

  for (const sql of [migration010, setupSql]) {
    assert.match(sql, /idx_products_search_vector/);
    assert.match(sql, /idx_products_active_price_asc/);
    assert.match(sql, /idx_products_owner_active_created/);
    assert.match(sql, /search_public_products_page/);
    assert.match(sql, /search_admin_products_page/);
    assert.match(sql, /bulk_upsert_products_json/);
    assert.match(sql, /bulk_update_products_json/);
    assert.match(sql, /export_workspace_products_batch/);
  }

  // Verify non-destructive SQL hygiene outside dollar-quote function bodies
  const withoutComments = migration010.replace(/--.*$/gm, '');
  const withoutDollarQuotes = withoutComments.replace(/\$[a-z0-9_]*\$[\s\S]*?\$[a-z0-9_]*\$/gi, '');
  assert.doesNotMatch(withoutDollarQuotes, /\bdrop\s+table\b|\btruncate\b|\bdelete\s+from\b/i);
});

test('searchPublicProductsPage returns lightweight card payloads cleanly and searchAdminProductsPage / bulk RPCs enforce Admin isolation', async () => {
  const {
    PUBLIC_PRODUCT_CARD_SELECT,
    bulkUpdateProductsInSupabase,
    bulkUpsertProductsInSupabase,
    searchAdminProductsPage,
    searchPublicProductsPage,
  } = await import('./productService.ts');

  // Storefront card projection intentionally omits heavy detail/internal fields
  assert.doesNotMatch(PUBLIC_PRODUCT_CARD_SELECT, /\bdescription\b/);
  assert.doesNotMatch(PUBLIC_PRODUCT_CARD_SELECT, /\bhighlights\b/);
  assert.doesNotMatch(PUBLIC_PRODUCT_CARD_SELECT, /\bimage_urls\b/);
  assert.doesNotMatch(PUBLIC_PRODUCT_CARD_SELECT, /\bcreated_by\b/);

  const calls: Array<{ fn: string; params: Record<string, unknown> }> = [];
  const mockClient = {
    rpc: async (fn: string, params: Record<string, unknown>) => {
      calls.push({ fn, params });
      if (fn === 'search_public_products_page') {
        return {
          data: {
            items: [
              {
                id: 'p-101',
                name: 'Handloom Kurta',
                slug: 'handloom-kurta',
                price: 699,
                original_price: 999,
                image_url: 'https://cdn.example.com/kurta-thumb.webp',
                category_id: 'cat-1',
                affiliate_url: 'https://www.meesho.com/kurta/p/101',
                active: true,
                featured: true,
                created_at: '2026-12-08T00:00:00Z',
                updated_at: '2026-12-08T00:00:00Z',
                categories: { id: 'cat-1', name: 'Women', slug: 'women' },
              },
            ],
            totalCount: 50000,
            limit: 24,
            offset: 24,
          },
          error: null,
        };
      }
      if (fn === 'search_admin_products_page') {
        return {
          data: {
            items: [],
            totalCount: 120,
            limit: 25,
            offset: 0,
          },
          error: null,
        };
      }
      if (fn === 'bulk_upsert_products_json') {
        return {
          data: { insertedCount: 2, updatedCount: 0, skippedCount: 0, details: [] },
          error: null,
        };
      }
      if (fn === 'bulk_update_products_json') {
        return { data: { updatedCount: 2 }, error: null };
      }
      return { data: null, error: null };
    },
  };

  const pubPage = await searchPublicProductsPage({
    searchQuery: 'kurta',
    categorySlug: 'women',
    sortBy: 'price-asc',
    limit: 24,
    offset: 24,
    clientOverride: mockClient as never,
  });
  assert.equal(pubPage.totalCount, 50000);
  assert.equal(pubPage.items.length, 1);
  assert.equal(pubPage.items[0].createdBy, null);

  await searchAdminProductsPage({
    client: mockClient as never,
    scopeUserId: 'admin-uuid-1',
    isOwner: false,
    searchQuery: 'kurta',
    limit: 25,
    offset: 0,
  });
  const adminCall = calls.find((c) => c.fn === 'search_admin_products_page');
  assert.equal(adminCall?.params.p_filter_admin_id, 'admin-uuid-1');

  const bulkImport = await bulkUpsertProductsInSupabase(
    [
      {
        name: 'Item 1',
        slug: 'item-1',
        description: 'Desc',
        price: 399,
        categoryId: 'cat-1',
        affiliateUrl: 'https://www.meesho.com/i/p/1',
        images: ['https://cdn.example.com/1-full.webp'],
        highlights: [],
        active: true,
        featured: false,
      },
      {
        name: 'Item 2',
        slug: 'item-2',
        description: 'Desc 2',
        price: 499,
        categoryId: 'cat-1',
        affiliateUrl: 'https://www.meesho.com/i/p/2',
        images: ['https://cdn.example.com/2-full.webp'],
        highlights: [],
        active: true,
        featured: false,
      },
    ],
    'create_or_skip',
    { client: mockClient as never, scopeUserId: 'admin-uuid-1', isOwner: false },
  );
  assert.equal(bulkImport.insertedCount, 2);

  await assert.rejects(
    () =>
      bulkUpdateProductsInSupabase(['p-1'], 'activate', null, {
        client: mockClient as never,
        isOwner: false,
      }),
    /Access denied/i,
  );
});

test('fetchLatestHeroCarouselProducts dynamically fetches latest 5 published products across Owner, Admin 1, and Admin 2 workspaces', async () => {
  const {
    HERO_CAROUSEL_PRODUCT_SELECT,
    fetchLatestHeroCarouselProducts,
    fetchStorefrontShowcaseProducts,
  } = await import('./productService.ts');

  // Projection must include description for hero carousel copy while excluding created_by
  assert.match(HERO_CAROUSEL_PRODUCT_SELECT, /\bdescription\b/);
  assert.doesNotMatch(HERO_CAROUSEL_PRODUCT_SELECT, /\bcreated_by\b/);

  const dbRows: Array<Record<string, unknown>> = [
    {
      id: 'p-1',
      name: 'Older Product 1',
      slug: 'older-1',
      description: 'Older active 1',
      price: 299,
      image_url: 'https://cdn.example.com/1.webp',
      category_id: 'cat-1',
      affiliate_url: 'https://www.meesho.com/older-1/p/1',
      active: true,
      featured: true,
      carousel_enabled: true,
      carousel_order: 1,
      created_at: '2026-12-01T10:00:00+00:00',
      updated_at: '2026-12-01T10:00:00+00:00',
      categories: { id: 'cat-1', name: 'Women', slug: 'women' },
    },
    {
      id: 'p-2',
      name: 'Older Product 2',
      slug: 'older-2',
      description: 'Older active 2',
      price: 399,
      image_url: 'https://cdn.example.com/2.webp',
      category_id: 'cat-1',
      affiliate_url: 'https://www.meesho.com/older-2/p/2',
      active: true,
      featured: true,
      carousel_enabled: false,
      carousel_order: null,
      created_at: '2026-12-02T10:00:00+00:00',
      updated_at: '2026-12-02T10:00:00+00:00',
      categories: { id: 'cat-1', name: 'Women', slug: 'women' },
    },
    {
      id: 'p-3',
      name: 'Owner Upload',
      slug: 'owner-upload',
      description: 'Uploaded by Website Owner',
      price: 499,
      image_url: 'https://cdn.example.com/3.webp',
      category_id: 'cat-1',
      affiliate_url: 'https://www.meesho.com/owner-upload/p/3?aff=owner',
      active: true,
      featured: true,
      carousel_enabled: false,
      carousel_order: null,
      created_at: '2026-12-05T10:00:00+00:00',
      updated_at: '2026-12-05T10:00:00+00:00',
      categories: { id: 'cat-1', name: 'Women', slug: 'women' },
    },
    {
      id: 'p-4',
      name: 'Admin 1 Upload',
      slug: 'admin1-upload',
      description: 'Uploaded by Admin 1',
      price: 599,
      image_url: 'https://cdn.example.com/4.webp',
      category_id: 'cat-1',
      affiliate_url: 'https://www.meesho.com/admin1-upload/p/4?aff=a1',
      active: true,
      featured: true,
      carousel_enabled: false,
      carousel_order: null,
      created_at: '2026-12-06T10:00:00+00:00',
      updated_at: '2026-12-06T10:00:00+00:00',
      categories: { id: 'cat-1', name: 'Women', slug: 'women' },
    },
    {
      id: 'p-5',
      name: 'Admin 2 Upload',
      slug: 'admin2-upload',
      description: 'Uploaded by Admin 2',
      price: 699,
      image_url: 'https://cdn.example.com/5.webp',
      category_id: 'cat-1',
      affiliate_url: 'https://www.meesho.com/admin2-upload/p/5?aff=a2',
      active: true,
      featured: true,
      carousel_enabled: false,
      carousel_order: null,
      created_at: '2026-12-07T10:00:00+00:00',
      updated_at: '2026-12-07T10:00:00+00:00',
      categories: { id: 'cat-1', name: 'Women', slug: 'women' },
    },
    {
      id: 'p-6',
      name: 'Owner Latest Pick',
      slug: 'owner-latest',
      description: 'Newest active upload by Owner',
      price: 799,
      image_url: 'https://cdn.example.com/6.webp',
      category_id: 'cat-1',
      affiliate_url: 'https://www.meesho.com/owner-latest/p/6?aff=owner2',
      active: true,
      featured: true,
      carousel_enabled: false,
      carousel_order: null,
      created_at: '2026-12-08T10:00:00+00:00',
      updated_at: '2026-12-08T10:00:00+00:00',
      categories: { id: 'cat-1', name: 'Women', slug: 'women' },
    },
    {
      id: 'p-draft',
      name: 'Unpublished Draft',
      slug: 'unpublished-draft',
      description: 'Must stay hidden from customers',
      price: 899,
      image_url: 'https://cdn.example.com/draft.webp',
      category_id: 'cat-1',
      affiliate_url: 'https://www.meesho.com/draft/p/7',
      active: false,
      featured: true,
      carousel_enabled: false,
      carousel_order: null,
      created_at: '2026-12-09T10:00:00+00:00',
      updated_at: '2026-12-09T10:00:00+00:00',
      categories: { id: 'cat-1', name: 'Women', slug: 'women' },
    },
  ];

  const observedFilters: Array<{ col: string; val: unknown }> = [];
  const observedOrders: Array<{ col: string; ascending: boolean }> = [];

  const mockSupabase = {
    from: (table: string) => {
      assert.equal(table, 'products');
      return {
        select: () => {
          let filtered = [...dbRows];
          const orders: Array<{ col: string; ascending: boolean }> = [];
          const runSlice = (start: number, end: number) => {
            const sorted = [...filtered].sort((a, b) =>
              String(b.created_at).localeCompare(String(a.created_at)),
            );
            return { data: sorted.slice(start, end + 1), error: null };
          };
          const builder = {
            eq: (col: string, val: unknown) => {
              observedFilters.push({ col, val });
              filtered = filtered.filter((r) => r[col] === val);
              return builder;
            },
            order: (col: string, opts?: { ascending?: boolean }) => {
              const asc = opts?.ascending ?? true;
              orders.push({ col, ascending: asc });
              observedOrders.push({ col, ascending: asc });
              return builder;
            },
            limit: async (n: number) => runSlice(0, n - 1),
            range: async (from: number, to: number) => runSlice(from, to),
          };
          return builder;
        },
      };
    },
  };

  const latest5 = await fetchLatestHeroCarouselProducts(5, mockSupabase as never);
  assert.equal(latest5.length, 5);
  assert.deepEqual(
    latest5.map((p) => p.id),
    ['p-6', 'p-5', 'p-4', 'p-3', 'p-2'],
  );
  assert.equal(latest5[0].description, 'Newest active upload by Owner');
  assert.equal(latest5[0].affiliateUrl, 'https://www.meesho.com/owner-latest/p/6?aff=owner2');
  assert.equal(latest5[1].affiliateUrl, 'https://www.meesho.com/admin2-upload/p/5?aff=a2');
  assert.equal(latest5[2].affiliateUrl, 'https://www.meesho.com/admin1-upload/p/4?aff=a1');
  assert.ok(!latest5.some((p) => p.id === 'p-draft' || p.id === 'p-1'));

  // Must filter strictly by active=true and NEVER query carousel_enabled=true
  assert.ok(observedFilters.some((f) => f.col === 'active' && f.val === true));
  assert.ok(!observedFilters.some((f) => f.col === 'carousel_enabled'));
  assert.ok(observedOrders.some((o) => o.col === 'created_at' && o.ascending === false));

  // Unpublishing p-5 immediately drops it and pulls p-1 back into slot #5
  dbRows.find((r) => r.id === 'p-5')!.active = false;
  const afterUnpublish = await fetchLatestHeroCarouselProducts(5, mockSupabase as never);
  assert.deepEqual(
    afterUnpublish.map((p) => p.id),
    ['p-6', 'p-4', 'p-3', 'p-2', 'p-1'],
  );

  // Storefront showcase query must also avoid manual carousel_enabled queries
  observedFilters.length = 0;
  const showcase = await fetchStorefrontShowcaseProducts(48, mockSupabase as never);
  assert.ok(!observedFilters.some((f) => f.col === 'carousel_enabled'));
  assert.ok(!showcase.some((p) => p.id === 'p-draft' || p.id === 'p-5'));
});



