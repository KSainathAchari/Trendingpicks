import { ArrowRight, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';
import { useCatalog } from '../context/CatalogContext';
import { isAuthUserEmailConfirmed } from '../services/adminAuthService';
import { fetchOwnProfileFullName } from '../services/customerService';
import {
  parseAuthConfirmationRedirectParams,
  resolveWelcomeDisplayName,
} from '../utils/welcomeDisplay';

interface ScopedProfileNameState {
  userId: string;
  fullName: string | null;
}

export function WelcomePage() {
  const { authUser, adminProfile, isCheckingAdmin } = useCatalog();
  const location = useLocation();
  const [scopedProfile, setScopedProfile] =
    useState<ScopedProfileNameState | null>(null);

  const authUserId = authUser?.id ?? null;
  const isConfirmedUser = isAuthUserEmailConfirmed(authUser);
  const redirectState = parseAuthConfirmationRedirectParams(
    location.search,
    location.hash,
  );

  useEffect(() => {
    if (
      authUser &&
      isConfirmedUser &&
      redirectState.hasAuthCallbackParams &&
      !redirectState.hasError &&
      typeof window !== 'undefined' &&
      window.history?.replaceState
    ) {
      window.history.replaceState(null, '', '/welcome');
    }
  }, [
    authUser,
    isConfirmedUser,
    redirectState.hasAuthCallbackParams,
    redirectState.hasError,
  ]);

  useEffect(() => {
    if (!authUserId || !isConfirmedUser) {
      setScopedProfile(null);
      return;
    }

    let active = true;
    void fetchOwnProfileFullName(authUserId)
      .then((fullName) => {
        if (active) {
          setScopedProfile({ userId: authUserId, fullName });
        }
      })
      .catch(() => {
        if (active) {
          setScopedProfile({ userId: authUserId, fullName: null });
        }
      });

    return () => {
      active = false;
    };
  }, [authUserId, isConfirmedUser]);

  if (redirectState.hasError) {
    return (
      <Navigate
        to="/account"
        state={{ authNotice: redirectState.errorMessage }}
        replace
      />
    );
  }

  if (isCheckingAdmin && !authUser) {
    return (
      <section
        aria-label="Verifying customer session"
        className="min-h-[68vh] bg-white flex items-center justify-center px-4 sm:px-6 py-16"
      >
        <div className="flex items-center gap-2.5 text-sm font-medium text-[#4B5563]">
          <Loader2
            className="w-5 h-5 animate-spin text-[#F4A62A]"
            aria-hidden="true"
          />
          <span>Checking your account session...</span>
        </div>
      </section>
    );
  }

  if (!authUser) {
    return <Navigate to="/account" replace />;
  }

  if (!isConfirmedUser) {
    return (
      <Navigate
        to="/account"
        state={{
          authNotice:
            'Please confirm your email address using the verification link sent to your inbox before continuing.',
        }}
        replace
      />
    );
  }

  const verifiedProfileFullName =
    scopedProfile && scopedProfile.userId === authUser.id
      ? scopedProfile.fullName
      : null;

  const customerDisplayName = resolveWelcomeDisplayName({
    authUser,
    profileFullName: verifiedProfileFullName,
    adminProfile,
  });

  return (
    <section
      data-testid="customer-welcome-page"
      className="min-h-[68vh] bg-white flex items-center justify-center px-4 sm:px-6 lg:px-8 py-12 sm:py-20"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-gray-200 bg-white shadow-sm px-6 py-10 sm:px-12 sm:py-14 text-center">
        <div className="mx-auto flex justify-center">
          <BrandMark className="w-12 h-12 sm:w-14 sm:h-14" />
        </div>

        <div className="mt-6 space-y-3 sm:space-y-4">
          {customerDisplayName && (
            <p
              data-testid="welcome-customer-greeting"
              className="text-lg sm:text-xl text-[#4B5563] leading-snug"
            >
              Hello,{' '}
              <strong
                data-testid="welcome-customer-name"
                className="font-extrabold text-[#171A2C]"
              >
                {customerDisplayName}
              </strong>
            </p>
          )}

          <h1
            data-testid="welcome-heading"
            className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-[#171A2C] text-balance leading-[1.15]"
          >
            Welcome to <span className="text-[#F4A62A]">Trending Picks</span>!
          </h1>

          <p
            data-testid="welcome-tagline"
            className="text-sm sm:text-base font-medium tracking-wide text-[#4B5563]"
          >
            Discover. Explore. Shop.
          </p>
        </div>

        <div className="mt-8 flex justify-center">
          <Link
            to="/"
            data-testid="welcome-shop-now-btn"
            className="inline-flex items-center justify-center gap-2 h-11 px-7 rounded-lg bg-[#F4A62A] hover:bg-[#E09418] text-[#171A2C] text-sm font-bold shadow-xs transition-all duration-150 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C] whitespace-nowrap"
          >
            <span>Shop Now</span>
            <ArrowRight className="w-4 h-4 stroke-[2.2]" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
