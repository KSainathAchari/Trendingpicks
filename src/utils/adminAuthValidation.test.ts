import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  canAccessAdminDashboard,
  hasAuthorizedAdminRole,
  isOwnerProfile,
  validateAdminLoginInput,
  validatePasswordResetEmail,
} from './adminAuthValidation.ts';
import {
  adminAuthService,
  AUTH_SETUP_REQUIRED_MESSAGE,
  getCurrentAdminSession,
  signInAdminWithEmail,
} from '../services/adminAuthService.ts';

test('validateAdminLoginInput catches empty fields, invalid email format, and accepts valid input', () => {
  const bothEmpty = validateAdminLoginInput('', '');
  assert.equal(bothEmpty.valid, false);
  assert.equal(bothEmpty.fieldErrors.email, 'Email address is required.');
  assert.equal(bothEmpty.fieldErrors.password, 'Password is required.');

  const invalidEmail = validateAdminLoginInput('not-an-email', 'secret123');
  assert.equal(invalidEmail.valid, false);
  assert.equal(invalidEmail.fieldErrors.email, 'Enter a valid email address.');
  assert.equal(invalidEmail.fieldErrors.password, undefined);

  const missingPassword = validateAdminLoginInput('admin@trendingpicks.com', '');
  assert.equal(missingPassword.valid, false);
  assert.equal(missingPassword.fieldErrors.email, undefined);
  assert.equal(missingPassword.fieldErrors.password, 'Password is required.');

  const valid = validateAdminLoginInput('  admin@trendingpicks.com ', 'myPass!1');
  assert.equal(valid.valid, true);
  assert.equal(valid.email, 'admin@trendingpicks.com');
  assert.deepEqual(valid.fieldErrors, {});
});

test('validatePasswordResetEmail validates email formatting cleanly', () => {
  assert.equal(validatePasswordResetEmail('').valid, false);
  assert.equal(validatePasswordResetEmail('bad@').valid, false);
  const ok = validatePasswordResetEmail(' owner@trendingpicks.com ');
  assert.equal(ok.valid, true);
  assert.equal(ok.email, 'owner@trendingpicks.com');
});

test('canAccessAdminDashboard permits owner and approved admin roles while blocking user/unconfigured sessions', () => {
  const ownerProfile = {
    id: 'adm-owner',
    userId: 'usr-owner',
    email: 'owner@trendingpicks.com',
    fullName: 'Website Owner',
    role: 'owner' as const,
  };
  const adminProfile = {
    id: 'adm-1',
    userId: 'usr-1',
    email: 'admin@trendingpicks.com',
    fullName: 'Approved Admin',
    role: 'admin' as const,
  };

  assert.equal(hasAuthorizedAdminRole(null), false);
  assert.equal(hasAuthorizedAdminRole(ownerProfile), true);
  assert.equal(hasAuthorizedAdminRole(adminProfile), true);
  assert.equal(isOwnerProfile(ownerProfile), true);
  assert.equal(isOwnerProfile(adminProfile), false);
  assert.equal(isOwnerProfile(null), false);

  assert.equal(
    hasAuthorizedAdminRole({
      ...adminProfile,
      role: 'user' as never,
    }),
    false,
  );
  assert.equal(
    hasAuthorizedAdminRole({
      ...adminProfile,
      role: 'super_admin' as never,
    }),
    false,
  );
  assert.equal(
    hasAuthorizedAdminRole({
      ...adminProfile,
      role: 'viewer' as never,
    }),
    false,
  );

  // Never allow dashboard access while provider is not configured
  assert.deepEqual(
    canAccessAdminDashboard({
      providerConfigured: false,
      isCheckingSession: false,
      adminProfile: ownerProfile,
    }),
    { allowed: false, status: 'setup_required' },
  );

  // Never allow while loading
  assert.deepEqual(
    canAccessAdminDashboard({
      providerConfigured: true,
      isCheckingSession: true,
      adminProfile,
    }),
    { allowed: false, status: 'loading' },
  );

  // Block unauthenticated users and normal User accounts even when provider IS configured
  assert.deepEqual(
    canAccessAdminDashboard({
      providerConfigured: true,
      isCheckingSession: false,
      adminProfile: null,
    }),
    { allowed: false, status: 'unauthenticated' },
  );

  // Grant access ONLY when provider configured, session verified, and role is 'owner' or 'admin'
  assert.deepEqual(
    canAccessAdminDashboard({
      providerConfigured: true,
      isCheckingSession: false,
      adminProfile: ownerProfile,
    }),
    { allowed: true, status: 'authorized' },
  );
  assert.deepEqual(
    canAccessAdminDashboard({
      providerConfigured: true,
      isCheckingSession: false,
      adminProfile,
    }),
    { allowed: true, status: 'authorized' },
  );
});

test('adminAuthService refuses sign-in when auth provider is unconfigured (no fake login succeeds)', async () => {
  assert.equal(adminAuthService.isConfigured(), false);
  assert.equal(adminAuthService.getProviderStatus(), 'unconfigured');

  const sessionRes = await getCurrentAdminSession();
  assert.deepEqual(sessionRes, { session: null, adminProfile: null });

  await assert.rejects(
    () => signInAdminWithEmail('admin@trendingpicks.com', 'password123'),
    (err: Error) => err.message === AUTH_SETUP_REQUIRED_MESSAGE,
  );
});

test('App wraps /admin and /admin/dashboard with ProtectedAdminRoute, exposes /account, and avoids hardcoded credentials', () => {
  const appTsx = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const loginTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/AdminLoginPage.tsx'),
    'utf8',
  );
  const authServiceTs = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/adminAuthService.ts'),
    'utf8',
  );

  assert.match(appTsx, /ProtectedAdminRoute/);
  assert.match(appTsx, /path="\/admin"[\s\S]*?<ProtectedAdminRoute>/);
  assert.match(appTsx, /path="\/admin\/dashboard"[\s\S]*?<ProtectedAdminRoute>/);
  assert.match(appTsx, /path="\/account"[\s\S]*?<CustomerAccountPage/);

  for (const src of [loginTsx, authServiceTs]) {
    assert.doesNotMatch(src, /ADMIN_PASSCODE/);
    assert.doesNotMatch(src, /service_role/i);
  }
});
