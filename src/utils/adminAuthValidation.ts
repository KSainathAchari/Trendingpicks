import type { AdminProfile } from '../types/catalog.ts';

export interface LoginFieldErrors {
  email?: string;
  password?: string;
}

export interface LoginValidationResult {
  valid: boolean;
  email: string;
  fieldErrors: LoginFieldErrors;
  summary?: string;
}

export type AdminAccessStatus =
  | 'loading'
  | 'setup_required'
  | 'unauthenticated'
  | 'authorized';

export interface AdminAccessCheckResult {
  allowed: boolean;
  status: AdminAccessStatus;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateAdminLoginInput(
  rawEmail: string,
  rawPassword: string,
): LoginValidationResult {
  const email = rawEmail.trim();
  const fieldErrors: LoginFieldErrors = {};

  if (!email) {
    fieldErrors.email = 'Email address is required.';
  } else if (!EMAIL_PATTERN.test(email)) {
    fieldErrors.email = 'Enter a valid email address.';
  }

  if (!rawPassword) {
    fieldErrors.password = 'Password is required.';
  }

  if (fieldErrors.email || fieldErrors.password) {
    const summary =
      fieldErrors.email && fieldErrors.password
        ? 'Please enter both your email address and password.'
        : (fieldErrors.email ?? fieldErrors.password);
    return {
      valid: false,
      email,
      fieldErrors,
      summary,
    };
  }

  return {
    valid: true,
    email,
    fieldErrors: {},
  };
}

export function validatePasswordResetEmail(rawEmail: string): {
  valid: boolean;
  email: string;
  error?: string;
} {
  const email = rawEmail.trim();
  if (!email) {
    return {
      valid: false,
      email,
      error: 'Enter the administrator email address for your account.',
    };
  }
  if (!EMAIL_PATTERN.test(email)) {
    return {
      valid: false,
      email,
      error: 'Enter a valid email address.',
    };
  }
  return { valid: true, email };
}

export function hasAuthorizedAdminRole(
  profile: AdminProfile | null | undefined,
): boolean {
  if (!profile) return false;
  return profile.role === 'owner' || profile.role === 'admin';
}

export function isOwnerProfile(
  profile: AdminProfile | null | undefined,
): boolean {
  return profile?.role === 'owner';
}

export function canAccessAdminDashboard(params: {
  providerConfigured: boolean;
  isCheckingSession: boolean;
  adminProfile: AdminProfile | null;
}): AdminAccessCheckResult {
  if (!params.providerConfigured) {
    return { allowed: false, status: 'setup_required' };
  }
  if (params.isCheckingSession) {
    return { allowed: false, status: 'loading' };
  }
  if (!hasAuthorizedAdminRole(params.adminProfile)) {
    return { allowed: false, status: 'unauthenticated' };
  }
  return { allowed: true, status: 'authorized' };
}
