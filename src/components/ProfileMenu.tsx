import {
  ChevronRight,
  CheckCircle2,
  Clock,
  Heart,
  LayoutDashboard,
  Loader2,
  LogOut,
  ShieldCheck,
  User as UserIcon,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useCatalog } from '../context/CatalogContext';
import { useWishlist } from '../context/WishlistContext';
import { signOutAdminSession } from '../services/adminAuthService';
import {
  getLatestAdminRequest,
  resolveUserDisplayName,
} from '../utils/profileMenu';
import { formatDashboardRoleLabel } from '../utils/roleDisplay';

interface ProfileMenuProps {
  onBeforeOpen?: () => void;
  externalCloseSignal?: number;
}

function useIsDesktopViewport(): boolean {
  const [isDesktop, setIsDesktop] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(min-width: 768px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (event: MediaQueryListEvent) => setIsDesktop(event.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}

export function ProfileMenu({
  onBeforeOpen,
  externalCloseSignal = 0,
}: ProfileMenuProps) {
  const {
    authUser,
    adminProfile,
    isOwner,
    isCheckingAdmin,
    myAdminRequests,
    refreshAdminSession,
  } = useCatalog();
  const { wishlistIds, openDrawer } = useWishlist();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const isDesktop = useIsDesktopViewport();

  const [isOpen, setIsOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const lastCloseSignalRef = useRef(externalCloseSignal);

  // Close when sibling header menu (e.g. hamburger) opens
  if (externalCloseSignal !== lastCloseSignalRef.current) {
    lastCloseSignalRef.current = externalCloseSignal;
    if (isOpen) {
      setIsOpen(false);
    }
  }

  // Close automatically on route navigation
  useEffect(() => {
    setIsOpen(false);
  }, [pathname, search]);

  // Outside click and Escape key handling
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      if (!isDesktop) return;
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [isOpen, isDesktop]);

  // Lock background page scroll cleanly while mobile drawer is open
  useEffect(() => {
    if (!isOpen || isDesktop || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, isDesktop]);

  const displayName = useMemo(
    () => resolveUserDisplayName(authUser, adminProfile),
    [authUser, adminProfile],
  );
  const latestRequest = useMemo(
    () => getLatestAdminRequest(myAdminRequests),
    [myAdminRequests],
  );

  const roleLabel = formatDashboardRoleLabel(
    isOwner ? 'owner' : adminProfile?.role === 'admin' ? 'admin' : 'user',
  );

  const canAccessDashboard = Boolean(
    adminProfile &&
      (adminProfile.role === 'owner' || adminProfile.role === 'admin'),
  );

  const closePanel = () => setIsOpen(false);

  const handleToggle = () => {
    if (!isOpen) {
      onBeforeOpen?.();
      setIsOpen(true);
    } else {
      setIsOpen(false);
    }
  };

  const handleNavigate = (to: string) => {
    closePanel();
    navigate(to);
  };

  const handleOpenWishlist = () => {
    closePanel();
    openDrawer();
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOutAdminSession();
      await refreshAdminSession();
      closePanel();
    } finally {
      setSigningOut(false);
    }
  };

  const renderPanelContent = () => (
    <div className="flex flex-col text-[#171A2C]">
      {/* Greeting & Profile Summary (Meesho-style clean white card) */}
      <div className="px-4 py-4 border-b border-gray-100">
        {isCheckingAdmin && !authUser ? (
          <div className="flex items-center gap-2 py-2 text-xs text-[#4B5563]">
            <Loader2 className="w-4 h-4 animate-spin text-[#F4A62A]" aria-hidden="true" />
            <span>Checking account...</span>
          </div>
        ) : !authUser ? (
          <div>
            <p
              data-testid="profile-panel-greeting"
              className="text-base font-bold text-[#171A2C]"
            >
              Hello, User
            </p>
            <p className="mt-0.5 text-xs text-[#4B5563]">
              To access your Trending Picks account
            </p>
            <button
              type="button"
              data-testid="profile-signin-signup-btn"
              onClick={() => handleNavigate('/account')}
              className="mt-3 w-full inline-flex items-center justify-center h-10 px-4 rounded-lg bg-[#F4A62A] hover:bg-[#E09418] text-[#171A2C] text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              Sign In / Sign Up
            </button>
          </div>
        ) : (
          <div className="flex items-start gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-[#171A2C] text-[#F4A62A] shrink-0">
              {canAccessDashboard ? (
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              ) : (
                <UserIcon className="w-5 h-5" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p
                data-testid="profile-panel-greeting"
                className="text-base font-bold text-[#171A2C] truncate"
              >
                Hello, {displayName}
              </p>
              {authUser.email && (
                <p
                  data-testid="profile-panel-email"
                  className="text-xs text-[#4B5563] truncate mt-0.5"
                >
                  {authUser.email}
                </p>
              )}
              <p
                data-testid="profile-panel-role"
                className="mt-1 text-[11px] font-semibold text-[#6B7280]"
              >
                Account · {roleLabel}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Navigation Links */}
      <div className="py-1.5 divide-y divide-gray-100">
        <div className="py-1">
          <Link
            to="/account"
            onClick={closePanel}
            data-testid="profile-menu-my-account"
            className="flex items-center justify-between gap-3 px-4 py-2.5 min-h-[44px] text-sm font-medium text-[#171A2C] hover:bg-[#F3F4F6] transition-colors"
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <UserIcon className="w-4 h-4 text-[#4B5563] shrink-0" aria-hidden="true" />
              <span>My Account</span>
            </span>
            <ChevronRight className="w-4 h-4 text-[#9CA3AF] shrink-0" aria-hidden="true" />
          </Link>

          <button
            type="button"
            onClick={handleOpenWishlist}
            data-testid="profile-menu-my-wishlist"
            className="w-full flex items-center justify-between gap-3 px-4 py-2.5 min-h-[44px] text-sm font-medium text-[#171A2C] hover:bg-[#F3F4F6] transition-colors cursor-pointer text-left"
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Heart
                className={`w-4 h-4 shrink-0 ${
                  wishlistIds.length > 0
                    ? 'text-[#F4A62A] fill-[#F4A62A]'
                    : 'text-[#4B5563]'
                }`}
                aria-hidden="true"
              />
              <span>My Wishlist</span>
            </span>
            <span className="text-xs font-semibold text-[#6B7280] tabular-nums">
              {wishlistIds.length}
            </span>
          </button>

          {authUser && latestRequest && (
            <Link
              to="/account"
              onClick={closePanel}
              data-testid="profile-menu-admin-request-status"
              className="flex items-center justify-between gap-3 px-4 py-2.5 min-h-[44px] text-sm font-medium text-[#171A2C] hover:bg-[#F3F4F6] transition-colors"
            >
              <span className="inline-flex items-center gap-2.5 min-w-0">
                {latestRequest.status === 'approved' ? (
                  <CheckCircle2
                    className="w-4 h-4 text-emerald-700 shrink-0"
                    aria-hidden="true"
                  />
                ) : latestRequest.status === 'rejected' ? (
                  <XCircle
                    className="w-4 h-4 text-red-700 shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <Clock
                    className="w-4 h-4 text-[#D98207] shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span>Admin Request Status</span>
              </span>
              <span
                className={`text-xs font-semibold capitalize shrink-0 ${
                  latestRequest.status === 'approved'
                    ? 'text-emerald-700'
                    : latestRequest.status === 'rejected'
                      ? 'text-red-700'
                      : 'text-[#9A5B00]'
                }`}
              >
                {latestRequest.status}
              </span>
            </Link>
          )}

          {authUser && canAccessDashboard && (
            <Link
              to="/admin/dashboard"
              onClick={closePanel}
              data-testid="profile-menu-admin-dashboard"
              className="flex items-center justify-between gap-3 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-[#171A2C] hover:bg-[#FFF5E4]/60 transition-colors"
            >
              <span className="inline-flex items-center gap-2.5 min-w-0">
                <LayoutDashboard
                  className="w-4 h-4 text-[#D98207] shrink-0"
                  aria-hidden="true"
                />
                <span>Admin Dashboard</span>
              </span>
              <ChevronRight className="w-4 h-4 text-[#D98207] shrink-0" aria-hidden="true" />
            </Link>
          )}
        </div>

        {authUser && (
          <div className="py-1">
            <button
              type="button"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              data-testid="profile-menu-sign-out"
              className="w-full flex items-center gap-2.5 px-4 py-2.5 min-h-[44px] text-sm font-medium text-red-700 hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-60 text-left"
            >
              {signingOut ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>{signingOut ? 'Signing Out...' : 'Sign Out'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        data-testid="header-profile-trigger"
        onClick={handleToggle}
        aria-label={
          authUser
            ? `Open account menu (${displayName})`
            : 'Open account menu'
        }
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className={`relative inline-flex items-center gap-1.5 min-h-10 px-2 sm:px-3 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C] ${
          isOpen
            ? 'bg-[#F3F4F6] text-[#171A2C] border-b-2 border-[#F4A62A] rounded-b-none'
            : 'text-[#171A2C] hover:bg-[#F3F4F6]'
        }`}
      >
        <UserIcon
          className={`w-4 h-4 shrink-0 ${
            authUser ? 'text-[#D98207]' : 'text-[#171A2C]'
          }`}
          aria-hidden="true"
        />
        <span className="hidden lg:inline">Profile</span>
      </button>

      {/* Desktop / Tablet Anchored Account Dropdown */}
      {isOpen && isDesktop && (
        <div
          data-testid="profile-dropdown"
          role="dialog"
          aria-label="Account menu"
          className="absolute right-0 top-full mt-2 w-72 sm:w-80 rounded-xl bg-white border border-gray-200 shadow-xl z-50 overflow-hidden"
        >
          {renderPanelContent()}
        </div>
      )}

      {/* Mobile Account Drawer */}
      {isOpen &&
        !isDesktop &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-testid="profile-mobile-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Account menu"
            className="fixed inset-0 z-50 flex justify-end bg-[#171A2C]/50 backdrop-blur-[2px]"
          >
            <div
              className="flex-1"
              aria-hidden="true"
              onClick={closePanel}
            />
            <aside className="w-[86vw] max-w-xs bg-white h-full flex flex-col border-l border-gray-200 shadow-2xl pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
              <div className="px-4 py-3.5 border-b border-gray-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <UserIcon className="w-4 h-4 text-[#F4A62A]" aria-hidden="true" />
                  <h2 className="text-base font-bold text-[#171A2C]">Account</h2>
                </div>
                <button
                  type="button"
                  data-testid="profile-drawer-close"
                  onClick={closePanel}
                  aria-label="Close account menu"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-[#4B5563] hover:text-[#171A2C] hover:bg-[#F3F4F6] cursor-pointer"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto">{renderPanelContent()}</div>
            </aside>
          </div>,
          document.body,
        )}
    </div>
  );
}
