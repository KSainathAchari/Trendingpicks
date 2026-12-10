import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  requestPasswordResetEmail,
  updateAuthenticatedPassword,
} from '../services/adminAuthService.ts';
import { formatSupabaseAuthError } from '../services/supabaseErrors.ts';
import {
  parsePasswordResetCallbackParams,
  resolvePasswordResetRedirectUrl,
  validateNewPasswordPair,
} from './passwordReset.ts';

test('resolvePasswordResetRedirectUrl uses production origin + /reset-password and never hardcodes localhost', () => {
  assert.equal(
    resolvePasswordResetRedirectUrl(undefined, 'https://trendingpicks.in'),
    'https://trendingpicks.in/reset-password',
  );
  assert.equal(
    resolvePasswordResetRedirectUrl(
      undefined,
      'https://trending-picks.netlify.app/',
    ),
    'https://trending-picks.netlify.app/reset-password',
  );
  assert.equal(resolvePasswordResetRedirectUrl('javascript:alert(1)'), undefined);
  assert.equal(resolvePasswordResetRedirectUrl(undefined, ''), undefined);
});

test('validateNewPasswordPair validates required fields, min length, and matching confirmation', () => {
  const empty = validateNewPasswordPair('', '');
  assert.equal(empty.valid, false);
  assert.equal(empty.fieldErrors.password, 'New password is required.');

  const short = validateNewPasswordPair('12345', '12345');
  assert.equal(short.valid, false);
  assert.match(short.fieldErrors.password ?? '', /at least 6 characters/i);

  const mismatch = validateNewPasswordPair('StrongPass123', 'Different123');
  assert.equal(mismatch.valid, false);
  assert.equal(mismatch.fieldErrors.confirmPassword, 'Passwords do not match.');

  const ok = validateNewPasswordPair('StrongPass123', 'StrongPass123');
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.fieldErrors, {});
});

test('parsePasswordResetCallbackParams distinguishes active recovery callbacks from expired/invalid links', () => {
  const hashRecovery = parsePasswordResetCallbackParams(
    '',
    '#access_token=tok&refresh_token=ref&type=recovery',
  );
  assert.equal(hashRecovery.hasError, false);
  assert.equal(hashRecovery.hasRecoveryType, true);
  assert.equal(hashRecovery.hasAuthExchangeParams, true);

  const pkceRecovery = parsePasswordResetCallbackParams('?code=pkce-123', '');
  assert.equal(pkceRecovery.hasError, false);
  assert.equal(pkceRecovery.hasAuthExchangeParams, true);

  const expiredLink = parsePasswordResetCallbackParams(
    '',
    '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
  );
  assert.equal(expiredLink.hasError, true);
  assert.equal(expiredLink.isExpiredOrUsed, true);
  assert.match(expiredLink.errorMessage ?? '', /expired.*already been used/i);

  const directVisit = parsePasswordResetCallbackParams('', '');
  assert.equal(directVisit.hasError, false);
  assert.equal(directVisit.hasAuthExchangeParams, false);
});

test('requestPasswordResetEmail sends recovery redirectTo targeting /reset-password and updateAuthenticatedPassword calls auth.updateUser', async () => {
  let sentEmail = '';
  let sentOptions: { redirectTo?: string } | undefined;
  let updatedPayload: { password?: string } | undefined;

  const mockClient = {
    auth: {
      resetPasswordForEmail: async (
        email: string,
        options?: { redirectTo?: string },
      ) => {
        sentEmail = email;
        sentOptions = options;
        return { data: {}, error: null };
      },
      updateUser: async (attrs: { password?: string }) => {
        updatedPayload = attrs;
        return { data: { user: { id: 'u-1' } }, error: null };
      },
    },
  } as unknown as Parameters<typeof requestPasswordResetEmail>[2];

  await requestPasswordResetEmail(
    ' customer@trendingpicks.com ',
    'https://trendingpicks.in/reset-password',
    mockClient,
  );
  assert.equal(sentEmail, 'customer@trendingpicks.com');
  assert.equal(
    sentOptions?.redirectTo,
    'https://trendingpicks.in/reset-password',
  );

  await assert.rejects(
    () => updateAuthenticatedPassword('123', mockClient),
    /at least 6 characters/i,
  );

  await updateAuthenticatedPassword('NewSecurePass!99', mockClient);
  assert.equal(updatedPayload?.password, 'NewSecurePass!99');

  assert.match(
    formatSupabaseAuthError({ message: 'Auth session missing!' }),
    /expired|missing/i,
  );
  assert.match(
    formatSupabaseAuthError({ message: 'New password should be different from the old password.' }),
    /different from your current password/i,
  );
});

test('App, ResetPasswordPage, AdminLoginPage, and CustomerAccountPage wire /reset-password without hardcoded localhost redirects', () => {
  const appTsx = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const resetTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/ResetPasswordPage.tsx'),
    'utf8',
  );
  const adminLoginTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/AdminLoginPage.tsx'),
    'utf8',
  );
  const accountTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/CustomerAccountPage.tsx'),
    'utf8',
  );

  assert.match(appTsx, /path="\/reset-password"/);
  assert.match(appTsx, /PasswordRecoveryRedirector/);
  assert.match(resetTsx, /PASSWORD_RECOVERY/);
  assert.match(resetTsx, /adminAuthService\.updatePassword/);
  assert.match(resetTsx, /resolvePasswordResetRedirectUrl/);
  assert.match(adminLoginTsx, /resolvePasswordResetRedirectUrl/);
  assert.match(accountTsx, /resolvePasswordResetRedirectUrl/);
  assert.match(accountTsx, /Forgot Password\?/);

  for (const src of [appTsx, resetTsx, adminLoginTsx, accountTsx]) {
    assert.doesNotMatch(src, /http:\/\/localhost|https:\/\/localhost/i);
  }
});
