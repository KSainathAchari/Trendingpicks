export const MIN_PASSWORD_LENGTH = 6;

export interface PasswordValidationFieldErrors {
  password?: string;
  confirmPassword?: string;
}

export interface PasswordPairValidationResult {
  valid: boolean;
  fieldErrors: PasswordValidationFieldErrors;
  summary?: string;
}

export interface PasswordResetCallbackParams {
  hasError: boolean;
  isExpiredOrUsed: boolean;
  hasRecoveryType: boolean;
  hasAuthExchangeParams: boolean;
  errorMessage: string | null;
}

/**
 * Resolves the production password-recovery redirect URL dynamically from the active
 * website origin (`window.location.origin/reset-password`) without ever hardcoding localhost.
 */
export function resolvePasswordResetRedirectUrl(
  customRedirectTo?: string,
  originOverride?: string,
): string | undefined {
  if (typeof customRedirectTo === 'string' && customRedirectTo.trim()) {
    try {
      const parsed = new URL(customRedirectTo.trim());
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

  const rawOrigin =
    typeof originOverride === 'string'
      ? originOverride.trim()
      : typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin.trim()
        : '';

  if (rawOrigin.startsWith('https://') || rawOrigin.startsWith('http://')) {
    return `${rawOrigin.replace(/\/+$/, '')}/reset-password`;
  }

  return undefined;
}

export function validateNewPasswordPair(
  password: string,
  confirmPassword: string,
): PasswordPairValidationResult {
  const fieldErrors: PasswordValidationFieldErrors = {};

  if (!password) {
    fieldErrors.password = 'New password is required.';
  } else if (password.length < MIN_PASSWORD_LENGTH) {
    fieldErrors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }

  if (!confirmPassword) {
    fieldErrors.confirmPassword = 'Confirm your new password.';
  } else if (password && password !== confirmPassword) {
    fieldErrors.confirmPassword = 'Passwords do not match.';
  }

  if (fieldErrors.password || fieldErrors.confirmPassword) {
    return {
      valid: false,
      fieldErrors,
      summary: fieldErrors.password ?? fieldErrors.confirmPassword,
    };
  }

  return {
    valid: true,
    fieldErrors: {},
  };
}

/**
 * Inspects query string and hash parameters on `/reset-password` for Supabase recovery
 * tokens, PKCE codes, or expired/invalid link errors.
 */
export function parsePasswordResetCallbackParams(
  search: string,
  hash: string,
): PasswordResetCallbackParams {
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

  const type =
    (hashParams.get('type') || searchParams.get('type') || '').trim().toLowerCase();
  const hasRecoveryType = type === 'recovery';

  const hasTokenOrCode = Boolean(
    searchParams.get('code') ||
      hashParams.get('access_token') ||
      hashParams.get('refresh_token') ||
      searchParams.get('token_hash'),
  );
  const hasAuthExchangeParams = hasRecoveryType || hasTokenOrCode;

  if (!errorName && !errorCode && !errorDescription) {
    return {
      hasError: false,
      isExpiredOrUsed: false,
      hasRecoveryType,
      hasAuthExchangeParams,
      errorMessage: null,
    };
  }

  const normalized = `${errorCode} ${errorName} ${errorDescription}`.toLowerCase();
  const isExpiredOrUsed =
    normalized.includes('expired') ||
    normalized.includes('otp_expired') ||
    normalized.includes('access_denied') ||
    normalized.includes('invalid') ||
    normalized.includes('already');

  return {
    hasError: true,
    isExpiredOrUsed,
    hasRecoveryType,
    hasAuthExchangeParams,
    errorMessage: isExpiredOrUsed
      ? 'This password reset link has expired, is invalid, or has already been used. Request a new reset link below.'
      : 'We could not verify your password reset link. Please request a new reset link below.',
  };
}
