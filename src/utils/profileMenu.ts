import type { User } from '@supabase/supabase-js';
import type { AdminAccessRequest, AdminProfile } from '../types/catalog.ts';

export function resolveUserDisplayName(
  authUser: Pick<User, 'email' | 'user_metadata'> | null,
  adminProfile: Pick<AdminProfile, 'fullName' | 'role'> | null,
): string {
  if (!authUser) return 'User';

  const metaFullName =
    typeof authUser.user_metadata?.full_name === 'string'
      ? authUser.user_metadata.full_name.trim()
      : '';
  if (metaFullName) return metaFullName;

  const metaName =
    typeof authUser.user_metadata?.name === 'string'
      ? authUser.user_metadata.name.trim()
      : '';
  if (metaName) return metaName;

  const adminName = adminProfile?.fullName?.trim() ?? '';
  if (adminName) return adminName;

  const email = authUser.email?.trim() ?? '';
  if (email) {
    const localPart = email.split('@')[0]?.trim();
    return localPart || email;
  }

  return 'User';
}

export function getLatestAdminRequest(
  requests: AdminAccessRequest[],
): AdminAccessRequest | null {
  if (!Array.isArray(requests) || requests.length === 0) {
    return null;
  }
  const sorted = [...requests].sort((a, b) =>
    (b.createdAt || '').localeCompare(a.createdAt || ''),
  );
  return sorted[0] ?? null;
}
