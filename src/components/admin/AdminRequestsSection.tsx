import {
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AdminAccessRequest, AdminRequestStatus, DataMode } from '../../types/catalog';
import { Button } from '../Button';

interface AdminRequestsSectionProps {
  dataMode: DataMode;
  isOwner: boolean;
  requests: AdminAccessRequest[];
  onRefreshRequests: () => Promise<void>;
  onApproveRequest: (requestId: string, decisionNote?: string) => Promise<void>;
  onRejectRequest: (requestId: string, decisionNote?: string) => Promise<void>;
  onNotify: (msg: { type: 'success' | 'error'; text: string }) => void;
}

type StatusFilter = 'all' | AdminRequestStatus;

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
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

function StatusBadge({ status }: { status: AdminRequestStatus }) {
  if (status === 'approved') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
        Approved
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-red-50 text-red-800 border border-red-200">
        <XCircle className="w-3 h-3" aria-hidden="true" />
        Rejected
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200">
      <Clock className="w-3 h-3" aria-hidden="true" />
      Pending
    </span>
  );
}

export function AdminRequestsSection({
  dataMode,
  isOwner,
  requests,
  onRefreshRequests,
  onApproveRequest,
  onRejectRequest,
  onNotify,
}: AdminRequestsSectionProps) {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const counts = useMemo(
    () => ({
      all: requests.length,
      pending: requests.filter((r) => r.status === 'pending').length,
      approved: requests.filter((r) => r.status === 'approved').length,
      rejected: requests.filter((r) => r.status === 'rejected').length,
    }),
    [requests],
  );

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((req) => {
      if (filter !== 'all' && req.status !== filter) return false;
      if (!q) return true;
      return `${req.requesterName} ${req.requesterEmail} ${req.requestNote} ${req.status}`
        .toLowerCase()
        .includes(q);
    });
  }, [filter, requests, search]);

  if (!isOwner) {
    return (
      <div
        data-testid="owner-only-requests-guard"
        className="bg-white rounded-2xl border border-red-200 p-6 flex items-start gap-3 text-sm text-red-900"
      >
        <Lock className="w-5 h-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <h2 className="font-bold text-[#171A2C]">Owner-Only Access Required</h2>
          <p className="text-xs text-[#4B5563] mt-1">
            Only the permanent Website Owner can view, approve, or reject Admin access
            requests. Standard Admins cannot review requests or modify permissions.
          </p>
        </div>
      </div>
    );
  }

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshRequests();
    } finally {
      setRefreshing(false);
    }
  };

  const handleDecision = async (
    req: AdminAccessRequest,
    decision: 'approve' | 'reject',
  ) => {
    if (dataMode !== 'supabase') {
      onNotify({
        type: 'error',
        text: 'Connect Supabase and run migration 005 to approve or reject requests.',
      });
      return;
    }
    setProcessingId(req.id);
    const note = notesById[req.id] ?? '';
    try {
      if (decision === 'approve') {
        await onApproveRequest(req.id, note);
        onNotify({
          type: 'success',
          text: `Approved Admin access for ${req.requesterName} (${req.requesterEmail}).`,
        });
      } else {
        await onRejectRequest(req.id, note);
        onNotify({
          type: 'success',
          text: `Rejected Admin request from ${req.requesterName} (${req.requesterEmail}).`,
        });
      }
      setNotesById((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
    } catch (err) {
      onNotify({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to process Admin access decision.',
      });
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Owner Authority Banner */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-[#171A2C] text-[#F4A62A] shrink-0">
            <UserCheck className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-[#171A2C]">
                Owner-Controlled Admin Approvals
              </h2>
              <span className="px-2 py-0.5 rounded text-[11px] font-bold uppercase bg-[#FFF5E4] text-[#9A5B00]">
                SUPER ADMIN Only
              </span>
            </div>
            <p className="text-xs text-[#4B5563] mt-1 leading-relaxed">
              Review Admin access requests submitted by registered Users. Approving a
              request grants <strong className="text-[#171A2C]">Admin</strong> privileges
              through a database-verified Owner RPC and notifies the requester.
            </p>
          </div>
        </div>

        {dataMode === 'supabase' && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            className="shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh Requests
          </Button>
        )}
      </div>

      {dataMode !== 'supabase' && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 text-[#D98207]" aria-hidden="true" />
          <span>
            Preview mode active. Connect your Supabase project and apply{' '}
            <span className="font-mono font-semibold">
              005_owner_controlled_admin_approvals.sql
            </span>{' '}
            to manage live Admin access requests.
          </span>
        </div>
      )}

      {/* Requests Filter Bar & List */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All (${counts.all})` },
                { id: 'pending', label: `Pending (${counts.pending})` },
                { id: 'approved', label: `Approved (${counts.approved})` },
                { id: 'rejected', label: `Rejected (${counts.rejected})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  filter === tab.id
                    ? 'bg-[#171A2C] text-white'
                    : 'bg-[#F3F4F6] text-[#4B5563] hover:text-[#171A2C]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-64">
            <Search
              className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search requester name or email..."
              aria-label="Search admin requests"
              className="w-full h-9 pl-8 pr-3 text-xs bg-[#F3F4F6] border border-gray-200 rounded-lg focus:bg-white focus:outline-none focus:border-[#171A2C]"
            />
          </div>
        </div>

        {filteredRequests.length === 0 ? (
          <div className="p-8 text-center text-xs sm:text-sm text-[#4B5563]">
            {requests.length === 0
              ? 'No Admin access requests have been submitted yet.'
              : 'No Admin access requests match your current filter.'}
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {filteredRequests.map((req) => {
              const isPending = req.status === 'pending';
              const isBusy = processingId === req.id;

              return (
                <div
                  key={req.id}
                  data-testid={`admin-request-row-${req.id}`}
                  className="p-4 sm:p-5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-[#171A2C]">
                          {req.requesterName}
                        </p>
                        <StatusBadge status={req.status} />
                      </div>
                      <p className="text-xs text-[#4B5563]">{req.requesterEmail}</p>
                      <p className="text-[11px] text-[#6B7280]">
                        Requested: {formatDateTime(req.createdAt)}
                      </p>
                    </div>

                    {!isPending && (
                      <div className="text-left sm:text-right text-[11px] text-[#6B7280] space-y-0.5 shrink-0">
                        <p className="font-semibold text-[#171A2C]">
                          Reviewed: {formatDateTime(req.reviewedAt)}
                        </p>
                        {req.reviewedBy && (
                          <p className="font-mono text-[10px]">
                            Owner ID: {req.reviewedBy}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {req.requestNote && (
                    <div className="rounded-lg bg-[#F3F4F6] px-3 py-2 text-xs text-[#171A2C]">
                      <span className="font-semibold text-[#4B5563]">Request reason: </span>
                      {req.requestNote}
                    </div>
                  )}

                  {!isPending && req.decisionNote && (
                    <div className="rounded-lg bg-gray-50 border border-gray-200 px-3 py-2 text-xs text-[#4B5563]">
                      <span className="font-semibold text-[#171A2C]">Owner note: </span>
                      {req.decisionNote}
                    </div>
                  )}

                  {isPending && (
                    <div className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      <input
                        type="text"
                        value={notesById[req.id] ?? ''}
                        onChange={(e) =>
                          setNotesById((prev) => ({
                            ...prev,
                            [req.id]: e.target.value,
                          }))
                        }
                        placeholder="Optional decision note for requester..."
                        aria-label={`Decision note for ${req.requesterName}`}
                        disabled={isBusy}
                        className="flex-1 h-9 px-3 text-xs bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          type="button"
                          variant="accent"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleDecision(req, 'approve')}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          {isBusy ? 'Processing...' : 'Approve'}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleDecision(req, 'reject')}
                          className="border-red-300 text-red-700 hover:bg-red-50"
                        >
                          <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          Reject
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
