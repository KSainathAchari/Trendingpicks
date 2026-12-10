import type { AdminRole, UserRole } from '../types/catalog.ts';

/**
 * Formats a database role ('owner' | 'admin' | 'user') for Dashboard and Account UI.
 * Database role remains 'owner' in PostgreSQL, while the UI displays it as 'SUPER ADMIN'.
 */
export function formatDashboardRoleLabel(role: UserRole | AdminRole): string {
  if (role === 'owner') return 'SUPER ADMIN';
  if (role === 'admin') return 'Admin';
  return 'User';
}

export function formatWorkspaceOwnerSuffix(role: UserRole | AdminRole): string {
  return role === 'owner' ? 'SUPER ADMIN' : 'Admin';
}
