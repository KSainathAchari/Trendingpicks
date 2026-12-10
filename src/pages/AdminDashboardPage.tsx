import { CheckCircle2, Crown } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { AdminAffiliateSalesSection } from '../components/admin/AdminAffiliateSalesSection';
import { AdminAffiliateSection } from '../components/admin/AdminAffiliateSection';
import { AdminCarouselSection } from '../components/admin/AdminCarouselSection';
import { AdminCategoriesSection } from '../components/admin/AdminCategoriesSection';
import { AdminOverviewSection } from '../components/admin/AdminOverviewSection';
import { AdminProductsSection } from '../components/admin/AdminProductsSection';
import { AdminRequestsSection } from '../components/admin/AdminRequestsSection';
import {
  AdminSidebarNav,
  type AdminSectionId,
} from '../components/admin/AdminSidebarNav';
import { AdminUsersSection } from '../components/admin/AdminUsersSection';
import { useCatalog } from '../context/CatalogContext';
import { signOutAdminSession } from '../services/adminAuthService';
import type { AdminRole } from '../types/catalog';
import { formatDashboardRoleLabel } from '../utils/roleDisplay';

const SECTION_META: Record<
  AdminSectionId,
  { title: string; subtitle: string }
> = {
  overview: {
    title: 'Admin Dashboard Overview',
    subtitle:
      'Live product counts, affiliate click analytics, recent updates, and quick shortcuts.',
  },
  products: {
    title: 'Products & Multi-Image Galleries',
    subtitle:
      'Add or edit products with up to 12 independent images, auto discount pricing, and exact Meesho URLs.',
  },
  categories: {
    title: 'Category Management',
    subtitle:
      'Organize departments, set cover visuals, toggle visibility, and prevent unsafe deletion.',
  },
  carousel: {
    title: 'Automatic Homepage Carousel',
    subtitle:
      'Automatically showcases the latest 5 published products across all workspaces (newest first).',
  },
  affiliate: {
    title: 'Affiliate Management & Click Analytics',
    subtitle:
      'Validate Meesho HTTPS links, test exact redirects, and inspect product-wise and date-wise click reports.',
  },
  'sales-analytics': {
    title: 'Affiliate Sales & Analytics',
    subtitle:
      'Track outbound clicks separately from attributed Meesho orders, ₹ sales, ₹ commissions, and CSV reports.',
  },
  'admin-requests': {
    title: 'SUPER ADMIN — Admin Access Requests',
    subtitle:
      'Review Admin access requests from registered Users. Only the Website Owner (SUPER ADMIN) can approve or reject requests.',
  },
  users: {
    title: 'Workspaces, Customer Profiles & Activity History',
    subtitle:
      'Manage SUPER ADMIN, Admin, and Customer (User) roles and audit administrator actions.',
  },
};

export function AdminDashboardPage() {
  const {
    dataMode,
    adminProducts,
    adminAllCategories,
    ownerWorkspaceAdmins,
    ownerSelectedAdminId,
    setOwnerSelectedAdminId,
    adminProfile,
    isOwner,
    isAdminAuthenticated,
    addProductInState,
    updateProductInState,
    deleteProductInState,
    bulkImportProductsInState,
    bulkUpdateProductsInState,
    addCategoryInState,
    updateCategoryInState,
    removeCategoryInState,
    heroCarouselProducts,
    invalidatePublicCatalogCache,
    refreshCatalog,
    adminClickEvents,
    adminAnalyticsSummary,
    liveProductCounts,
    liveClickCounts,
    analyticsLastUpdatedAt,
    isRefreshingAnalytics,
    recordSessionAffiliateClick,
    affiliateOrders,
    importAffiliateOrdersCsv,
    clearDemoAffiliateOrders,
    resetDemoAffiliateOrders,
    verifiedManualReports,
    addVerifiedManualReport,
    clearVerifiedReports,
    ownerAdminRequests,
    refreshOwnerAdminRequests,
    approveAdminRequest,
    rejectAdminRequest,
    promoteUserToAdmin,
    revokeAdminAccess,
    demoAdminUsers,
    demoPreviewRole,
    updateDemoAdminRole,
    activityLog,
    recordAdminActivity,
    refreshAdminActivityLogs,
    refreshAdminData,
    refreshAdminSession,
  } = useCatalog();

  const [activeSection, setActiveSection] = useState<AdminSectionId>('overview');
  const [quickAddSignal, setQuickAddSignal] = useState(0);
  const [bannerMsg, setBannerMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const effectiveRole = adminProfile?.role ?? demoPreviewRole;
  const effectiveIsOwner = isAdminAuthenticated ? isOwner : effectiveRole === 'owner';
  const effectiveEmail =
    adminProfile?.email ?? 'owner.preview@trendingpicks.demo';
  const isSupabaseLive = dataMode === 'supabase' && isAdminAuthenticated;

  const ownerCreatorsById = useMemo(() => {
    const map: Record<
      string,
      { fullName: string; email: string; role: AdminRole }
    > = {};
    for (const member of ownerWorkspaceAdmins) {
      if (member.role === 'owner' || member.role === 'admin') {
        map[member.userId] = {
          fullName: member.fullName,
          email: member.email,
          role: member.role,
        };
      }
    }
    if (adminProfile) {
      map[adminProfile.userId] = {
        fullName: adminProfile.fullName,
        email: adminProfile.email,
        role: adminProfile.role,
      };
    }
    return map;
  }, [adminProfile, ownerWorkspaceAdmins]);

  // Ensure non-Owner Admins cannot stay on the Owner-only Admin Requests tab
  useEffect(() => {
    if (activeSection === 'admin-requests' && !effectiveIsOwner) {
      setActiveSection('overview');
    }
  }, [activeSection, effectiveIsOwner]);

  const handleQuickAddProduct = () => {
    setActiveSection('products');
    setQuickAddSignal((n) => n + 1);
  };

  const handleSignOut = async () => {
    await signOutAdminSession();
    await refreshAdminSession();
    setBannerMsg({
      type: 'success',
      text: 'Signed out of Supabase Auth session.',
    });
  };

  const scopedActivityLog = useMemo(() => {
    if (!isSupabaseLive || !effectiveIsOwner || ownerSelectedAdminId === 'all') {
      return activityLog;
    }
    return activityLog.filter((entry) => entry.actorUserId === ownerSelectedAdminId);
  }, [activityLog, effectiveIsOwner, isSupabaseLive, ownerSelectedAdminId]);

  const pendingRequestCount = ownerAdminRequests.filter(
    (r) => r.status === 'pending',
  ).length;
  const sectionMeta = SECTION_META[activeSection];

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#F3F4F6] flex flex-col lg:flex-row">
      <AdminSidebarNav
        activeSection={activeSection}
        onSelectSection={(next) => {
          if (next === 'admin-requests' && !effectiveIsOwner) {
            return;
          }
          setActiveSection(next);
          setBannerMsg(null);
          if (isSupabaseLive && (next === 'overview' || next === 'affiliate')) {
            void refreshAdminData();
          }
          if (isSupabaseLive && next === 'admin-requests' && effectiveIsOwner) {
            void refreshOwnerAdminRequests();
          }
          if (isSupabaseLive && next === 'users') {
            void refreshAdminActivityLogs();
          }
        }}
        counts={{
          products: liveProductCounts?.total ?? adminProducts.length,
          categories: adminAllCategories.length,
          carouselSlides: heroCarouselProducts.length,
          totalClicks:
            liveClickCounts?.totalClicks ?? adminAnalyticsSummary.totalClicks,
          affiliateOrders: affiliateOrders.length,
          pendingRequests: pendingRequestCount,
          activityLogs: scopedActivityLog.length,
        }}
        role={effectiveRole}
        userEmail={effectiveEmail}
        isLiveSupabaseAuth={isAdminAuthenticated}
        onSignOut={() => void handleSignOut()}
      />

      <div className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full space-y-5">
        {/* Active Section Title Header */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#171A2C]">
              {sectionMeta.title}
            </h1>
            <p className="text-xs sm:text-sm text-[#4B5563] mt-0.5">
              {sectionMeta.subtitle}
            </p>
          </div>
        </div>

        {/* Workspace Oversight (Owner Only) */}
        {isSupabaseLive && effectiveIsOwner && (
          <div className="bg-white rounded-2xl border border-gray-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#171A2C] text-[#F4A62A] shrink-0">
                <Crown className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-[#171A2C]">
                  SUPER ADMIN Workspace Oversight
                </p>
                <p className="text-[11px] text-[#6B7280]">
                  View and manage every Admin workspace or filter products, click analytics, and activity logs by Admin.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="owner-workspace-filter"
                className="text-xs font-semibold text-[#4B5563] whitespace-nowrap"
              >
                Workspace:
              </label>
              <select
                id="owner-workspace-filter"
                data-testid="owner-workspace-filter"
                aria-label="Filter dashboard by Admin workspace"
                value={ownerSelectedAdminId}
                onChange={(e) => setOwnerSelectedAdminId(e.target.value)}
                className="h-9 px-3 text-xs font-bold bg-[#F3F4F6] border border-gray-300 rounded-lg text-[#171A2C] focus:bg-white focus:outline-none focus:border-[#171A2C]"
              >
                <option value="all">All Workspaces</option>
                {ownerWorkspaceAdmins.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.fullName} ({formatDashboardRoleLabel(member.role)})
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Transient Action Notification */}
        {bannerMsg && (
          <div
            role={bannerMsg.type === 'error' ? 'alert' : 'status'}
            className={`rounded-xl px-4 py-3 text-xs sm:text-sm flex items-center justify-between gap-3 border ${
              bannerMsg.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-800 font-medium'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900 font-medium'
            }`}
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{bannerMsg.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setBannerMsg(null)}
              className="text-xs font-bold underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Section Content */}
        {activeSection === 'overview' && (
          <AdminOverviewSection
            dataMode={dataMode}
            products={adminProducts}
            categories={adminAllCategories}
            analytics={adminAnalyticsSummary}
            liveProductCounts={liveProductCounts}
            liveClickCounts={liveClickCounts}
            lastUpdatedAt={analyticsLastUpdatedAt}
            isRefreshingAnalytics={isRefreshingAnalytics}
            onRefreshAnalytics={refreshAdminData}
            clickEvents={adminClickEvents}
            affiliateOrders={affiliateOrders}
            verifiedManualReports={verifiedManualReports}
            userRole={effectiveRole}
            isOwner={effectiveIsOwner}
            ownerCreatorsById={ownerCreatorsById}
            carouselCount={heroCarouselProducts.length}
            onNavigateSection={setActiveSection}
            onQuickAddProduct={handleQuickAddProduct}
            onImportCsv={importAffiliateOrdersCsv}
            onAddManualReport={addVerifiedManualReport}
            onClearVerifiedReports={clearVerifiedReports}
            onNotify={setBannerMsg}
          />
        )}

        {activeSection === 'products' && (
          <AdminProductsSection
            products={adminProducts}
            categories={adminAllCategories}
            isSupabaseLive={isSupabaseLive}
            isOwner={effectiveIsOwner}
            currentUserId={adminProfile?.userId ?? null}
            ownerSelectedAdminId={ownerSelectedAdminId}
            totalCatalogCount={liveProductCounts?.total ?? adminProducts.length}
            ownerCreatorsById={ownerCreatorsById}
            formOpenSignal={quickAddSignal}
            onAddProduct={addProductInState}
            onUpdateProduct={updateProductInState}
            onDeleteProduct={deleteProductInState}
            onBulkImportProducts={bulkImportProductsInState}
            onBulkUpdateProducts={bulkUpdateProductsInState}
            onNotify={setBannerMsg}
          />
        )}

        {activeSection === 'categories' && (
          <AdminCategoriesSection
            categories={adminAllCategories}
            products={adminProducts}
            isSupabaseLive={isSupabaseLive}
            isOwner={effectiveIsOwner}
            currentUserId={adminProfile?.userId ?? null}
            onAddCategory={addCategoryInState}
            onUpdateCategory={updateCategoryInState}
            onRemoveCategory={removeCategoryInState}
            onNotify={setBannerMsg}
          />
        )}

        {activeSection === 'carousel' && (
          <AdminCarouselSection
            liveCarouselProducts={heroCarouselProducts}
            onRefreshCarousel={async () => {
              invalidatePublicCatalogCache();
              await refreshCatalog();
            }}
            onNavigateProducts={() => setActiveSection('products')}
            onNotify={setBannerMsg}
          />
        )}

        {activeSection === 'affiliate' && (
          <AdminAffiliateSection
            products={adminProducts}
            analytics={adminAnalyticsSummary}
            isOwner={effectiveIsOwner}
            ownerCreatorsById={ownerCreatorsById}
            onRecordTestClick={recordSessionAffiliateClick}
            onNotify={setBannerMsg}
          />
        )}

        {activeSection === 'sales-analytics' && (
          <AdminAffiliateSalesSection
            products={adminProducts}
            clickEvents={adminClickEvents}
            affiliateOrders={affiliateOrders}
            onImportCsv={importAffiliateOrdersCsv}
            onClearDemoOrders={clearDemoAffiliateOrders}
            onResetDemoOrders={resetDemoAffiliateOrders}
            onNotify={setBannerMsg}
          />
        )}

        {activeSection === 'admin-requests' && (
          <AdminRequestsSection
            dataMode={dataMode}
            isOwner={effectiveIsOwner}
            requests={ownerAdminRequests}
            onRefreshRequests={refreshOwnerAdminRequests}
            onApproveRequest={approveAdminRequest}
            onRejectRequest={rejectAdminRequest}
            onNotify={setBannerMsg}
          />
        )}

        {activeSection === 'users' && (
          <AdminUsersSection
            dataMode={dataMode}
            currentAdmin={adminProfile}
            effectiveRole={effectiveRole}
            isOwner={effectiveIsOwner}
            demoAdminUsers={demoAdminUsers}
            activityLog={scopedActivityLog}
            ownerWorkspaceAdmins={ownerWorkspaceAdmins}
            ownerSelectedAdminId={ownerSelectedAdminId}
            onRefreshActivityLogs={refreshAdminActivityLogs}
            onRecordAdminActivity={recordAdminActivity}
            onPromoteUserToAdmin={promoteUserToAdmin}
            onRevokeAdminAccess={revokeAdminAccess}
            onUpdateDemoAdminRole={updateDemoAdminRole}
            onNotify={setBannerMsg}
          />
        )}
      </div>
    </div>
  );
}
