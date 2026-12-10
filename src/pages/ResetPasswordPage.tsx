import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldAlert,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';
import { Button } from '../components/Button';
import { useCatalog } from '../context/CatalogContext';
import {
  AUTH_SETUP_REQUIRED_MESSAGE,
  adminAuthService,
  clearDetectedPasswordRecovery,
  hasDetectedPasswordRecovery,
  onAdminAuthStateChange,
  resolvePasswordResetRedirectUrl,
} from '../services/adminAuthService';
import { validatePasswordResetEmail } from '../utils/adminAuthValidation';
import {
  MIN_PASSWORD_LENGTH,
  parsePasswordResetCallbackParams,
  validateNewPasswordPair,
  type PasswordValidationFieldErrors,
} from '../utils/passwordReset';

type RecoveryStage = 'verifying' | 'ready' | 'success' | 'invalid';

export function ResetPasswordPage() {
  const { dataMode, authUser, adminProfile, isCheckingAdmin, refreshAdminSession } =
    useCatalog();

  const initialCallbackRef = useRef(
    typeof window !== 'undefined'
      ? parsePasswordResetCallbackParams(
          window.location.search,
          window.location.hash,
        )
      : parsePasswordResetCallbackParams('', ''),
  );
  const callbackInfo = initialCallbackRef.current;

  const [stage, setStage] = useState<RecoveryStage>(() => {
    if (callbackInfo.hasError) return 'invalid';
    if (hasDetectedPasswordRecovery()) return 'ready';
    return 'verifying';
  });

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<PasswordValidationFieldErrors>(
    {},
  );

  const [resetEmail, setResetEmail] = useState('');
  const [resetEmailError, setResetEmailError] = useState<string | null>(null);
  const [requestStatusMessage, setRequestStatusMessage] = useState<string | null>(
    null,
  );

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    callbackInfo.hasError ? callbackInfo.errorMessage : null,
  );

  const isAuthProviderReady =
    dataMode === 'supabase' && adminAuthService.isConfigured();

  // Detect Supabase PASSWORD_RECOVERY event (both early module capture and live listener)
  useEffect(() => {
    if (callbackInfo.hasError) {
      setStage('invalid');
      setErrorMessage(callbackInfo.errorMessage);
      return;
    }

    if (hasDetectedPasswordRecovery()) {
      setStage((prev) => (prev === 'success' ? prev : 'ready'));
    }

    const unsubscribe = onAdminAuthStateChange(
      (event) => {
        if (event === 'PASSWORD_RECOVERY') {
          setErrorMessage(null);
          setStage((prev) => (prev === 'success' ? prev : 'ready'));
        }
      },
      () => {
        setErrorMessage(null);
        setStage((prev) => (prev === 'success' ? prev : 'ready'));
      },
    );

    return unsubscribe;
  }, [callbackInfo.errorMessage, callbackInfo.hasError]);

  // Resolve PKCE / hash recovery verification or transition expired/missing links to 'invalid'
  useEffect(() => {
    if (stage === 'ready' || stage === 'success') {
      if (
        stage === 'ready' &&
        callbackInfo.hasAuthExchangeParams &&
        typeof window !== 'undefined' &&
        window.history?.replaceState
      ) {
        window.history.replaceState(null, '', '/reset-password');
      }
      return;
    }

    if (callbackInfo.hasError) {
      setStage('invalid');
      return;
    }

    if (!isAuthProviderReady) {
      setStage('invalid');
      return;
    }

    if (hasDetectedPasswordRecovery()) {
      setStage('ready');
      return;
    }

    if (callbackInfo.hasRecoveryType && authUser) {
      setStage('ready');
      return;
    }

    const waitMs = callbackInfo.hasAuthExchangeParams ? 2200 : 350;
    const timer = window.setTimeout(() => {
      if (hasDetectedPasswordRecovery()) {
        setStage('ready');
        return;
      }
      if (!isCheckingAdmin) {
        if (callbackInfo.hasRecoveryType && authUser) {
          setStage('ready');
        } else {
          setStage('invalid');
        }
      }
    }, waitMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    authUser,
    callbackInfo.hasAuthExchangeParams,
    callbackInfo.hasError,
    callbackInfo.hasRecoveryType,
    isAuthProviderReady,
    isCheckingAdmin,
    stage,
  ]);

  // Once initial auth check completes after timeout, finalize invalid state if no recovery session arrived
  useEffect(() => {
    if (stage !== 'verifying' || isCheckingAdmin || callbackInfo.hasAuthExchangeParams) {
      return;
    }
    if (hasDetectedPasswordRecovery()) {
      setStage('ready');
      return;
    }
    setStage('invalid');
  }, [callbackInfo.hasAuthExchangeParams, isCheckingAdmin, stage]);

  const handleUpdatePassword = async (event: FormEvent) => {
    event.preventDefault();
    const validation = validateNewPasswordPair(password, confirmPassword);
    if (!validation.valid) {
      setFieldErrors(validation.fieldErrors);
      setErrorMessage(
        validation.summary ??
          `Password must be at least ${MIN_PASSWORD_LENGTH} characters and match confirmation.`,
      );
      return;
    }

    setFieldErrors({});
    setErrorMessage(null);
    setSubmitting(true);

    try {
      await adminAuthService.updatePassword(password);
      await refreshAdminSession({ silent: true });
      setPassword('');
      setConfirmPassword('');
      setStage('success');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : AUTH_SETUP_REQUIRED_MESSAGE;
      setErrorMessage(message);
      const lower = message.toLowerCase();
      if (
        lower.includes('expired') ||
        lower.includes('invalid') ||
        lower.includes('missing')
      ) {
        clearDetectedPasswordRecovery();
        setStage('invalid');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestNewLink = async (event: FormEvent) => {
    event.preventDefault();
    const validation = validatePasswordResetEmail(resetEmail);
    if (!validation.valid) {
      setResetEmailError(
        validation.error ?? 'Enter a valid email address for your account.',
      );
      setRequestStatusMessage(null);
      return;
    }

    setResetEmailError(null);
    setErrorMessage(null);
    setRequestStatusMessage(null);

    if (!isAuthProviderReady) {
      setErrorMessage(AUTH_SETUP_REQUIRED_MESSAGE);
      return;
    }

    setSubmitting(true);
    try {
      const redirectTo = resolvePasswordResetRedirectUrl();
      await adminAuthService.requestPasswordReset(validation.email, redirectTo);
      setRequestStatusMessage(
        'If an account matches that email address, a new password reset link has been sent to your inbox.',
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unable to send password reset email. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const loginDestination = adminProfile ? '/admin/login' : '/account';
  const loginButtonLabel = adminProfile
    ? 'Return to Admin Login'
    : 'Return to Sign In';

  return (
    <section
      data-testid="reset-password-page"
      className="min-h-[75vh] bg-[#F3F4F6] py-8 sm:py-12 px-4 sm:px-6 flex items-center justify-center"
    >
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

        <div className="mt-5">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#171A2C]">
            {stage === 'success'
              ? 'Password Updated'
              : stage === 'invalid'
                ? 'Reset Your Password'
                : 'Set New Password'}
          </h1>
          <p className="text-xs sm:text-sm text-[#4B5563] mt-1">
            {stage === 'verifying'
              ? 'Verifying your secure password recovery session...'
              : stage === 'success'
                ? 'Your Trending Picks password has been updated securely.'
                : stage === 'invalid'
                  ? 'Enter your email address to receive a fresh password reset link.'
                  : 'Create a strong new password for your Trending Picks account.'}
          </p>
        </div>

        {!isAuthProviderReady && (
          <div
            role="status"
            className="mt-4 rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950 flex items-start gap-2.5"
          >
            <ShieldAlert
              className="w-4 h-4 shrink-0 mt-0.5 text-[#D98207]"
              aria-hidden="true"
            />
            <span>
              Authentication is currently unavailable. Please connect Supabase
              before resetting your password.
            </span>
          </div>
        )}

        {requestStatusMessage && (
          <div
            data-testid="reset-link-sent-alert"
            role="status"
            className="mt-4 rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-900 flex items-start gap-2.5"
          >
            <CheckCircle2
              className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700"
              aria-hidden="true"
            />
            <span>{requestStatusMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div
            data-testid="reset-password-error-alert"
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

        {stage === 'verifying' && (
          <div
            data-testid="reset-password-verifying"
            className="py-10 flex flex-col items-center justify-center gap-3 text-center"
          >
            <Loader2
              className="w-6 h-6 animate-spin text-[#F4A62A]"
              aria-hidden="true"
            />
            <p className="text-xs sm:text-sm font-medium text-[#4B5563]">
              Validating your recovery link...
            </p>
          </div>
        )}

        {stage === 'ready' && (
          <form
            noValidate
            data-testid="reset-password-form"
            onSubmit={(e) => void handleUpdatePassword(e)}
            className="mt-5 space-y-4"
          >
            <div>
              <label
                htmlFor="reset-new-password"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                New Password
              </label>
              <div className="relative">
                <input
                  id="reset-new-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                  placeholder={`Minimum ${MIN_PASSWORD_LENGTH} characters`}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={
                    fieldErrors.password ? 'reset-new-password-error' : undefined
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
                  id="reset-new-password-error"
                  className="mt-1 text-xs font-medium text-red-700"
                >
                  {fieldErrors.password}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="reset-confirm-password"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                Confirm New Password
              </label>
              <div className="relative">
                <input
                  id="reset-confirm-password"
                  name="confirmPassword"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (fieldErrors.confirmPassword) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        confirmPassword: undefined,
                      }));
                    }
                  }}
                  placeholder="Re-enter your new password"
                  aria-invalid={Boolean(fieldErrors.confirmPassword)}
                  aria-describedby={
                    fieldErrors.confirmPassword
                      ? 'reset-confirm-password-error'
                      : undefined
                  }
                  className={`w-full h-11 pl-3.5 pr-11 text-sm bg-white border rounded-lg focus:outline-none ${
                    fieldErrors.confirmPassword
                      ? 'border-red-500 focus:border-red-600'
                      : 'border-gray-300 focus:border-[#171A2C]'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={
                    showConfirmPassword
                      ? 'Hide confirm password'
                      : 'Show confirm password'
                  }
                  aria-pressed={showConfirmPassword}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 inline-flex items-center justify-center rounded-md text-[#6B7280] hover:text-[#171A2C] cursor-pointer"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {fieldErrors.confirmPassword && (
                <p
                  id="reset-confirm-password-error"
                  className="mt-1 text-xs font-medium text-red-700"
                >
                  {fieldErrors.confirmPassword}
                </p>
              )}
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
                  <span>Updating Password...</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" aria-hidden="true" />
                  <span>Update Password</span>
                </>
              )}
            </Button>
          </form>
        )}

        {stage === 'success' && (
          <div
            data-testid="reset-password-success"
            className="mt-5 space-y-4"
          >
            <div
              role="status"
              className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-xs sm:text-sm text-emerald-950 flex items-start gap-2.5"
            >
              <CheckCircle2
                className="w-5 h-5 shrink-0 mt-0.5 text-emerald-700"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="font-bold">
                  Your password has been updated successfully.
                </p>
                <p className="text-xs text-emerald-900 leading-relaxed">
                  You can now return to your account login page and sign in
                  using your new password.
                </p>
              </div>
            </div>

            <Link
              to={loginDestination}
              data-testid="reset-return-login-btn"
              className="w-full inline-flex items-center justify-center gap-2 h-11 px-5 rounded-lg bg-[#F4A62A] hover:bg-[#E09418] text-[#171A2C] text-sm font-bold transition-colors"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>{loginButtonLabel}</span>
            </Link>
          </div>
        )}

        {stage === 'invalid' && (
          <div
            data-testid="reset-password-request-panel"
            className="mt-4 space-y-4"
          >
            {!callbackInfo.hasError && !errorMessage && (
              <div
                role="status"
                className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950 flex items-start gap-2.5"
              >
                <KeyRound
                  className="w-4 h-4 shrink-0 mt-0.5 text-[#D98207]"
                  aria-hidden="true"
                />
                <span>
                  This password reset link is invalid, has expired, or was
                  already used. Request a new password reset link below.
                </span>
              </div>
            )}

            <form
              noValidate
              onSubmit={(e) => void handleRequestNewLink(e)}
              className="space-y-4"
            >
              <div>
                <label
                  htmlFor="reset-request-email"
                  className="block text-xs font-semibold text-[#171A2C] mb-1.5"
                >
                  Account Email Address
                </label>
                <input
                  id="reset-request-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  value={resetEmail}
                  onChange={(e) => {
                    setResetEmail(e.target.value);
                    if (resetEmailError) setResetEmailError(null);
                  }}
                  placeholder="you@example.com"
                  aria-invalid={Boolean(resetEmailError)}
                  className={`w-full h-11 px-3.5 text-sm bg-white border rounded-lg focus:outline-none ${
                    resetEmailError
                      ? 'border-red-500 focus:border-red-600'
                      : 'border-gray-300 focus:border-[#171A2C]'
                  }`}
                />
                {resetEmailError && (
                  <p className="mt-1 text-xs font-medium text-red-700">
                    {resetEmailError}
                  </p>
                )}
              </div>

              <Button
                type="submit"
                variant="accent"
                size="lg"
                disabled={submitting || !isAuthProviderReady}
                className="w-full font-bold h-11"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Sending Reset Link...</span>
                  </>
                ) : (
                  <>
                    <Mail className="w-4 h-4" aria-hidden="true" />
                    <span>Send New Reset Link</span>
                  </>
                )}
              </Button>
            </form>
          </div>
        )}

        <div className="mt-6 pt-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs">
          <Link
            to="/account"
            className="font-semibold text-[#4B5563] hover:text-[#171A2C] transition-colors"
          >
            ← User Sign In
          </Link>
          <Link
            to="/admin/login"
            className="font-semibold text-[#D98207] hover:underline"
          >
            Owner &amp; Admin Login →
          </Link>
        </div>
      </div>
    </section>
  );
}
