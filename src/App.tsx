import { Suspense, lazy, useEffect } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { ProtectedAdminRoute } from './components/auth/ProtectedAdminRoute';
import { WishlistDrawer } from './components/WishlistDrawer';
import { CatalogProvider } from './context/CatalogContext';
import { WishlistProvider } from './context/WishlistContext';
import { HomePage } from './pages/HomePage';
import {
  hasDetectedPasswordRecovery,
  onAdminAuthStateChange,
} from './services/adminAuthService';

const CategoriesPage = lazy(() =>
  import('./pages/CategoriesPage').then((m) => ({ default: m.CategoriesPage })),
);
const ProductDetailsPage = lazy(() =>
  import('./pages/ProductDetailsPage').then((m) => ({ default: m.ProductDetailsPage })),
);
const CustomerAccountPage = lazy(() =>
  import('./pages/CustomerAccountPage').then((m) => ({ default: m.CustomerAccountPage })),
);
const WelcomePage = lazy(() =>
  import('./pages/WelcomePage').then((m) => ({ default: m.WelcomePage })),
);
const AdminLoginPage = lazy(() =>
  import('./pages/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage })),
);
const AdminDashboardPage = lazy(() =>
  import('./pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })),
);
const ResetPasswordPage = lazy(() =>
  import('./pages/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
);

function RouteLoadingFallback() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
      <div className="animate-pulse space-y-5">
        <div className="h-7 w-48 rounded-lg bg-[#F3F4F6]" />
        <div className="h-64 w-full rounded-2xl bg-[#F3F4F6]" />
      </div>
    </div>
  );
}

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const target = document.getElementById(hash.slice(1));
      if (target) {
        target.scrollIntoView({ behavior: 'smooth' });
        return;
      }
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

function PasswordRecoveryRedirector() {
  const { pathname, hash, search } = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const isOnResetRoute =
      pathname === '/reset-password' || pathname === '/admin/reset-password';
    if (isOnResetRoute) return;

    const hashOrSearchHasRecovery =
      hash.includes('type=recovery') || search.includes('type=recovery');

    if (hasDetectedPasswordRecovery() || hashOrSearchHasRecovery) {
      navigate(
        {
          pathname: '/reset-password',
          search,
          hash,
        },
        { replace: true },
      );
      return;
    }

    return onAdminAuthStateChange(
      () => undefined,
      () => {
        navigate('/reset-password', { replace: true });
      },
    );
  }, [hash, navigate, pathname, search]);

  return null;
}

export default function App() {
  return (
    <CatalogProvider>
      <WishlistProvider>
        <BrowserRouter>
          <ScrollToTop />
          <PasswordRecoveryRedirector />
          <div className="min-h-screen flex flex-col bg-white text-[#171A2C]">
            <Header />
            <main className="flex-1">
              <Suspense fallback={<RouteLoadingFallback />}>
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/categories" element={<CategoriesPage />} />
                  <Route path="/categories/:slug" element={<CategoriesPage />} />
                  <Route path="/product/:slug" element={<ProductDetailsPage />} />
                  <Route
                    path="/admin"
                    element={
                      <ProtectedAdminRoute>
                        <AdminDashboardPage />
                      </ProtectedAdminRoute>
                    }
                  />
                  <Route
                    path="/admin/dashboard"
                    element={
                      <ProtectedAdminRoute>
                        <AdminDashboardPage />
                      </ProtectedAdminRoute>
                    }
                  />
                  <Route
                    path="/admin/login"
                    element={<AdminLoginPage initialMode="login" />}
                  />
                  <Route
                    path="/admin/register"
                    element={<AdminLoginPage initialMode="register" />}
                  />
                  <Route
                    path="/admin/reset-password"
                    element={<AdminLoginPage initialMode="forgot" />}
                  />
                  <Route
                    path="/reset-password"
                    element={<ResetPasswordPage />}
                  />
                  <Route
                    path="/account"
                    element={<CustomerAccountPage />}
                  />
                  <Route
                    path="/welcome"
                    element={<WelcomePage />}
                  />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </main>
            <Footer />
            <WishlistDrawer />
          </div>
        </BrowserRouter>
      </WishlistProvider>
    </CatalogProvider>
  );
}
