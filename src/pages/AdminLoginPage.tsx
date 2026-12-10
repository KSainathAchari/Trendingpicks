import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import setupCompleteSql from '../../supabase/setup_complete.sql?raw';
import { BrandMark } from '../components/BrandMark';
import { Button } from '../components/Button';
import { useCatalog } from '../context/CatalogContext';
import {
  adminAuthService,
  AUTH_SETUP_REQUIRED_MESSAGE,
  checkSupabaseAdminSchemaStatus,
  hasDetectedPasswordRecovery,
  onAdminAuthStateChange,
  resolvePasswordResetRedirectUrl,
  UnauthorizedAdminError,
} from '../services/adminAuthService';
import {
  canAccessAdminDashboard,
  validateAdminLoginInput,
  validatePasswordResetEmail,
  type LoginFieldErrors,
} from '../utils/adminAuthValidation';
import {
  parsePasswordResetCallbackParams,
  validateNewPasswordPair,
} from '../utils/passwordReset';

type AuthViewMode = 'login' | 'register' | 'forgot' | 'update-password';

interface AdminLoginPageProps {
  initialMode?: AuthViewMode;
}

interface RedirectState {
  from?: string;
  reason?: 'setup_required' | 'unauthenticated' | 'unauthorized_user';
}

export function AdminLoginPage({ initialMode = 'login' }: AdminLoginPageProps) {
  const {
    dataMode,
    supabaseSchemaMissing,
    adminProfile,
    isCheckingAdmin,
    refreshCatalog,
    refreshAdminSession,
  } = useCatalog();
  const location = useLocation();
  const navigate = useNavigate();

  const isAuthProviderReady =
    dataMode === 'supabase' && adminAuthService.isConfigured();
  const redirectState = (location.state ?? null) as RedirectState | null;

  const [mode, setMode] = useState<AuthViewMode>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [showSetupSql, setShowSetupSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedBootstrap, setCopiedBootstrap] = useState(false);
  const [recheckingSchema, setRecheckingSchema] = useState(false);
  const [schemaMissingParts, setSchemaMissingParts] = useState<string[]>([]);
  const [unauthorizedDetails, setUnauthorizedDetails] = useState<{
    authUserId: string;
    authEmail: string;
    missingSchemaParts: string[];
  } | null>(null);

  const effectiveSchemaMissing =
    supabaseSchemaMissing || schemaMissingParts.length > 0;

  const targetBootstrapEmail = (
    email.trim() || 'YOUR_OWNER_EMAIL@example.com'
  ).replace(/'/g, "''");
  const bootstrapSqlSnippet = `insert into public.admin_users (user_id, role)\nselect id, 'owner'\nfrom auth.users\nwhere lower(email) = lower('${targetBootstrapEmail}')\non conflict (user_id) do update\n  set role = 'owner';`;

  const handleCopySql = async (text: string, kind: 'setup' | 'bootstrap') => {
    try {
      await navigator.clipboard.writeText(text);
      if (kind === 'setup') {
        setCopiedSql(true);
        window.setTimeout(() => setCopiedSql(false), 2500);
      } else {
        setCopiedBootstrap(true);
        window.setTimeout(() => setCopiedBootstrap(false), 2500);
      }
    } catch {
      setShowSetupSql(true);
    }
  };

  const handleRecheckDatabase = async () => {
    setRecheckingSchema(true);
    setErrorMessage(null);
    try {
      const [, , readiness] = await Promise.all([
        refreshCatalog(),
        refreshAdminSession(),
        checkSupabaseAdminSchemaStatus(),
      ]);
      setSchemaMissingParts(readiness.missingParts);
    } finally {
      setRecheckingSchema(false);
    }
  };

  useEffect(() => {
    if (!isAuthProviderReady) return;
    let active = true;
    void checkSupabaseAdminSchemaStatus().then((res) => {
      if (active) {
        setSchemaMissingParts(res.missingParts);
      }
    });
    return () => {
      active = false;
    };
  }, [isAuthProviderReady]);

  useEffect(() => {
    setMode(initialMode);
    setFieldErrors({});
    setErrorMessage(null);
    setStatusMessage(null);
  }, [initialMode]);

  useEffect(() => {
    const callback = parsePasswordResetCallbackParams(
      location.search,
      location.hash,
    );
    if (callback.hasError) {
      setMode('forgot');
      setStatusMessage(null);
      setErrorMessage(callback.errorMessage);
      return;
    }
    if (location.hash.includes('type=recovery') || hasDetectedPasswordRecovery()) {
      setMode('update-password');
    }
    return onAdminAuthStateChange(
      () => undefined,
      () => {
        setMode('update-password');
        setErrorMessage(null);
        setStatusMessage(
          'Enter a new password for your Trending Picks administrator account.',
        );
      },
    );
  }, [location.hash, location.search]);

  const dashboardAccess = canAccessAdminDashboard({
    providerConfigured: isAuthProviderReady,
    isCheckingSession: isCheckingAdmin,
    adminProfile,
  });

  if (dashboardAccess.allowed && mode !== 'update-password') {
    return <Navigate to="/admin/dashboard" replace />;
  }

  const switchMode = (next: AuthViewMode) => {
    setMode(next);
    setFieldErrors({});
    setErrorMessage(null);
    setStatusMessage(null);
    setUnauthorizedDetails(null);
  };

  const handleSignIn = async (event: FormEvent) => {
    event.preventDefault();
    const validation = validateAdminLoginInput(email, password);
    if (!validation.valid) {
      setFieldErrors(validation.fieldErrors);
      setErrorMessage(
        validation.summary ?? 'Enter both your email address and password.',
      );
      setStatusMessage(null);
      setUnauthorizedDetails(null);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    setUnauthorizedDetails(null);

    try {
      await adminAuthService.signInWithEmail({
        email: validation.email,
        password,
      });
      await refreshAdminSession();
      navigate('/admin/dashboard', { replace: true });
    } catch (err) {
      if (err instanceof UnauthorizedAdminError) {
        setUnauthorizedDetails({
          authUserId: err.authUserId,
          authEmail: err.authEmail,
          missingSchemaParts: err.missingSchemaParts,
        });
      }
      setErrorMessage(
        err instanceof Error ? err.message : AUTH_SETUP_REQUIRED_MESSAGE,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (event: FormEvent) => {
    event.preventDefault();
    setFieldErrors({});
    if (!fullName.trim()) {
      setErrorMessage('Enter your full name.');
      return;
    }
    const emailValidation = validatePasswordResetEmail(email);
    if (!emailValidation.valid) {
      setFieldErrors({ email: emailValidation.error });
      setErrorMessage(emailValidation.error ?? 'Enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setFieldErrors({ password: 'Password must be at least 6 characters.' });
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
      const result = await adminAuthService.registerAccount({
        fullName,
        email: emailValidation.email,
        password,
      });
      setPassword('');
      setConfirmPassword('');
      setMode('login');
      setStatusMessage(
        result.needsEmailConfirmation
          ? 'User account created! Confirm your email address, then sign in via User Account to browse or submit an Admin access request for Website Owner review.'
          : 'User account created! Normal accounts start with User access; you can sign in via User Account to submit an Admin access request for Website Owner review.',
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : AUTH_SETUP_REQUIRED_MESSAGE,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (event: FormEvent) => {
    event.preventDefault();
    const validation = validatePasswordResetEmail(email);
    if (!validation.valid) {
      setFieldErrors({ email: validation.error });
      setErrorMessage(
        validation.error ?? 'Enter the administrator email address for your account.',
      );
      setStatusMessage(null);
      return;
    }

    setFieldErrors({});
    if (!isAuthProviderReady) {
      setErrorMessage(null);
      setStatusMessage(
        'Password reset is currently UI-only. Connect your new Supabase authentication backend to send password recovery emails.',
      );
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const redirectTo = resolvePasswordResetRedirectUrl();
      await adminAuthService.requestPasswordReset(validation.email, redirectTo);
      setStatusMessage(
        'If an account matches that email, a password reset link has been sent.',
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to send reset email.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdatePassword = async (event: FormEvent) => {
    event.preventDefault();
    setFieldErrors({});
    const passwordCheck = validateNewPasswordPair(password, confirmPassword);
    if (!passwordCheck.valid) {
      if (passwordCheck.fieldErrors.password) {
        setFieldErrors({ password: passwordCheck.fieldErrors.password });
      }
      setErrorMessage(
        passwordCheck.summary ?? 'New password must be at least 6 characters.',
      );
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await adminAuthService.updatePassword(password);
      await refreshAdminSession();
      setPassword('');
      setConfirmPassword('');
      setMode('login');
      setStatusMessage(
        'Password updated successfully. Log in with your new password.',
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : AUTH_SETUP_REQUIRED_MESSAGE,
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="min-h-[75vh] bg-[#F3F4F6] py-8 sm:py-12 px-4 sm:px-6 flex items-center justify-center">
      <div className="w-full max-w-md bg-white rounded-2xl border border-gray-200 shadow-sm p-5 sm:p-8">
        {/* Trending Picks Branding Header */}
        <div className="flex items-center gap-3 pb-5 border-b border-gray-100">
          <BrandMark className="w-10 h-10 shrink-0" />
          <div className="min-w-0">
            <p className="text-base font-extrabold tracking-tight text-[#171A2C] leading-none">
              Trending <span className="text-[#F4A62A]">Picks</span>
            </p>
            <p className="text-[11px] font-medium text-[#6B7280] mt-1">
              Discover. Explore. Shop.
            </p>
          </div>
        </div>

        {/* Page Heading */}
        <div className="mt-5">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#171A2C]">
            {mode === 'forgot'
              ? 'Reset Password'
              : mode === 'register'
                ? 'Create User Account'
                : mode === 'update-password'
                  ? 'Set New Password'
                  : 'Admin Login'}
          </h1>
          <p className="text-xs sm:text-sm text-[#4B5563] mt-1">
            {mode === 'forgot'
              ? 'Enter your account email address for password recovery instructions.'
              : mode === 'register'
                ? 'New registrations create standard User accounts for browsing and shopping. To become an Admin, submit an Admin request from your User Account for Website Owner approval.'
                : mode === 'update-password'
                  ? 'Choose a new password for your Trending Picks account.'
                  : 'Sign in as the Website Owner or an Owner-approved Admin to manage Trending Picks.'}
          </p>
        </div>

        {/* Setup-Required Banner until new Supabase Auth backend is configured */}
        {!isAuthProviderReady && (
          <div
            data-testid="auth-setup-required-banner"
            role="status"
            className="mt-4 rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950 flex items-start gap-2.5"
          >
            <ShieldAlert
              className="w-4 h-4 shrink-0 mt-0.5 text-[#D98207]"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-bold text-[#171A2C]">
                Authentication Setup Required
              </p>
              <p className="leading-relaxed text-amber-900">
                No authentication provider or database is connected yet. Connect
                your new Supabase project to enable administrator login and
                Admin Dashboard access.
              </p>
            </div>
          </div>
        )}

        {/* Schema-Migration Banner when Supabase is connected but tables 001-003 are not run yet */}
        {isAuthProviderReady && effectiveSchemaMissing && (
          <div
            data-testid="schema-setup-required-banner"
            role="status"
            className="mt-4 rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950 space-y-2.5"
          >
            <div className="flex items-start gap-2.5">
              <Database
                className="w-4 h-4 shrink-0 mt-0.5 text-[#D98207]"
                aria-hidden="true"
              />
              <div className="space-y-1 min-w-0">
                <p className="font-bold text-[#171A2C]">
                  Database SQL Setup Required
                </p>
                <p className="leading-relaxed text-amber-900">
                  Supabase Auth is connected, but required database tables/columns are missing
                  {schemaMissingParts.length > 0
                    ? ` (${schemaMissingParts.join(', ')})`
                    : ''}
                  . Run <span className="font-semibold">supabase/setup_complete.sql</span>{' '}
                  (or <span className="font-semibold">005_owner_controlled_admin_approvals.sql</span>) in your Supabase SQL Editor, then verify your Owner account.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => void handleCopySql(setupCompleteSql, 'setup')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#171A2C] text-white text-[11px] font-bold hover:bg-[#242942] cursor-pointer"
              >
                {copiedSql ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {copiedSql ? 'Copied Setup SQL' : 'Copy Complete Setup SQL'}
              </button>

              <button
                type="button"
                onClick={() => setShowSetupSql((prev) => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white text-[#171A2C] text-[11px] font-semibold hover:bg-amber-100/60 cursor-pointer"
              >
                {showSetupSql ? 'Hide SQL Steps' : 'View SQL Steps'}
              </button>

              <button
                type="button"
                disabled={recheckingSchema}
                onClick={() => void handleRecheckDatabase()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white text-[#171A2C] text-[11px] font-semibold hover:bg-amber-100/60 disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3 h-3 ${recheckingSchema ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {recheckingSchema ? 'Checking...' : 'Re-check DB'}
              </button>
            </div>

            {showSetupSql && (
              <div className="rounded-lg bg-white border border-amber-200 p-3 space-y-2.5 text-[11px] text-[#171A2C]">
                <p className="font-semibold">
                  1. Paste <span className="font-mono">setup_complete.sql</span> into Supabase SQL Editor and click Run.
                </p>
                <textarea
                  readOnly
                  aria-label="Complete Supabase SQL setup script"
                  value={setupCompleteSql}
                  rows={5}
                  className="w-full font-mono text-[10px] bg-[#F3F4F6] border border-gray-200 rounded p-2 text-[#171A2C]"
                />
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">
                    2. Authorize the website owner as Admin with this SQL:
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopySql(bootstrapSqlSnippet, 'bootstrap')
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#F4A62A] text-[#171A2C] font-bold hover:bg-[#DF931A] cursor-pointer shrink-0"
                  >
                    {copiedBootstrap ? (
                      <Check className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3 h-3" aria-hidden="true" />
                    )}
                    {copiedBootstrap ? 'Copied' : 'Copy Promote SQL'}
                  </button>
                </div>
                <pre className="w-full overflow-x-auto font-mono text-[10px] bg-[#F3F4F6] border border-gray-200 rounded p-2 text-[#171A2C]">
                  {bootstrapSqlSnippet}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Notice when visitor was redirected from protected Admin Dashboard */}
        {redirectState?.from && !errorMessage && !statusMessage && (
          <div
            data-testid="protected-route-notice"
            role="status"
            className="mt-3 rounded-xl bg-[#F3F4F6] border border-gray-200 px-3.5 py-2.5 text-xs text-[#171A2C] flex items-start gap-2"
          >
            <Lock className="w-3.5 h-3.5 text-[#D98207] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {redirectState.reason === 'unauthorized_user' ? (
                <>
                  Access denied: standard <span className="font-semibold">User</span>{' '}
                  accounts cannot open <span className="font-semibold">{redirectState.from}</span>.{' '}
                  <Link to="/account" className="font-semibold text-[#D98207] underline">
                    Request Admin approval in My Account
                  </Link>
                  .
                </>
              ) : (
                <>
                  An Owner or Owner-approved Admin session is required to open{' '}
                  <span className="font-semibold">{redirectState.from}</span>.
                </>
              )}
            </span>
          </div>
        )}

        {statusMessage && (
          <div
            role="status"
            className="mt-4 rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-900 flex items-start gap-2.5"
          >
            <CheckCircle2
              className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700"
              aria-hidden="true"
            />
            <span>{statusMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div
            data-testid="login-error-alert"
            role="alert"
            className="mt-4 rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs font-medium text-red-800 flex items-start gap-2"
          >
            <AlertCircle
              className="w-4 h-4 shrink-0 mt-0.5 text-red-700"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </div>
        )}

        {unauthorizedDetails && (
          <div
            data-testid="unauthorized-diagnostic-card"
            role="note"
            className="mt-3 rounded-xl bg-[#F3F4F6] border border-gray-200 p-3.5 text-xs text-[#171A2C] space-y-2"
          >
            <p className="font-bold">
              {unauthorizedDetails.authEmail} has standard User access only and does not
              hold Owner or approved Admin privileges.
            </p>
            {unauthorizedDetails.missingSchemaParts.length > 0 && (
              <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                Incomplete SQL setup detected ({unauthorizedDetails.missingSchemaParts.join(', ')}). Run{' '}
                <span className="font-mono font-semibold">
                  supabase/migrations/005_owner_controlled_admin_approvals.sql
                </span>{' '}
                (or <span className="font-mono font-semibold">supabase/setup_complete.sql</span>) in Supabase SQL Editor.
              </p>
            )}
            <p className="text-[11px] text-[#4B5563]">
              Need Admin access? Sign in via your{' '}
              <Link to="/account" className="font-semibold text-[#D98207] underline">
                User Account page
              </Link>{' '}
              to submit an Admin request for Website Owner approval.
            </p>
          </div>
        )}

        {mode === 'login' && (
          <form
            noValidate
            onSubmit={(e) => void handleSignIn(e)}
            className="mt-5 space-y-4"
          >
            <div>
              <label
                htmlFor="admin-login-email"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                Email Address
              </label>
              <input
                id="admin-login-email"
                name="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({ ...prev, email: undefined }));
                  }
                }}
                placeholder="admin@trendingpicks.com"
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={
                  fieldErrors.email ? 'admin-login-email-error' : undefined
                }
                className={`w-full h-11 px-3.5 text-sm bg-white border rounded-lg focus:outline-none ${
                  fieldErrors.email
                    ? 'border-red-500 focus:border-red-600'
                    : 'border-gray-300 focus:border-[#171A2C]'
                }`}
              />
              {fieldErrors.email && (
                <p
                  id="admin-login-email-error"
                  className="mt-1 text-xs font-medium text-red-700"
                >
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="admin-login-password"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="admin-login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                  placeholder="Enter your password"
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={
                    fieldErrors.password ? 'admin-login-password-error' : undefined
                  }
                  className={`w-full h-11 pl-3.5 pr-11 text-sm bg-white border rounded-lg focus:outline-none ${
                    fieldErrors.password
                      ? 'border-red-500 focus:border-red-600'
                      : 'border-gray-300 focus:border-[#171A2C]'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 inline-flex items-center justify-center rounded-md text-[#6B7280] hover:text-[#171A2C] cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {fieldErrors.password && (
                <p
                  id="admin-login-password-error"
                  className="mt-1 text-xs font-medium text-red-700"
                >
                  {fieldErrors.password}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => switchMode('forgot')}
                className="font-semibold text-[#171A2C] hover:text-[#D98207] underline-offset-2 hover:underline cursor-pointer"
              >
                Forgot Password?
              </button>
              <Link
                to="/admin/register"
                className="font-semibold text-[#D98207] hover:underline"
              >
                Register Account
              </Link>
            </div>

            <Button
              type="submit"
              variant="accent"
              size="lg"
              disabled={submitting}
              className="w-full font-bold h-11"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Logging in...</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" aria-hidden="true" />
                  <span>Login</span>
                </>
              )}
            </Button>
          </form>
        )}

        {mode === 'forgot' && (
          <form
            noValidate
            onSubmit={(e) => void handleForgotPassword(e)}
            className="mt-5 space-y-4"
          >
            <div>
              <label
                htmlFor="admin-reset-email"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                Email Address
              </label>
              <input
                id="admin-reset-email"
                name="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({ ...prev, email: undefined }));
                  }
                }}
                placeholder="admin@trendingpicks.com"
                aria-invalid={Boolean(fieldErrors.email)}
                className={`w-full h-11 px-3.5 text-sm bg-white border rounded-lg focus:outline-none ${
                  fieldErrors.email
                    ? 'border-red-500 focus:border-red-600'
                    : 'border-gray-300 focus:border-[#171A2C]'
                }`}
              />
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-[#6B7280]">
                {isAuthProviderReady ? 'Supabase recovery email' : 'UI preview only'}
              </span>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-semibold text-[#171A2C] hover:text-[#D98207] hover:underline cursor-pointer"
              >
                Back to Admin Login
              </button>
            </div>

            <Button
              type="submit"
              variant="accent"
              size="lg"
              disabled={submitting}
              className="w-full font-bold h-11"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Sending Link...</span>
                </>
              ) : (
                <>
                  <KeyRound className="w-4 h-4" aria-hidden="true" />
                  <span>Send Reset Link</span>
                </>
              )}
            </Button>
          </form>
        )}

        {mode === 'register' && (
          <form
            noValidate
            onSubmit={(e) => void handleRegister(e)}
            className="mt-5 space-y-4"
          >
            <div>
              <label
                htmlFor="admin-register-name"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                Full Name
              </label>
              <input
                id="admin-register-name"
                type="text"
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
                className="w-full h-11 px-3.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
              />
            </div>

            <div>
              <label
                htmlFor="admin-register-email"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                Email Address
              </label>
              <input
                id="admin-register-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@trendingpicks.com"
                className="w-full h-11 px-3.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
              />
            </div>

            <div>
              <label
                htmlFor="admin-register-password"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                Password
              </label>
              <input
                id="admin-register-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full h-11 px-3.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
              />
            </div>

            <div>
              <label
                htmlFor="admin-register-confirm"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                Confirm Password
              </label>
              <input
                id="admin-register-confirm"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full h-11 px-3.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
              />
            </div>

            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="text-[#4B5563] hover:text-[#171A2C] cursor-pointer"
              >
                {showPassword ? 'Hide passwords' : 'Show passwords'}
              </button>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-semibold text-[#171A2C] hover:underline cursor-pointer"
              >
                Back to Admin Login
              </button>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={submitting}
              className="w-full font-bold h-11"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Submitting...</span>
                </>
              ) : (
                <>
                  <UserPlus className="w-4 h-4" aria-hidden="true" />
                  <span>Create Account</span>
                </>
              )}
            </Button>
          </form>
        )}

        {mode === 'update-password' && (
          <form
            noValidate
            onSubmit={(e) => void handleUpdatePassword(e)}
            className="mt-5 space-y-4"
          >
            <div>
              <label
                htmlFor="admin-new-password"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                New Password
              </label>
              <input
                id="admin-new-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full h-11 px-3.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
              />
            </div>

            <div>
              <label
                htmlFor="admin-confirm-new-password"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                Confirm New Password
              </label>
              <input
                id="admin-confirm-new-password"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full h-11 px-3.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
              />
            </div>

            <Button
              type="submit"
              variant="accent"
              size="lg"
              disabled={submitting}
              className="w-full font-bold h-11"
            >
              {submitting ? 'Saving...' : 'Update Password'}
            </Button>
          </form>
        )}

        <div className="mt-6 pt-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs">
          <Link
            to="/"
            className="font-semibold text-[#4B5563] hover:text-[#171A2C] transition-colors"
          >
            ← Return to Storefront
          </Link>
          <Link
            to="/account"
            className="font-semibold text-[#D98207] hover:underline"
          >
            User Account &amp; Admin Request →
          </Link>
        </div>
      </div>
    </section>
  );
}
