import {
  Activity,
  CheckCircle2,
  Crown,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchTeamDirectory } from '../../services/adminAuthService';
import { fetchOwnerCustomerSummaries } from '../../services/customerService';
import type {
  AdminActivityEntry,
  AdminProfile,
  AdminRole,
  DataMode,
  DemoAdminAccount,
  OwnerCustomerSummary,
  RegisteredUserProfile,
} from '../../types/catalog';
import { formatDashboardRoleLabel } from '../../utils/roleDisplay';
import { Button } from '../Button';

interface AdminUsersSectionProps {
  dataMode: DataMode;
  currentAdmin: AdminProfile | null;
  effectiveRole: AdminRole;
  isOwner: boolean;
  demoAdminUsers: DemoAdminAccount[];
  activityLog: AdminActivityEntry[];
  ownerWorkspaceAdmins?: RegisteredUserProfile[];
  ownerSelectedAdminId?: string;
  onRefreshActivityLogs: () => Promise<void>;
  onRecordAdminActivity: (entry: {
    action: string;
    targetType: AdminActivityEntry['targetType'];
    targetId?: string;
    targetName: string;
    details?: string;
  }) => Promise<void>;
  onPromoteUserToAdmin: (userId: string, note?: string) => Promise<void>;
  onRevokeAdminAccess: (userId: string, note?: string) => Promise<void>;
  onUpdateDemoAdminRole: (
    adminId: string,
    nextRole: AdminRole,
  ) => { ok: boolean; reason?: string };
  onNotify: (msg: { type: 'success' | 'error'; text: string }) => void;
}

type ActivityFilter = 'all' | AdminActivityEntry['targetType'];
type DirectoryRoleTab = 'all' | 'workspaces' | 'customers';

function formatTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminUsersSection({
  dataMode,
  currentAdmin,
  effectiveRole,
  isOwner,
  demoAdminUsers,
  activityLog,
  ownerWorkspaceAdmins = [],
  ownerSelectedAdminId = 'all',
  onRefreshActivityLogs,
  onPromoteUserToAdmin,
  onRevokeAdminAccess,
  onNotify,
}: AdminUsersSectionProps) {
  const isAuthorizedAdmin =
    effectiveRole === 'owner' || effectiveRole === 'admin';
  const isSupabaseLive = dataMode === 'supabase' && Boolean(currentAdmin);

  const [teamDirectory, setTeamDirectory] = useState<RegisteredUserProfile[]>([]);
  const [customerSummaries, setCustomerSummaries] = useState<
    Record<string, OwnerCustomerSummary>
  >({});
  const [directoryTab, setDirectoryTab] = useState<DirectoryRoleTab>('all');
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [mutatingUserId, setMutatingUserId] = useState<string | null>(null);

  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');
  const [activityActorFilter, setActivityActorFilter] = useState<string>('all');
  const [activitySearch, setActivitySearch] = useState('');
  const [refreshingLogs, setRefreshingLogs] = useState(false);

  const loadDirectory = useCallback(async () => {
    if (!isSupabaseLive || !isOwner || !isAuthorizedAdmin) return;
    setLoadingDirectory(true);
    setDirectoryError(null);
    try {
      const [rows, summaries] = await Promise.all([
        fetchTeamDirectory(),
        fetchOwnerCustomerSummaries().catch(() => ({})),
      ]);
      setTeamDirectory(rows);
      setCustomerSummaries(summaries);
    } catch (err) {
      setDirectoryError(
        err instanceof Error ? err.message : 'Unable to load registered accounts.',
      );
    } finally {
      setLoadingDirectory(false);
    }
  }, [isAuthorizedAdmin, isOwner, isSupabaseLive]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const directoryCounts = useMemo(
    () => ({
      all: teamDirectory.length,
      workspaces: teamDirectory.filter((u) => u.role === 'owner' || u.role === 'admin').length,
      customers: teamDirectory.filter((u) => u.role === 'user').length,
    }),
    [teamDirectory],
  );

  const filteredDirectory = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return teamDirectory.filter((u) => {
      if (directoryTab === 'workspaces' && u.role === 'user') return false;
      if (directoryTab === 'customers' && u.role !== 'user') return false;
      if (!q) return true;
      return `${u.fullName} ${u.email} ${u.role} ${formatDashboardRoleLabel(u.role)}`
        .toLowerCase()
        .includes(q);
    });
  }, [directoryTab, teamDirectory, userSearch]);

  const filteredActivity = useMemo(() => {
    const q = activitySearch.trim().toLowerCase();
    return activityLog.filter((item) => {
      if (activityFilter !== 'all' && item.targetType !== activityFilter) {
        return false;
      }
      if (
        isOwner &&
        ownerSelectedAdminId === 'all' &&
        activityActorFilter !== 'all' &&
        item.actorUserId !== activityActorFilter
      ) {
        return false;
      }
      if (!q) return true;
      return `${item.actorName} ${item.actorEmail} ${item.action} ${item.targetName} ${item.details ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [
    activityActorFilter,
    activityFilter,
    activityLog,
    activitySearch,
    isOwner,
    ownerSelectedAdminId,
  ]);

  const handleRefreshLogs = async () => {
    setRefreshingLogs(true);
    try {
      await onRefreshActivityLogs();
    } finally {
      setRefreshingLogs(false);
    }
  };

  const handlePromote = async (user: RegisteredUserProfile) => {
    if (!isOwner) return;
    setMutatingUserId(user.userId);
    try {
      await onPromoteUserToAdmin(user.userId);
      await loadDirectory();
      onNotify({
        type: 'success',
        text: `Promoted ${user.fullName} (${user.email}) to Admin.`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to promote user to Admin.',
      });
    } finally {
      setMutatingUserId(null);
    }
  };

  const handleRevoke = async (user: RegisteredUserProfile) => {
    if (!isOwner) return;
    setMutatingUserId(user.userId);
    try {
      await onRevokeAdminAccess(user.userId);
      await loadDirectory();
      onNotify({
        type: 'success',
        text: `Revoked Admin access for ${user.fullName} (${user.email}).`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to revoke Admin access.',
      });
    } finally {
      setMutatingUserId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Three-Role Governance Summary Banner */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-[#171A2C] text-[#F4A62A] shrink-0">
            {isOwner ? (
              <Crown className="w-5 h-5" aria-hidden="true" />
            ) : (
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            )}
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-[#171A2C]">
                {isOwner
                  ? 'Website Owner (SUPER ADMIN) Governance Active'
                  : 'Owner-Approved Admin Access'}
              </h2>
              <span
                data-testid="users-governance-role-badge"
                className="px-2 py-0.5 rounded text-[11px] font-bold uppercase bg-[#FFF5E4] text-[#9A5B00]"
              >
                {formatDashboardRoleLabel(effectiveRole)}
              </span>
            </div>
            <p className="text-xs text-[#4B5563] mt-1 leading-relaxed">
              {isOwner
                ? 'Your permanent Website Owner role is displayed as SUPER ADMIN and protected at the database level. Only you can promote registered Users to Admin, revoke Admin access, inspect Customer profiles, or approve requests.'
                : 'You hold approved Admin permissions inside your isolated workspace for your own catalog, categories, affiliate links, and analytics. Promoting Users, viewing other Customers, and approving requests are restricted strictly to SUPER ADMIN.'}
            </p>
          </div>
        </div>
      </div>

      {/* Registered Accounts Directory */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex flex-col gap-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-[#171A2C] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#D98207]" aria-hidden="true" />
                Admin Workspaces &amp; Customer Profiles (SUPER ADMIN, Admin &amp; User)
              </h3>
              <p className="text-xs text-[#6B7280] mt-0.5">
                All new sign-ups receive <span className="font-semibold">User</span> access
                only. Only SUPER ADMIN can grant or revoke Admin privileges or inspect Customer profiles.
              </p>
            </div>

            {(!isSupabaseLive || isOwner) && (
              <div className="flex items-center gap-2">
                <div className="relative flex-1 sm:w-56">
                  <Search
                    className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search name or email..."
                    aria-label="Search registered accounts"
                    className="w-full h-9 pl-8 pr-3 text-xs bg-[#F3F4F6] border border-gray-200 rounded-lg focus:bg-white focus:outline-none focus:border-[#171A2C]"
                  />
                </div>
                {isSupabaseLive && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void loadDirectory()}
                    disabled={loadingDirectory}
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${loadingDirectory ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    Refresh
                  </Button>
                )}
              </div>
            )}
          </div>

          {isSupabaseLive && isOwner && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All Accounts (${directoryCounts.all})` },
                  {
                    id: 'workspaces',
                    label: `Admin Workspaces (${directoryCounts.workspaces})`,
                  },
                  {
                    id: 'customers',
                    label: `Customer Profiles (${directoryCounts.customers})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`directory-tab-${tab.id}`}
                  onClick={() => setDirectoryTab(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    directoryTab === tab.id
                      ? 'bg-[#171A2C] text-white'
                      : 'bg-[#F3F4F6] text-[#4B5563] hover:text-[#171A2C]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {directoryError && (
          <div
            role="alert"
            className="m-4 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-800 flex items-center gap-2"
          >
            <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{directoryError}</span>
          </div>
        )}

        {isSupabaseLive ? (
          !isOwner ? (
            <div
              data-testid="admin-self-profile-card"
              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold text-[#171A2C]">
                    {currentAdmin?.fullName || 'Approved Admin'}
                  </p>
                  <span className="px-2 py-0.5 rounded bg-[#171A2C] text-white text-[10px] font-bold">
                    You
                  </span>
                  <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-[#FFF5E4] text-[#9A5B00]">
                    Admin
                  </span>
                </div>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  {currentAdmin?.email} · Private Isolated Workspace
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4B5563] shrink-0">
                <Lock className="w-3.5 h-3.5 text-[#6B7280]" aria-hidden="true" />
                Full directory is Owner-only
              </span>
            </div>
          ) : filteredDirectory.length === 0 ? (
            <div className="p-8 text-center text-xs sm:text-sm text-[#4B5563]">
              {loadingDirectory
                ? 'Loading registered accounts from Supabase...'
                : 'No registered user profiles match your search yet.'}
            </div>
          ) : (
            <div className="divide-y divide-gray-100">
              {filteredDirectory.map((user) => {
                const isSelf = currentAdmin?.userId === user.userId;
                const isAccountOwner = user.role === 'owner';
                const isAccountAdmin = user.role === 'admin';
                const isBusy = mutatingUserId === user.userId;
                const customerSummary = customerSummaries[user.userId];

                return (
                  <div
                    key={user.userId}
                    data-testid={`admin-user-row-${user.userId}`}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-[#171A2C]">
                          {user.fullName}
                        </p>
                        {isSelf && (
                          <span className="px-2 py-0.5 rounded bg-[#171A2C] text-white text-[10px] font-bold">
                            You
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                            isAccountOwner
                              ? 'bg-[#171A2C] text-[#F4A62A]'
                              : isAccountAdmin
                                ? 'bg-[#FFF5E4] text-[#9A5B00]'
                                : 'bg-gray-100 text-[#4B5563]'
                          }`}
                        >
                          {formatDashboardRoleLabel(user.role)}
                        </span>
                      </div>
                      <p className="text-xs text-[#6B7280] mt-0.5">
                        {user.email} · Registered {user.createdAt || '—'}
                      </p>
                      {!isAccountOwner && !isAccountAdmin && customerSummary && (
                        <p className="text-[11px] text-[#4B5563] mt-1">
                          Wishlist: <strong>{customerSummary.wishlistCount}</strong>{' '}
                          {customerSummary.wishlistCount === 1 ? 'item' : 'items'} ·
                          Product alerts:{' '}
                          <strong>
                            {customerSummary.productAlertsEnabled ? 'On' : 'Off'}
                          </strong>
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isAccountOwner ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#171A2C]">
                          <Lock
                            className="w-3.5 h-3.5 text-[#D98207]"
                            aria-hidden="true"
                          />
                          Permanent SUPER ADMIN (Protected)
                        </span>
                      ) : isOwner ? (
                        isAccountAdmin ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => void handleRevoke(user)}
                            className="border-red-300 text-red-700 hover:bg-red-50"
                          >
                            <UserMinus className="w-3.5 h-3.5" aria-hidden="true" />
                            {isBusy ? 'Updating...' : 'Revoke Admin'}
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="accent"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => void handlePromote(user)}
                          >
                            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                            {isBusy ? 'Updating...' : 'Promote to Admin'}
                          </Button>
                        )
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4B5563]">
                          <Lock
                            className="w-3.5 h-3.5 text-[#6B7280]"
                            aria-hidden="true"
                          />
                          {isAccountAdmin
                            ? 'Approved Admin (SUPER ADMIN Managed)'
                            : 'User Access Only'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <div className="divide-y divide-gray-100">
            {demoAdminUsers.map((account) => {
              const isAccountOwner = account.role === 'owner';
              const isAccountAdmin = account.role === 'admin';
              return (
                <div
                  key={account.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-[#171A2C]">
                        {account.fullName}
                      </p>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                          isAccountOwner
                            ? 'bg-[#171A2C] text-[#F4A62A]'
                            : isAccountAdmin
                              ? 'bg-[#FFF5E4] text-[#9A5B00]'
                              : 'bg-gray-100 text-[#4B5563]'
                        }`}
                      >
                        {formatDashboardRoleLabel(account.role)}
                      </span>
                    </div>
                    <p className="text-xs text-[#6B7280] mt-0.5">
                      {account.email} · {account.status}
                    </p>
                  </div>

                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4B5563] shrink-0">
                    <Lock className="w-3.5 h-3.5 text-[#6B7280]" aria-hidden="true" />
                    {isAccountOwner
                      ? 'Permanent SUPER ADMIN'
                      : isAccountAdmin
                        ? 'Approved Admin'
                        : 'User Access Only'}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Admin Activity History */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#171A2C] flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#D98207]" aria-hidden="true" />
              Admin Activity History ({filteredActivity.length})
            </h3>
            <p className="text-xs text-[#6B7280] mt-0.5">
              {isSupabaseLive
                ? 'Live audit trail stored in public.admin_activity_logs.'
                : 'Session audit trail preview (stored in public.admin_activity_logs once Supabase is connected).'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSupabaseLive && isOwner && ownerSelectedAdminId === 'all' && (
              <select
                aria-label="Filter activity by administrator"
                data-testid="activity-actor-filter"
                value={activityActorFilter}
                onChange={(e) => setActivityActorFilter(e.target.value)}
                className="h-9 px-2.5 text-xs font-semibold bg-[#F3F4F6] border border-gray-200 rounded-lg text-[#171A2C]"
              >
                <option value="all">All Admins</option>
                {ownerWorkspaceAdmins.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.fullName} ({formatDashboardRoleLabel(member.role)})
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Filter activity by target type"
              value={activityFilter}
              onChange={(e) => setActivityFilter(e.target.value as ActivityFilter)}
              className="h-9 px-2.5 text-xs font-semibold bg-[#F3F4F6] border border-gray-200 rounded-lg text-[#171A2C]"
            >
              <option value="all">All Activity</option>
              <option value="product">Products</option>
              <option value="category">Categories</option>
              <option value="carousel">Carousel</option>
              <option value="admin">Admin Access</option>
              <option value="affiliate">Affiliate</option>
            </select>

            <input
              type="search"
              value={activitySearch}
              onChange={(e) => setActivitySearch(e.target.value)}
              placeholder="Filter logs..."
              aria-label="Filter activity history"
              className="h-9 px-3 text-xs bg-[#F3F4F6] border border-gray-200 rounded-lg focus:bg-white focus:outline-none focus:border-[#171A2C] w-44"
            />

            {isSupabaseLive && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleRefreshLogs()}
                disabled={refreshingLogs}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshingLogs ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Refresh
              </Button>
            )}
          </div>
        </div>

        {filteredActivity.length === 0 ? (
          <div className="p-8 text-center text-xs sm:text-sm text-[#4B5563]">
            No administrator activity logged yet.
          </div>
        ) : (
          <div className="divide-y divide-gray-100 max-h-[420px] overflow-y-auto">
            {filteredActivity.map((entry) => (
              <div
                key={entry.id}
                data-testid={`activity-row-${entry.id}`}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <CheckCircle2
                      className="w-3.5 h-3.5 text-emerald-700 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="font-bold text-[#171A2C]">{entry.action}</span>
                    {entry.targetName && (
                      <span className="text-[#171A2C]">· {entry.targetName}</span>
                    )}
                    <span className="px-1.5 py-0.5 rounded bg-[#F3F4F6] text-[10px] font-semibold uppercase text-[#4B5563]">
                      {entry.targetType}
                    </span>
                  </div>
                  <p className="text-[#6B7280]">
                    By <strong className="text-[#171A2C]">{entry.actorName}</strong>
                    {entry.actorEmail ? ` (${entry.actorEmail})` : ''} ·{' '}
                    {formatDashboardRoleLabel(entry.actorRole)}
                  </p>
                </div>

                <span className="font-mono text-[11px] text-[#6B7280] shrink-0 tabular-nums">
                  {formatTimestamp(entry.timestamp)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
