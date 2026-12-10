import type { User } from '@supabase/supabase-js';
import type { AdminProfile } from '../types/catalog.ts';

const GENERIC_PLACEHOLDER_NAMES = new Set([
  'user',
  'customer',
  'admin',
  'website owner',
  'registered user',
  'signed-in user',
]);

function sanitizeRealDisplayName(
  candidate: unknown,
  authEmail: string | undefined,
): string | null {
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (GENERIC_PLACEHOLDER_NAMES.has(lower)) {
    return null;
  }

  const normalizedEmail = (authEmail ?? '').trim().toLowerCase();
  if (normalizedEmail && lower === normalizedEmail) {
    return null;
  }

  return trimmed;
}

/**
 * Resolves the signed-in customer's actual saved display name for the Welcome page.
 * Returns null if unauthenticated or if no real display name has been saved—never
 * invents a fallback name, exposes an email address, or reads another user's profile.
 */
export function resolveWelcomeDisplayName(options: {
  authUser: Pick<User, 'id' | 'email' | 'user_metadata'> | null;
  profileFullName?: string | null;
  adminProfile?: Pick<AdminProfile, 'userId' | 'fullName'> | null;
}): string | null {
  const { authUser, profileFullName, adminProfile } = options;
  if (!authUser?.id) return null;

  const candidates: Array<unknown> = [
    profileFullName,
    authUser.user_metadata?.full_name,
    authUser.user_metadata?.name,
    adminProfile && adminProfile.userId === authUser.id
      ? adminProfile.fullName
      : null,
  ];

  for (const candidate of candidates) {
    const clean = sanitizeRealDisplayName(candidate, authUser.email);
    if (clean) return clean;
  }

  return null;
}

export interface AuthConfirmationRedirectParams {
  hasError: boolean;
  hasAuthCallbackParams: boolean;
  errorMessage: string | null;
}

/**
 * Safely parses Supabase Auth confirmation redirect parameters from query string or hash
 * without exposing raw error query strings verbatim or allowing unverified redirects.
 */
export function parseAuthConfirmationRedirectParams(
  search: string,
  hash: string,
): AuthConfirmationRedirectParams {
  const cleanSearch = search.startsWith('?') ? search.slice(1) : search;
  const cleanHash = hash.startsWith('#') ? hash.slice(1) : hash;

  const searchParams = new URLSearchParams(cleanSearch);
  const hashParams = new URLSearchParams(cleanHash);

  const errorCode =
    hashParams.get('error_code') || searchParams.get('error_code') || '';
  const errorName = hashParams.get('error') || searchParams.get('error') || '';
  const errorDescription =
    hashParams.get('error_description') ||
    searchParams.get('error_description') ||
    '';

  const hasAuthCallbackParams = Boolean(
    searchParams.get('code') ||
      hashParams.get('access_token') ||
      hashParams.get('refresh_token') ||
      searchParams.get('type') === 'signup' ||
      hashParams.get('type') === 'signup',
  );

  if (!errorName && !errorCode && !errorDescription) {
    return {
      hasError: false,
      hasAuthCallbackParams,
      errorMessage: null,
    };
  }

  const normalized = `${errorCode} ${errorName} ${errorDescription}`.toLowerCase();
  if (normalized.includes('expired') || normalized.includes('otp_expired')) {
    return {
      hasError: true,
      hasAuthCallbackParams,
      errorMessage:
        'Your email confirmation link has expired or was already used. Please sign in or create an account to request a fresh confirmation email.',
    };
  }

  return {
    hasError: true,
    hasAuthCallbackParams,
    errorMessage:
      'We could not verify your email confirmation link. Please sign in or create an account to receive a new verification email.',
  };
}

