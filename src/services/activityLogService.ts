import type { SupabaseClient } from '@supabase/supabase-js';
import { isSupabaseConfigured, requireSupabaseClient } from '../lib/supabase.ts';
import type { AdminActivityEntry, AdminRole } from '../types/catalog.ts';

interface ActivityLogRow {
  id: string;
  actor_user_id?: string | null;
  actor_name?: string | null;
  actor_email?: string | null;
  actor_role: string;
  action: string;
  target_type: string;
  target_id?: string | null;
  target_name?: string | null;
  details?: string | null;
  created_at: string;
}

const VALID_TARGET_TYPES = new Set<AdminActivityEntry['targetType']>([
  'product',
  'category',
  'carousel',
  'affiliate',
  'admin',
]);

export function mapActivityLogRow(row: ActivityLogRow): AdminActivityEntry {
  const normalizedRole =
    typeof row.actor_role === 'string' ? row.actor_role.trim().toLowerCase() : '';
  const role: AdminRole =
    normalizedRole === 'owner' || normalizedRole === 'super_admin'
      ? 'owner'
      : 'admin';
  const targetType = VALID_TARGET_TYPES.has(
    row.target_type as AdminActivityEntry['targetType'],
  )
    ? (row.target_type as AdminActivityEntry['targetType'])
    : 'product';

  return {
    id: String(row.id),
    actorUserId: row.actor_user_id ?? undefined,
    actorName: (row.actor_name ?? '').trim() || (role === 'owner' ? 'Website Owner' : 'Administrator'),
    actorEmail: (row.actor_email ?? '').trim(),
    actorRole: role,
    action: row.action,
    targetType,
    targetId: row.target_id ?? undefined,
    targetName: (row.target_name ?? '').trim(),
    details: (row.details ?? '').trim() || undefined,
    timestamp: row.created_at,
  };
}

export async function fetchAdminActivityLogs(
  limit = 60,
  clientOverride?: SupabaseClient,
): Promise<AdminActivityEntry[]> {
  if (!clientOverride && !isSupabaseConfigured()) {
    return [];
  }
  const client = clientOverride ?? requireSupabaseClient();
  const safeLimit = Math.min(Math.max(1, Math.round(limit)), 200);

  const { data, error } = await client
    .from('admin_activity_logs')
    .select(
      'id, actor_user_id, actor_name, actor_email, actor_role, action, target_type, target_id, target_name, details, created_at',
    )
    .order('created_at', { ascending: false })
    .limit(safeLimit);

  if (error) {
    throw new Error(
      `Failed to load activity history from public.admin_activity_logs: ${error.message}`,
    );
  }

  return ((data ?? []) as ActivityLogRow[]).map(mapActivityLogRow);
}

export async function insertAdminActivityLog(
  input: {
    action: string;
    targetType: AdminActivityEntry['targetType'];
    targetId?: string;
    targetName: string;
    details?: string;
    actorName?: string;
    actorEmail?: string;
    actorRole?: AdminRole;
  },
  clientOverride?: SupabaseClient,
): Promise<AdminActivityEntry | null> {
  if (!clientOverride && !isSupabaseConfigured()) {
    return null;
  }

  const client = clientOverride ?? requireSupabaseClient();
  const { data, error } = await client
    .from('admin_activity_logs')
    .insert({
      actor_name: (input.actorName ?? '').trim(),
      actor_email: (input.actorEmail ?? '').trim(),
      actor_role: input.actorRole ?? 'admin',
      action: input.action.trim(),
      target_type: input.targetType,
      target_id: input.targetId ?? null,
      target_name: input.targetName.trim(),
      details: (input.details ?? '').trim(),
    })
    .select(
      'id, actor_user_id, actor_name, actor_email, actor_role, action, target_type, target_id, target_name, details, created_at',
    )
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return mapActivityLogRow(data as ActivityLogRow);
}
