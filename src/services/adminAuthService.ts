import type { Session, User } from '@supabase/supabase-js';
import {
  clearDetectedPasswordRecovery,
  hasDetectedPasswordRecovery,
  isSupabaseConfigured,
  requireSupabaseClient,
  supabase,
} from '../lib/supabase.ts';
import type {
  AdminAccessRequest,
  AdminProfile,
  AdminRequestStatus,
  AdminRole,
  RegisteredUserProfile,
  UserRole,
} from '../types/catalog.ts';
import {
  hasAuthorizedAdminRole,
  validateAdminLoginInput,
  validatePasswordResetEmail,
} from '../utils/adminAuthValidation.ts';
import {
  resolvePasswordResetRedirectUrl,
  validateNewPasswordPair,
} from '../utils/passwordReset.ts';
import {
  formatSupabaseAuthError,
  isMissingColumnError,
  isMissingSupabaseSchemaError,
} from './supabaseErrors.ts';

export {
  clearDetectedPasswordRecovery,
  hasDetectedPasswordRecovery,
  resolvePasswordResetRedirectUrl,
};

export const UNAUTHORIZED_ADMIN_MESSAGE =
  'Your account is not authorized for administrator access. Only the Website Owner or Owner-approved Admin accounts can sign in here.';

export const AUTH_SETUP_REQUIRED_MESSAGE =
  'Authentication backend setup required. Connect your new Supabase project before signing in to the Admin Dashboard.';

export type AuthProviderStatus = 'unconfigured' | 'ready';

export interface SupabaseSchemaReadiness {
  ready: boolean;
  missingParts: string[];
}

export class UnauthorizedAdminError extends Error {
  authUserId: string;
  authEmail: string;
  missingSchemaParts: string[];

  constructor(
    message: string,
    details: {
      authUserId: string;
      authEmail: string;
      missingSchemaParts?: string[];
    },
  ) {
    super(message);
    this.name = 'UnauthorizedAdminError';
    this.authUserId = details.authUserId;
    this.authEmail = details.authEmail;
    this.missingSchemaParts = details.missingSchemaParts ?? [];
  }
}

export interface AdminAuthCredentials {
  email: string;
  password: string;
}

export interface AdminAuthServiceInterface {
  getProviderStatus: () => AuthProviderStatus;
  isConfigured: () => boolean;
  getCurrentSession: () => Promise<{
    session: Session | null;
    adminProfile: AdminProfile | null;
  }>;
  signInWithEmail: (credentials: AdminAuthCredentials) => Promise<AdminProfile>;
  registerAccount: (input: {
    fullName: string;
    email: string;
    password: string;
    emailRedirectTo?: string;
  }) => Promise<{ needsEmailConfirmation: boolean }>;
  requestPasswordReset: (email: string, redirectTo?: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  signOut: () => Promise<void>;
  onAuthStateChange: (callback: () => void) => () => void;
}

interface AdminUserRow {
  id: string;
  user_id: string;
  role: string;
  created_at?: string | null;
}

interface UserProfileRow {
  user_id: string;
  full_name?: string | null;
  email?: string | null;
  created_at?: string | null;
}

interface AdminRequestRow {
  id: string;
  user_id: string;
  requester_name?: string | null;
  requester_email?: string | null;
  request_note?: string | null;
  status: string;
  decision_note?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  notification_read?: boolean | null;
  created_at: string;
  updated_at?: string | null;
}

export function normalizeAdminRoleValue(rawRole: unknown): AdminRole | null {
  if (typeof rawRole !== 'string') return null;
  const normalized = rawRole.trim().toLowerCase();
  if (normalized === 'owner' || normalized === 'super_admin') return 'owner';
  if (normalized === 'admin') return 'admin';
  return null;
}

export function mapAdminRequestRow(row: AdminRequestRow): AdminAccessRequest {
  const statusNormalized =
    row.status === 'approved' || row.status === 'rejected' ? row.status : 'pending';
  return {
    id: String(row.id),
    userId: String(row.user_id),
    requesterName: (row.requester_name ?? '').trim() || 'Registered User',
    requesterEmail: (row.requester_email ?? '').trim(),
    requestNote: (row.request_note ?? '').trim(),
    status: statusNormalized as AdminRequestStatus,
    decisionNote: (row.decision_note ?? '').trim(),
    reviewedBy: row.reviewed_by ?? null,
    reviewedAt: row.reviewed_at ?? null,
    notificationRead: Boolean(row.notification_read),
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? row.created_at,
  };
}

export function getAuthProviderStatus(): AuthProviderStatus {
  return isSupabaseConfigured() ? 'ready' : 'unconfigured';
}

export async function checkSupabaseAdminSchemaStatus(
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<SupabaseSchemaReadiness> {
  if (!clientOverride && !isSupabaseConfigured()) {
    return { ready: false, missingParts: ['Supabase connection'] };
  }
  const client = clientOverride ?? requireSupabaseClient();
  const missingParts: string[] = [];

  try {
    const [
      adminUsersRes,
      userProfilesRes,
      productsGalleryRes,
      activityLogsRes,
      adminRequestsRes,
      customerWishlistsRes,
    ] = await Promise.all([
      client.from('admin_users').select('id').limit(1),
      client.from('user_profiles').select('user_id').limit(1),
      client
        .from('products')
        .select('id, image_urls, carousel_enabled, created_by')
        .limit(1),
      client.from('admin_activity_logs').select('id').limit(1),
      client.from('admin_requests').select('id').limit(1),
      client.from('customer_wishlists').select('id').limit(1),
    ]);

    if (adminUsersRes.error && isMissingSupabaseSchemaError(adminUsersRes.error)) {
      missingParts.push('001: public.admin_users');
    }
    if (userProfilesRes.error && isMissingSupabaseSchemaError(userProfilesRes.error)) {
      missingParts.push('002: public.user_profiles');
    }
    if (productsGalleryRes.error) {
      if (isMissingColumnError(productsGalleryRes.error, 'created_by')) {
        missingParts.push('006: products.created_by (per-Admin isolation)');
      } else if (isMissingColumnError(productsGalleryRes.error)) {
        missingParts.push('003: products.image_urls / carousel columns');
      } else if (isMissingSupabaseSchemaError(productsGalleryRes.error)) {
        missingParts.push('001: public.products');
      }
    }
    if (activityLogsRes.error && isMissingSupabaseSchemaError(activityLogsRes.error)) {
      missingParts.push('003: public.admin_activity_logs');
    }
    if (adminRequestsRes.error && isMissingSupabaseSchemaError(adminRequestsRes.error)) {
      missingParts.push('005: public.admin_requests');
    }
    if (
      customerWishlistsRes.error &&
      isMissingSupabaseSchemaError(customerWishlistsRes.error)
    ) {
      missingParts.push('008: public.customer_wishlists');
    }
  } catch {
    return { ready: true, missingParts: [] };
  }

  return {
    ready: missingParts.length === 0,
    missingParts,
  };
}

export async function verifyAdminAccountForUser(
  user: User,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<AdminProfile | null> {
  if (!clientOverride && !isSupabaseConfigured()) {
    return null;
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { data, error } = await client
    .from('admin_users')
    .select('id, user_id, role, created_at')
    .eq('user_id', user.id)
    .maybeSingle();

  if (error) {
    if (isMissingSupabaseSchemaError(error)) {
      throw new Error(
        'Database tables are not initialized yet on your new Supabase project. Run supabase/setup_complete.sql in Supabase SQL Editor, then authorize your Owner account.',
      );
    }
    throw new Error(error.message);
  }

  const row = data as AdminUserRow | null;
  const resolvedRole = normalizeAdminRoleValue(row?.role);
  if (!row || !resolvedRole) {
    return null;
  }

  const metaName =
    typeof user.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name.trim()
      : '';

  const profile: AdminProfile = {
    id: row.id,
    userId: row.user_id,
    email: user.email ?? '',
    fullName: metaName || user.email || (resolvedRole === 'owner' ? 'Website Owner' : 'Admin'),
    role: resolvedRole,
    createdAt: row.created_at ?? undefined,
  };

  return hasAuthorizedAdminRole(profile) ? profile : null;
}

export async function getCurrentAuthSession(): Promise<{
  session: Session | null;
  user: User | null;
  adminProfile: AdminProfile | null;
}> {
  if (!isSupabaseConfigured()) {
    return { session: null, user: null, adminProfile: null };
  }
  const client = requireSupabaseClient();
  const { data, error } = await client.auth.getSession();
  if (error) {
    throw new Error(formatSupabaseAuthError(error));
  }
  const session = data.session;
  if (!session?.user) {
    return { session: null, user: null, adminProfile: null };
  }
  const adminProfile = await verifyAdminAccountForUser(session.user);
  return { session, user: session.user, adminProfile };
}

export async function getCurrentAdminSession(): Promise<{
  session: Session | null;
  adminProfile: AdminProfile | null;
}> {
  const { session, adminProfile } = await getCurrentAuthSession();
  return { session, adminProfile };
}

function assertConfirmedAuthUser(user: User): boolean {
  const userRecord = user as User & { confirmed_at?: string | null };
  const hasExplicitConfirmationField =
    'email_confirmed_at' in userRecord || 'confirmed_at' in userRecord;
  return !(
    hasExplicitConfirmationField &&
    !userRecord.email_confirmed_at &&
    !userRecord.confirmed_at
  );
}

export function isAuthUserEmailConfirmed(
  user: (User & { confirmed_at?: string | null }) | null | undefined,
): boolean {
  if (!user) return false;
  return assertConfirmedAuthUser(user);
}

export function resolveEmailConfirmationRedirectUrl(
  customRedirectTo?: string,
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

  if (typeof window !== 'undefined' && window.location?.origin) {
    const origin = window.location.origin.trim();
    if (origin.startsWith('https://') || origin.startsWith('http://')) {
      return `${origin.replace(/\/+$/, '')}/welcome`;
    }
  }
  return undefined;
}

export async function signInAdminWithEmail(
  email: string,
  password: string,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<AdminProfile> {
  const validation = validateAdminLoginInput(email, password);
  if (!validation.valid) {
    throw new Error(
      validation.summary ?? 'Enter both your email address and password.',
    );
  }

  if (!clientOverride && !isSupabaseConfigured()) {
    throw new Error(AUTH_SETUP_REQUIRED_MESSAGE);
  }

  const client = clientOverride ?? requireSupabaseClient();
  const { data, error } = await client.auth.signInWithPassword({
    email: validation.email,
    password,
  });

  if (error) {
    throw new Error(formatSupabaseAuthError(error));
  }
  if (!data.user || !data.session) {
    throw new Error('Authentication succeeded without a valid session.');
  }

  if (!assertConfirmedAuthUser(data.user)) {
    await client.auth.signOut().catch(() => undefined);
    throw new Error(
      'Your email address has not been confirmed yet. Please check your inbox for the verification link.',
    );
  }

  let profile: AdminProfile | null = null;
  try {
    profile = await verifyAdminAccountForUser(data.user, client);
  } catch (err) {
    await client.auth.signOut().catch(() => undefined);
    throw err;
  }

  if (!profile) {
    const schemaReadiness = await checkSupabaseAdminSchemaStatus(client).catch(
      () => ({ ready: true, missingParts: [] }),
    );
    await client.auth.signOut().catch(() => undefined);
    throw new UnauthorizedAdminError(UNAUTHORIZED_ADMIN_MESSAGE, {
      authUserId: data.user.id,
      authEmail: data.user.email ?? validation.email,
      missingSchemaParts: schemaReadiness.missingParts,
    });
  }
  return profile;
}

/** Signs in any verified Supabase Auth user for the User Account & Admin Request portal without signing out normal users. */
export async function signInUserAccount(
  email: string,
  password: string,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<{ user: User; adminProfile: AdminProfile | null }> {
  const validation = validateAdminLoginInput(email, password);
  if (!validation.valid) {
    throw new Error(
      validation.summary ?? 'Enter both your email address and password.',
    );
  }

  if (!clientOverride && !isSupabaseConfigured()) {
    throw new Error(AUTH_SETUP_REQUIRED_MESSAGE);
  }

  const client = clientOverride ?? requireSupabaseClient();
  const { data, error } = await client.auth.signInWithPassword({
    email: validation.email,
    password,
  });

  if (error) {
    throw new Error(formatSupabaseAuthError(error));
  }
  if (!data.user || !data.session) {
    throw new Error('Authentication succeeded without a valid session.');
  }

  if (!assertConfirmedAuthUser(data.user)) {
    await client.auth.signOut().catch(() => undefined);
    throw new Error(
      'Your email address has not been confirmed yet. Please check your inbox for the verification link.',
    );
  }

  const adminProfile = await verifyAdminAccountForUser(data.user, client).catch(
    () => null,
  );
  return { user: data.user, adminProfile };
}

export async function registerUserAccount(
  input: {
    fullName: string;
    email: string;
    password: string;
    emailRedirectTo?: string;
  },
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<{ needsEmailConfirmation: boolean }> {
  if (!clientOverride && !isSupabaseConfigured()) {
    throw new Error(AUTH_SETUP_REQUIRED_MESSAGE);
  }

  const client = clientOverride ?? requireSupabaseClient();
  const emailRedirectTo = resolveEmailConfirmationRedirectUrl(
    input.emailRedirectTo,
  );
  const { data, error } = await client.auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: {
      ...(emailRedirectTo ? { emailRedirectTo } : {}),
      data: {
        full_name: input.fullName.trim(),
      },
    },
  });

  if (error) {
    throw new Error(formatSupabaseAuthError(error));
  }

  // Newly registered users always start with the User role and never become Admins automatically.
  return {
    needsEmailConfirmation: !data.session,
  };
}

export async function requestPasswordResetEmail(
  email: string,
  redirectTo?: string,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<void> {
  const validation = validatePasswordResetEmail(email);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Enter a valid email address.');
  }

  if (!clientOverride && !isSupabaseConfigured()) {
    throw new Error(AUTH_SETUP_REQUIRED_MESSAGE);
  }

  const client = clientOverride ?? requireSupabaseClient();
  const resolvedRedirectTo = resolvePasswordResetRedirectUrl(redirectTo);
  const { error } = await client.auth.resetPasswordForEmail(
    validation.email,
    resolvedRedirectTo ? { redirectTo: resolvedRedirectTo } : undefined,
  );
  if (error) {
    throw new Error(formatSupabaseAuthError(error));
  }
}

export async function updateAuthenticatedPassword(
  newPassword: string,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<void> {
  const validation = validateNewPasswordPair(newPassword, newPassword);
  if (!validation.valid) {
    throw new Error(
      validation.summary ?? 'Password must be at least 6 characters.',
    );
  }

  if (!clientOverride && !isSupabaseConfigured()) {
    throw new Error(AUTH_SETUP_REQUIRED_MESSAGE);
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { error } = await client.auth.updateUser({
    password: newPassword,
  });
  if (error) {
    throw new Error(formatSupabaseAuthError(error));
  }
  clearDetectedPasswordRecovery();
}

export async function signOutAdminSession(): Promise<void> {
  if (!isSupabaseConfigured()) {
    return;
  }
  const client = requireSupabaseClient();
  const { error } = await client.auth.signOut();
  if (error) {
    throw new Error(formatSupabaseAuthError(error));
  }
}

export const adminAuthService: AdminAuthServiceInterface = {
  getProviderStatus: getAuthProviderStatus,
  isConfigured: isSupabaseConfigured,
  getCurrentSession: getCurrentAdminSession,
  signInWithEmail: ({ email, password }) => signInAdminWithEmail(email, password),
  registerAccount: registerUserAccount,
  requestPasswordReset: requestPasswordResetEmail,
  updatePassword: updateAuthenticatedPassword,
  signOut: signOutAdminSession,
  onAuthStateChange: (callback) => onAdminAuthStateChange(callback),
};

export function onAdminAuthStateChange(
  callback: (event: string) => void,
  onRecovery?: () => void,
): () => void {
  if (!supabase) {
    return () => {};
  }
  const { data } = supabase.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY' && onRecovery) {
      onRecovery();
    }
    callback(event);
  });
  return () => {
    data.subscription.unsubscribe();
  };
}

export async function fetchTeamDirectory(
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<RegisteredUserProfile[]> {
  const client = clientOverride ?? requireSupabaseClient();
  const [profilesRes, adminsRes] = await Promise.all([
    client
      .from('user_profiles')
      .select('user_id, full_name, email, created_at')
      .order('created_at', { ascending: false }),
    client.from('admin_users').select('id, user_id, role, created_at'),
  ]);

  if (profilesRes.error) {
    throw new Error(profilesRes.error.message);
  }
  if (adminsRes.error) {
    throw new Error(adminsRes.error.message);
  }

  const adminRoleByUserId = new Map<string, AdminRole>();
  for (const row of (adminsRes.data ?? []) as AdminUserRow[]) {
    const resolved = normalizeAdminRoleValue(row.role);
    if (resolved) {
      adminRoleByUserId.set(row.user_id, resolved);
    }
  }

  const mapped = ((profilesRes.data ?? []) as UserProfileRow[]).map((profile) => {
    const role: UserRole = adminRoleByUserId.get(profile.user_id) ?? 'user';
    return {
      userId: profile.user_id,
      fullName: (profile.full_name ?? '').trim() || 'Customer Account',
      email: profile.email ?? '',
      role,
      createdAt: (profile.created_at ?? '').slice(0, 10),
    };
  });

  const priority: Record<UserRole, number> = { owner: 0, admin: 1, user: 2 };
  return mapped.sort((a, b) => priority[a.role] - priority[b.role]);
}

export async function submitAdminAccessRequest(
  requestNote: string,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<string> {
  if (!clientOverride && !isSupabaseConfigured()) {
    throw new Error(AUTH_SETUP_REQUIRED_MESSAGE);
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { data, error } = await client.rpc('submit_admin_request', {
    p_request_note: requestNote.trim(),
  });
  if (error) {
    throw new Error(error.message);
  }
  return String(data);
}

export async function fetchMyAdminRequests(
  userId: string,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<AdminAccessRequest[]> {
  if (!clientOverride && !isSupabaseConfigured()) {
    return [];
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { data, error } = await client
    .from('admin_requests')
    .select(
      'id, user_id, requester_name, requester_email, request_note, status, decision_note, reviewed_by, reviewed_at, notification_read, created_at, updated_at',
    )
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingSupabaseSchemaError(error)) {
      return [];
    }
    throw new Error(error.message);
  }

  return ((data ?? []) as AdminRequestRow[]).map(mapAdminRequestRow);
}

export async function markAdminRequestNotificationRead(
  requestId: string,
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<void> {
  if (!clientOverride && !isSupabaseConfigured()) {
    return;
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { error } = await client.rpc('mark_admin_request_notification_read', {
    p_request_id: requestId,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function fetchAllAdminRequestsForOwner(
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<AdminAccessRequest[]> {
  if (!clientOverride && !isSupabaseConfigured()) {
    return [];
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { data, error } = await client
    .from('admin_requests')
    .select(
      'id, user_id, requester_name, requester_email, request_note, status, decision_note, reviewed_by, reviewed_at, notification_read, created_at, updated_at',
    )
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as AdminRequestRow[]).map(mapAdminRequestRow);
}

export async function approveAdminRequestAsOwner(
  requestId: string,
  decisionNote = '',
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<void> {
  if (!clientOverride && !isSupabaseConfigured()) {
    throw new Error(AUTH_SETUP_REQUIRED_MESSAGE);
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { error } = await client.rpc('approve_admin_request', {
    p_request_id: requestId,
    p_decision_note: decisionNote.trim(),
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function rejectAdminRequestAsOwner(
  requestId: string,
  decisionNote = '',
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<void> {
  if (!clientOverride && !isSupabaseConfigured()) {
    throw new Error(AUTH_SETUP_REQUIRED_MESSAGE);
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { error } = await client.rpc('reject_admin_request', {
    p_request_id: requestId,
    p_decision_note: decisionNote.trim(),
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function promoteUserToAdminAsOwner(
  targetUserId: string,
  note = '',
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<void> {
  if (!clientOverride && !isSupabaseConfigured()) {
    throw new Error(AUTH_SETUP_REQUIRED_MESSAGE);
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { error } = await client.rpc('promote_user_to_admin', {
    p_target_user_id: targetUserId,
    p_note: note.trim(),
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function revokeAdminAccessAsOwner(
  targetUserId: string,
  note = '',
  clientOverride?: ReturnType<typeof requireSupabaseClient>,
): Promise<void> {
  if (!clientOverride && !isSupabaseConfigured()) {
    throw new Error(AUTH_SETUP_REQUIRED_MESSAGE);
  }
  const client = clientOverride ?? requireSupabaseClient();
  const { error } = await client.rpc('revoke_admin_access', {
    p_target_user_id: targetUserId,
    p_note: note.trim(),
  });
  if (error) {
    throw new Error(error.message);
  }
}
