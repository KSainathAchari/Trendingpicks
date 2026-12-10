import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Clock,
  Heart,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogOut,
  Mail,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  User as UserIcon,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';
import { Button } from '../components/Button';
import { useCatalog } from '../context/CatalogContext';
import { useWishlist } from '../context/WishlistContext';
import {
  AUTH_SETUP_REQUIRED_MESSAGE,
  registerUserAccount,
  requestPasswordResetEmail,
  resolvePasswordResetRedirectUrl,
  signInUserAccount,
  signOutAdminSession,
} from '../services/adminAuthService';
import {
  fetchCustomerPreferences,
  fetchOwnProfileFullName,
  updateOwnProfileFullName,
  upsertCustomerPreferences,
} from '../services/customerService';
import type { AdminRequestStatus, CustomerPreferences } from '../types/catalog';
import {
  validateAdminLoginInput,
  validatePasswordResetEmail,
} from '../utils/adminAuthValidation';
import { formatDashboardRoleLabel } from '../utils/roleDisplay';

type AccountAuthTab = 'login' | 'register' | 'forgot';

function formatTimestamp(iso: string | null | undefined): string {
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

function RequestStatusBadge({ status }: { status: AdminRequestStatus }) {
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

export function CustomerAccountPage() {
  const {
    dataMode,
    authUser,
    adminProfile,
    isOwner,
    isCheckingAdmin,
    myAdminRequests,
    unreadRequestNotifications,
    submitMyAdminRequest,
    dismissRequestNotification,
    refreshAdminSession,
    refreshMyAdminRequests,
  } = useCatalog();
  const { wishlistIds, openDrawer } = useWishlist();
  const navigate = useNavigate();
  const location = useLocation();

  const [tab, setTab] = useState<AccountAuthTab>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [requestNote, setRequestNote] = useState('');

  const [profileDisplayName, setProfileDisplayName] = useState('');
  const [preferences, setPreferences] = useState<CustomerPreferences | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    const state = location.state as { authNotice?: unknown } | null;
    if (typeof state?.authNotice === 'string' && state.authNotice.trim()) {
      setErrorMessage(state.authNotice.trim());
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.state, navigate]);

  useEffect(() => {
    if (!authUser) {
      setProfileDisplayName('');
      setPreferences(null);
      return;
    }
    const metaName =
      typeof authUser.user_metadata?.full_name === 'string'
        ? authUser.user_metadata.full_name.trim()
        : '';
    setProfileDisplayName(metaName);

    let active = true;
    void fetchOwnProfileFullName(authUser.id)
      .then((savedFullName) => {
        if (active && savedFullName) {
          setProfileDisplayName(savedFullName);
        }
      })
      .catch(() => undefined);

    void fetchCustomerPreferences(authUser.id)
      .then((prefs) => {
        if (active) setPreferences(prefs);
      })
      .catch(() => {
        if (active) {
          setPreferences({
            userId: authUser.id,
            productAlertsEnabled: true,
            wishlistAlertsEnabled: true,
            preferredCategorySlugs: [],
          });
        }
      });

    return () => {
      active = false;
    };
  }, [authUser]);

  const hasPendingRequest = myAdminRequests.some((r) => r.status === 'pending');

  const currentRoleLabel = formatDashboardRoleLabel(
    isOwner ? 'owner' : adminProfile?.role === 'admin' ? 'admin' : 'user',
  );

  const handleUserSignIn = async (event: FormEvent) => {
    event.preventDefault();
    const validation = validateAdminLoginInput(email, password);
    if (!validation.valid) {
      setErrorMessage(
        validation.summary ?? 'Enter both your email address and password.',
      );
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await signInUserAccount(validation.email, password);
      await refreshAdminSession();
      setPassword('');
      navigate('/welcome', { replace: true });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : AUTH_SETUP_REQUIRED_MESSAGE,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleUserRegister = async (event: FormEvent) => {
    event.preventDefault();
    if (!fullName.trim()) {
      setErrorMessage('Enter your full name.');
      return;
    }
    const emailValidation = validatePasswordResetEmail(email);
    if (!emailValidation.valid) {
      setErrorMessage(emailValidation.error ?? 'Enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await registerUserAccount({
        fullName,
        email: emailValidation.email,
        password,
      });
      setPassword('');
      setConfirmPassword('');
      if (res.needsEmailConfirmation) {
        setTab('login');
        setStatusMessage(
          'Account created! Check your inbox for your Trending Picks welcome email and click "SHOP NOW" to verify your email address.',
        );
      } else {
        await refreshAdminSession();
        navigate('/welcome', { replace: true });
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : AUTH_SETUP_REQUIRED_MESSAGE,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleUserForgotPassword = async (event: FormEvent) => {
    event.preventDefault();
    const validation = validatePasswordResetEmail(email);
    if (!validation.valid) {
      setErrorMessage(validation.error ?? 'Enter a valid email address.');
      setStatusMessage(null);
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const redirectTo = resolvePasswordResetRedirectUrl();
      await requestPasswordResetEmail(validation.email, redirectTo);
      setStatusMessage(
        'If an account matches that email address, a password reset link has been sent to your inbox.',
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to send reset email.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitAdminRequest = async (event: FormEvent) => {
    event.preventDefault();
    if (hasPendingRequest) {
      setErrorMessage(
        'You already have a pending Admin access request awaiting Owner review.',
      );
      return;
    }
    setSubmittingRequest(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await submitMyAdminRequest(requestNote);
      setRequestNote('');
      setStatusMessage(
        'Admin access request submitted! The Website Owner will review your request.',
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to submit Admin access request.',
      );
    } finally {
      setSubmittingRequest(false);
    }
  };

  const handleSignOut = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    await signOutAdminSession();
    await refreshAdminSession();
  };

  const handleSaveCustomerProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (!authUser) return;
    setSavingProfile(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await updateOwnProfileFullName(authUser.id, profileDisplayName);
      if (preferences) {
        const updatedPrefs = await upsertCustomerPreferences(authUser.id, {
          productAlertsEnabled: preferences.productAlertsEnabled,
          wishlistAlertsEnabled: preferences.wishlistAlertsEnabled,
        });
        setPreferences(updatedPrefs);
      }
      await refreshAdminSession({ silent: true });
      setStatusMessage('Your profile and notification preferences have been saved.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to save account settings.',
      );
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <section className="min-h-[75vh] bg-[#F3F4F6] py-8 sm:py-12 px-4 sm:px-6">
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 sm:p-8">
          <div className="flex items-center justify-between gap-3 pb-5 border-b border-gray-100">
            <div className="flex items-center gap-3 min-w-0">
              <BrandMark className="w-10 h-10 shrink-0" />
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-[#171A2C]">
                  Trending <span className="text-[#F4A62A]">Picks</span> Account
                </h1>
                <p className="text-xs text-[#6B7280]">
                  Manage your profile, shopping preferences, and account notifications
                </p>
              </div>
            </div>

            {authUser && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleSignOut()}
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                Sign Out
              </Button>
            )}
          </div>

          {dataMode !== 'supabase' && (
            <div className="mt-4 rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950 flex items-start gap-2.5">
              <ShieldAlert
                className="w-4 h-4 shrink-0 mt-0.5 text-[#D98207]"
                aria-hidden="true"
              />
              <span>
                Account services are currently unavailable. Please reconnect and
                try again.
              </span>
            </div>
          )}

          {statusMessage && (
            <div
              role="status"
              className="mt-4 rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-900 flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{statusMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="mt-4 rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs font-medium text-red-800 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {isCheckingAdmin ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#4B5563]">
              <Loader2 className="w-4 h-4 animate-spin text-[#F4A62A]" />
              <span>Checking account session...</span>
            </div>
          ) : !authUser ? (
            <div className="mt-5">
              <div className="flex items-center gap-2 border-b border-gray-100 pb-3">
                <button
                  type="button"
                  onClick={() => {
                    setTab('login');
                    setErrorMessage(null);
                    setStatusMessage(null);
                  }}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    tab === 'login'
                      ? 'bg-[#171A2C] text-white'
                      : 'bg-[#F3F4F6] text-[#4B5563] hover:text-[#171A2C]'
                  }`}
                >
                  User Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('register');
                    setErrorMessage(null);
                    setStatusMessage(null);
                  }}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    tab === 'register'
                      ? 'bg-[#171A2C] text-white'
                      : 'bg-[#F3F4F6] text-[#4B5563] hover:text-[#171A2C]'
                  }`}
                >
                  Create User Account
                </button>
              </div>

              {tab === 'login' ? (
                <form
                  onSubmit={(e) => void handleUserSignIn(e)}
                  noValidate
                  className="mt-4 space-y-4"
                >
                  <div>
                    <label
                      htmlFor="user-login-email"
                      className="block text-xs font-semibold text-[#171A2C] mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="user-login-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full h-11 px-3.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="user-login-password"
                        className="block text-xs font-semibold text-[#171A2C]"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        data-testid="user-forgot-password-link"
                        onClick={() => {
                          setTab('forgot');
                          setErrorMessage(null);
                          setStatusMessage(null);
                        }}
                        className="text-xs font-semibold text-[#171A2C] hover:text-[#D98207] hover:underline cursor-pointer"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <input
                      id="user-login-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full h-11 px-3.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="accent"
                    size="lg"
                    disabled={submitting || dataMode !== 'supabase'}
                    className="w-full font-bold h-11"
                  >
                    {submitting ? 'Signing in...' : 'Sign In as User'}
                  </Button>
                </form>
              ) : tab === 'forgot' ? (
                <form
                  onSubmit={(e) => void handleUserForgotPassword(e)}
                  noValidate
                  data-testid="user-forgot-password-form"
                  className="mt-4 space-y-4"
                >
                  <p className="text-xs text-[#4B5563]">
                    Enter the email address for your Trending Picks account and
                    we will send a secure password reset link.
                  </p>
                  <div>
                    <label
                      htmlFor="user-forgot-email"
                      className="block text-xs font-semibold text-[#171A2C] mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="user-forgot-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full h-11 px-3.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1 text-[#6B7280]">
                      <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                      Secure email recovery
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setTab('login');
                        setErrorMessage(null);
                        setStatusMessage(null);
                      }}
                      className="font-semibold text-[#171A2C] hover:text-[#D98207] hover:underline cursor-pointer"
                    >
                      Back to User Sign In
                    </button>
                  </div>
                  <Button
                    type="submit"
                    variant="accent"
                    size="lg"
                    disabled={submitting || dataMode !== 'supabase'}
                    className="w-full font-bold h-11"
                  >
                    <Mail className="w-4 h-4" aria-hidden="true" />
                    {submitting ? 'Sending Reset Link...' : 'Send Reset Link'}
                  </Button>
                </form>
              ) : (
                <form
                  onSubmit={(e) => void handleUserRegister(e)}
                  noValidate
                  className="mt-4 space-y-4"
                >
                  <p className="text-xs text-[#4B5563]">
                    Create your Trending Picks account for a personalized shopping
                    experience and saved wishlist. New accounts start with
                    standard <strong className="text-[#171A2C]">User</strong> access;
                    Admin access requires Website Owner approval.
                  </p>
                  <div>
                    <label
                      htmlFor="user-reg-name"
                      className="block text-xs font-semibold text-[#171A2C] mb-1.5"
                    >
                      Full Name
                    </label>
                    <input
                      id="user-reg-name"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your full name"
                      className="w-full h-11 px-3.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="user-reg-email"
                      className="block text-xs font-semibold text-[#171A2C] mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="user-reg-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full h-11 px-3.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="user-reg-password"
                        className="block text-xs font-semibold text-[#171A2C] mb-1.5"
                      >
                        Password
                      </label>
                      <input
                        id="user-reg-password"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Min 6 characters"
                        className="w-full h-11 px-3.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="user-reg-confirm"
                        className="block text-xs font-semibold text-[#171A2C] mb-1.5"
                      >
                        Confirm Password
                      </label>
                      <input
                        id="user-reg-confirm"
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full h-11 px-3.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
                      />
                    </div>
                  </div>
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    disabled={submitting || dataMode !== 'supabase'}
                    className="w-full font-bold h-11"
                  >
                    <UserPlus className="w-4 h-4" aria-hidden="true" />
                    {submitting ? 'Creating Account...' : 'Create User Account'}
                  </Button>
                </form>
              )}
            </div>
          ) : (
            <div className="mt-5 space-y-5">
              {/* Signed-In Role Card */}
              <div className="rounded-xl bg-[#F3F4F6] border border-gray-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-[#171A2C] text-[#F4A62A] shrink-0">
                    {adminProfile ? (
                      <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      <UserIcon className="w-5 h-5" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-[#171A2C] truncate">
                        {(typeof authUser.user_metadata?.full_name === 'string' &&
                          authUser.user_metadata.full_name.trim()) ||
                          authUser.email ||
                          'Signed-In User'}
                      </p>
                      <span
                        data-testid="account-role-badge"
                        className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                          isOwner
                            ? 'bg-[#171A2C] text-[#F4A62A]'
                            : adminProfile
                              ? 'bg-[#FFF5E4] text-[#9A5B00]'
                              : 'bg-white border border-gray-300 text-[#4B5563]'
                        }`}
                      >
                        {currentRoleLabel}
                      </span>
                    </div>
                    <p className="text-xs text-[#6B7280] truncate">{authUser.email}</p>
                  </div>
                </div>

                {adminProfile && (
                  <Link
                    to="/admin/dashboard"
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F4A62A] hover:bg-[#E09418] text-[#171A2C] text-xs font-bold shrink-0"
                  >
                    <LayoutDashboard className="w-3.5 h-3.5" aria-hidden="true" />
                    Open Admin Dashboard
                  </Link>
                )}
              </div>

              {/* Customer Profile, Wishlist Summary & Preferences */}
              <form
                onSubmit={(e) => void handleSaveCustomerProfile(e)}
                data-testid="customer-profile-preferences-card"
                className="rounded-xl border border-gray-200 p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-[#171A2C]">
                      Profile &amp; Shopping Preferences
                    </h2>
                    <p className="text-xs text-[#6B7280] mt-0.5">
                      Private to your account only. Other customers and Admins cannot
                      access your profile or wishlist.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openDrawer}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F3F4F6] hover:bg-gray-200 text-xs font-bold text-[#171A2C] cursor-pointer"
                  >
                    <Heart
                      className={`w-3.5 h-3.5 ${
                        wishlistIds.length > 0
                          ? 'text-[#F4A62A] fill-[#F4A62A]'
                          : 'text-[#4B5563]'
                      }`}
                      aria-hidden="true"
                    />
                    My Wishlist ({wishlistIds.length})
                  </button>
                </div>

                <div>
                  <label
                    htmlFor="customer-profile-name"
                    className="block text-xs font-semibold text-[#171A2C] mb-1"
                  >
                    Display Name
                  </label>
                  <input
                    id="customer-profile-name"
                    type="text"
                    value={profileDisplayName}
                    onChange={(e) => setProfileDisplayName(e.target.value)}
                    placeholder="Your display name"
                    className="w-full h-10 px-3 text-xs sm:text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
                  />
                </div>

                {preferences && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="flex items-center gap-2.5 rounded-lg border border-gray-200 px-3 py-2.5 text-xs text-[#171A2C] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={preferences.productAlertsEnabled}
                        onChange={(e) =>
                          setPreferences((prev) =>
                            prev
                              ? { ...prev, productAlertsEnabled: e.target.checked }
                              : prev,
                          )
                        }
                        className="rounded border-gray-300 accent-[#171A2C]"
                      />
                      <span>Trending product alerts</span>
                    </label>
                    <label className="flex items-center gap-2.5 rounded-lg border border-gray-200 px-3 py-2.5 text-xs text-[#171A2C] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={preferences.wishlistAlertsEnabled}
                        onChange={(e) =>
                          setPreferences((prev) =>
                            prev
                              ? { ...prev, wishlistAlertsEnabled: e.target.checked }
                              : prev,
                          )
                        }
                        className="rounded border-gray-300 accent-[#171A2C]"
                      />
                      <span>Wishlist item alerts</span>
                    </label>
                  </div>
                )}

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="outline"
                    size="sm"
                    disabled={savingProfile || dataMode !== 'supabase'}
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    {savingProfile ? 'Saving...' : 'Save Account Settings'}
                  </Button>
                </div>
              </form>

              {/* In-Website Decision Notifications */}
              {unreadRequestNotifications.length > 0 && (
                <div
                  data-testid="request-decision-notifications"
                  className="space-y-2.5"
                >
                  {unreadRequestNotifications.map((notif) => (
                    <div
                      key={notif.id}
                      role="status"
                      className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                        notif.status === 'approved'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                          : 'bg-red-50 border-red-200 text-red-950'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <Bell className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="space-y-1 text-xs">
                          <p className="font-bold">
                            {notif.status === 'approved'
                              ? 'Your Admin access request was approved by the Website Owner!'
                              : 'Your Admin access request was rejected by the Website Owner.'}
                          </p>
                          {notif.decisionNote && (
                            <p>Owner note: {notif.decisionNote}</p>
                          )}
                          <p className="opacity-80">
                            Reviewed {formatTimestamp(notif.reviewedAt)}
                          </p>
                        </div>
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void dismissRequestNotification(notif.id)}
                        className="shrink-0 bg-white"
                      >
                        Mark Read
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {/* Submit Admin Access Request (Normal Users Only) */}
              {!adminProfile && (
                <div className="rounded-xl border border-gray-200 p-4 sm:p-5 space-y-3">
                  <div>
                    <h2 className="text-sm font-bold text-[#171A2C]">
                      Request Admin Access
                    </h2>
                    <p className="text-xs text-[#6B7280] mt-0.5">
                      Submit a request to the Website Owner to manage products,
                      categories, carousel slides, and shopping link analytics.
                      Only the Website Owner can approve Admin privileges.
                    </p>
                  </div>

                  {hasPendingRequest ? (
                    <div
                      data-testid="pending-request-notice"
                      className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-3 text-xs text-amber-950 flex items-center gap-2"
                    >
                      <Clock
                        className="w-4 h-4 text-[#D98207] shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        You already have a <strong>Pending</strong> Admin access request
                        awaiting Website Owner review. Duplicate pending requests are
                        blocked.
                      </span>
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => void handleSubmitAdminRequest(e)}
                      className="space-y-3"
                    >
                      <div>
                        <label
                          htmlFor="admin-request-note"
                          className="block text-xs font-semibold text-[#171A2C] mb-1"
                        >
                          Reason for Admin Access (Optional)
                        </label>
                        <textarea
                          id="admin-request-note"
                          rows={2}
                          maxLength={500}
                          value={requestNote}
                          onChange={(e) => setRequestNote(e.target.value)}
                          placeholder="Briefly describe what you will help manage (e.g., catalog updates, category images)..."
                          className="w-full p-2.5 text-xs bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
                        />
                      </div>
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        disabled={submittingRequest}
                      >
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        {submittingRequest
                          ? 'Submitting Request...'
                          : 'Submit Admin Access Request'}
                      </Button>
                    </form>
                  )}
                </div>
              )}

              {/* My Request History */}
              {myAdminRequests.length > 0 && (
                <div className="rounded-xl border border-gray-200 overflow-hidden">
                  <div className="px-4 py-3 bg-[#F3F4F6] border-b border-gray-200 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-[#171A2C]">
                      My Admin Request History ({myAdminRequests.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => void refreshMyAdminRequests()}
                      className="text-xs font-semibold text-[#171A2C] hover:underline cursor-pointer"
                    >
                      Refresh
                    </button>
                  </div>
                  <div className="divide-y divide-gray-100">
                    {myAdminRequests.map((req) => (
                      <div key={req.id} className="p-4 space-y-1.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <RequestStatusBadge status={req.status} />
                          <span className="text-[11px] text-[#6B7280]">
                            Submitted {formatTimestamp(req.createdAt)}
                          </span>
                        </div>
                        {req.requestNote && (
                          <p className="text-[#171A2C]">Reason: {req.requestNote}</p>
                        )}
                        {req.status !== 'pending' && (
                          <p className="text-[11px] text-[#4B5563]">
                            Reviewed {formatTimestamp(req.reviewedAt)}
                            {req.decisionNote ? ` · Note: ${req.decisionNote}` : ''}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="mt-6 pt-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3 text-xs">
            <Link
              to="/"
              className="font-semibold text-[#4B5563] hover:text-[#171A2C]"
            >
              ← Return to Trending Picks Storefront
            </Link>
            <Link
              to="/admin/login"
              className="font-semibold text-[#D98207] hover:underline"
            >
              Owner &amp; Admin Sign In →
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
