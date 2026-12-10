import { Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useCatalog } from '../../context/CatalogContext';
import { canAccessAdminDashboard } from '../../utils/adminAuthValidation';

interface ProtectedAdminRouteProps {
  children: ReactNode;
}

export function ProtectedAdminRoute({ children }: ProtectedAdminRouteProps) {
  const { dataMode, authUser, adminProfile, isCheckingAdmin } = useCatalog();
  const location = useLocation();

  const access = canAccessAdminDashboard({
    providerConfigured: dataMode === 'supabase',
    isCheckingSession: isCheckingAdmin,
    adminProfile,
  });

  if (access.status === 'loading') {
    return (
      <section
        aria-live="polite"
        className="min-h-[65vh] bg-[#F3F4F6] flex items-center justify-center px-4"
      >
        <div className="bg-white border border-gray-200 rounded-2xl px-6 py-5 shadow-xs flex items-center gap-3 text-sm font-semibold text-[#171A2C]">
          <Loader2
            className="w-4 h-4 animate-spin text-[#F4A62A]"
            aria-hidden="true"
          />
          <span>Verifying administrator session...</span>
        </div>
      </section>
    );
  }

  if (!access.allowed) {
    return (
      <Navigate
        to="/admin/login"
        replace
        state={{
          from: location.pathname,
          reason:
            access.status === 'unauthenticated' && authUser
              ? 'unauthorized_user'
              : access.status,
        }}
      />
    );
  }

  return <>{children}</>;
}
