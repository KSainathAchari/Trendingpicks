import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  isAuthUserEmailConfirmed,
  registerUserAccount,
  resolveEmailConfirmationRedirectUrl,
} from '../services/adminAuthService.ts';
import { fetchOwnProfileFullName } from '../services/customerService.ts';
import {
  parseAuthConfirmationRedirectParams,
  resolveWelcomeDisplayName,
} from './welcomeDisplay.ts';

test('resolveWelcomeDisplayName returns null when unauthenticated or when display name is missing/email-only', () => {
  // Unauthenticated session must never produce a welcome name
  assert.equal(
    resolveWelcomeDisplayName({
      authUser: null,
      profileFullName: 'Leaked Name',
      adminProfile: { userId: 'u-1', fullName: 'Admin Name' },
    }),
    null,
  );

  // Customer with no saved display name or email-only metadata must return null (no invented name, no email leak)
  assert.equal(
    resolveWelcomeDisplayName({
      authUser: {
        id: 'cust-1',
        email: 'ananya@example.com',
        user_metadata: {},
      },
      profileFullName: null,
    }),
    null,
  );

  assert.equal(
    resolveWelcomeDisplayName({
      authUser: {
        id: 'cust-1',
        email: 'ananya@example.com',
        user_metadata: { full_name: 'ananya@example.com' },
      },
      profileFullName: 'User',
    }),
    null,
  );
});

test('resolveWelcomeDisplayName prioritizes actual saved profile name and never crosses customer boundaries', () => {
  assert.equal(
    resolveWelcomeDisplayName({
      authUser: {
        id: 'cust-a',
        email: 'a@example.com',
        user_metadata: { full_name: 'Old Metadata Name' },
      },
      profileFullName: 'Ananya Sharma',
    }),
    'Ananya Sharma',
  );

  assert.equal(
    resolveWelcomeDisplayName({
      authUser: {
        id: 'cust-b',
        email: 'b@example.com',
        user_metadata: { full_name: 'Rahul Verma' },
      },
      profileFullName: null,
      // Mismatched adminProfile userId must be ignored strictly
      adminProfile: { userId: 'other-admin', fullName: 'Wrong Admin Name' },
    }),
    'Rahul Verma',
  );
});

test('fetchOwnProfileFullName queries user_profiles strictly scoped by auth user_id', async () => {
  let queriedUserId: string | null = null;
  const mockClient = {
    from(table: string) {
      assert.equal(table, 'user_profiles');
      return {
        select(cols: string) {
          assert.equal(cols, 'full_name');
          return {
            eq(col: string, val: string) {
              assert.equal(col, 'user_id');
              queriedUserId = val;
              return {
                async maybeSingle() {
                  return { data: { full_name: 'Priya Nair' }, error: null };
                },
              };
            },
          };
        },
      };
    },
  };

  const fullName = await fetchOwnProfileFullName(
    'user-123',
    mockClient as unknown as Parameters<typeof fetchOwnProfileFullName>[1],
  );
  assert.equal(queriedUserId, 'user-123');
  assert.equal(fullName, 'Priya Nair');
});

test('Customer post-login redirect, WelcomePage branding/Shop Now, Account Settings, Wishlist, and Admin login isolation stay wired', () => {
  const appTsx = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const accountTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/CustomerAccountPage.tsx'),
    'utf8',
  );
  const welcomeTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/WelcomePage.tsx'),
    'utf8',
  );
  const profileMenuTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ProfileMenu.tsx'),
    'utf8',
  );
  const adminLoginTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/AdminLoginPage.tsx'),
    'utf8',
  );

  // 1. /welcome route added alongside preserved /account and /admin routes
  assert.match(appTsx, /path="\/welcome"[\s\S]*?<WelcomePage/);
  assert.match(appTsx, /path="\/account"[\s\S]*?<CustomerAccountPage/);
  assert.match(appTsx, /path="\/admin"[\s\S]*?<ProtectedAdminRoute>/);

  // 2. Customer login and non-confirmation registration redirect cleanly to /welcome
  assert.match(
    accountTsx,
    /await signInUserAccount\(validation\.email, password\)[\s\S]*?navigate\('\/welcome', \{ replace: true \}\)/,
  );
  assert.match(
    accountTsx,
    /if \(res\.needsEmailConfirmation\)[\s\S]*?else \{[\s\S]*?navigate\('\/welcome', \{ replace: true \}\)/,
  );

  // 3. Account Settings management & Wishlist drawer trigger remain intact on /account and ProfileMenu
  assert.match(accountTsx, /handleSaveCustomerProfile/);
  assert.match(accountTsx, /My Wishlist/);
  assert.match(accountTsx, /Submit Admin Access Request/);
  assert.match(profileMenuTsx, /to="\/account"[\s\S]*?My Account/);

  // 4. WelcomePage enforces auth guard, email confirmation check, branding colors, exact copy, and single Shop Now button to /
  assert.match(welcomeTsx, /if \(!authUser\)[\s\S]*?<Navigate to="\/account" replace \/>/);
  assert.match(welcomeTsx, /isAuthUserEmailConfirmed/);
  assert.match(welcomeTsx, /parseAuthConfirmationRedirectParams/);
  assert.match(welcomeTsx, /Welcome to[\s\S]*Trending Picks[\s\S]*!/);
  assert.match(welcomeTsx, /Discover\. Explore\. Shop\./);
  assert.match(welcomeTsx, /to="\/"[\s\S]*?Shop Now/);
  assert.match(welcomeTsx, /#171A2C/);
  assert.match(welcomeTsx, /#F4A62A/);

  // 5. AdminLoginPage remains untouched (still redirects to /admin/dashboard)
  assert.match(adminLoginTsx, /navigate\('\/admin\/dashboard', \{ replace: true \}\)/);
});

test('registerUserAccount configures /welcome emailRedirectTo, enforces confirmation checks, and handles redirect callback errors', async () => {
  let capturedSignUpPayload:
    | {
        email: string;
        password: string;
        options?: { emailRedirectTo?: string; data?: { full_name?: string } };
      }
    | undefined;

  const mockSupabaseClient = {
    auth: {
      async signUp(payload: {
        email: string;
        password: string;
        options?: { emailRedirectTo?: string; data?: { full_name?: string } };
      }) {
        capturedSignUpPayload = payload;
        return { data: { user: { id: 'u-new' }, session: null }, error: null };
      },
    },
  };

  const result = await registerUserAccount(
    {
      fullName: '  Meera Krishnan  ',
      email: ' meera@example.com ',
      password: 'password123',
      emailRedirectTo: 'https://trendingpicks.netlify.app/welcome',
    },
    mockSupabaseClient as unknown as Parameters<typeof registerUserAccount>[1],
  );

  assert.equal(result.needsEmailConfirmation, true);
  assert.equal(capturedSignUpPayload?.email, 'meera@example.com');
  assert.equal(
    capturedSignUpPayload?.options?.emailRedirectTo,
    'https://trendingpicks.netlify.app/welcome',
  );
  assert.equal(
    capturedSignUpPayload?.options?.data?.full_name,
    'Meera Krishnan',
  );

  // Unsafe URL schemes must never pass through redirect URL resolver
  assert.equal(
    resolveEmailConfirmationRedirectUrl('javascript:alert(1)'),
    undefined,
  );
  assert.equal(
    resolveEmailConfirmationRedirectUrl('https://trendingpicks.netlify.app/welcome'),
    'https://trendingpicks.netlify.app/welcome',
  );

  // Unconfirmed Supabase users must be blocked from Welcome page access
  assert.equal(
    isAuthUserEmailConfirmed({
      id: 'u-unverified',
      email_confirmed_at: null,
      confirmed_at: null,
    } as never),
    false,
  );
  assert.equal(
    isAuthUserEmailConfirmed({
      id: 'u-verified',
      email_confirmed_at: '2026-12-08T10:00:00Z',
    } as never),
    true,
  );

  // Expired/invalid verification links return clean error notice and never trigger success
  const expired = parseAuthConfirmationRedirectParams(
    '',
    '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
  );
  assert.equal(expired.hasError, true);
  assert.match(expired.errorMessage ?? '', /expired/i);

  const callbackOk = parseAuthConfirmationRedirectParams('?code=pkce-code-123', '');
  assert.equal(callbackOk.hasError, false);
  assert.equal(callbackOk.hasAuthCallbackParams, true);
});

test('Branded Supabase Confirm signup email template preserves {{ .ConfirmationURL }}, display name metadata, branding, and Gmail-safe markup', () => {
  const emailHtml = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/email_templates/confirm_signup.html'),
    'utf8',
  );

  // Must use Supabase's verified ConfirmationURL on the SHOP NOW CTA (never bypass verification)
  assert.match(emailHtml, /href="\{\{\s*\.ConfirmationURL\s*\}\}"/);
  assert.doesNotMatch(emailHtml, /href="[^"]*\/welcome"/);

  // Must render saved customer full name metadata safely via Go template syntax
  assert.match(emailHtml, /\{\{\s*\.Data\.full_name\s*\}\}/);
  assert.match(emailHtml, /Hello,/);

  // Required copy & Trending Picks palette
  assert.match(emailHtml, /Welcome to\s*<span[^>]*>Trending Picks<\/span>!/);
  assert.match(emailHtml, /Discover\. Explore\. Shop\./);
  assert.match(emailHtml, /SHOP NOW\s*&rarr;/);
  assert.match(
    emailHtml,
    /We&#39;re happy to have you with us\. Discover exciting products, explore collections, and find your next favorite picks\./,
  );
  assert.match(emailHtml, /#171A2C/i);
  assert.match(emailHtml, /#F4A62A/i);

  // Email client compatibility: table layout, no stripped <svg> or external broken localhost img
  assert.match(emailHtml, /role="presentation"/);
  assert.doesNotMatch(emailHtml, /<svg\b/i);
  assert.doesNotMatch(emailHtml, /localhost/i);
});

