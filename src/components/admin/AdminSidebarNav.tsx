import {
  BarChart3,
  FolderKanban,
  LayoutDashboard,
  Link2,
  LogOut,
  Package,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  Users,
} from 'lucide-react';
import { BrandMark } from '../BrandMark';
import type { AdminRole } from '../../types/catalog';
import { formatDashboardRoleLabel } from '../../utils/roleDisplay';

export type AdminSectionId =
  | 'overview'
  | 'products'
  | 'categories'
  | 'carousel'
  | 'affiliate'
  | 'sales-analytics'
  | 'admin-requests'
  | 'users';

interface NavBadgeCounts {
  products: number;
  categories: number;
  carouselSlides: number;
  totalClicks: number;
  affiliateOrders: number;
  pendingRequests?: number;
  activityLogs: number;
}

interface AdminSidebarNavProps {
  activeSection: AdminSectionId;
  onSelectSection: (section: AdminSectionId) => void;
  counts: NavBadgeCounts;
  role: AdminRole;
  userEmail: string;
  isLiveSupabaseAuth: boolean;
  onSignOut: () => void;
}

const NAV_ITEMS: Array<{
  id: AdminSectionId;
  label: string;
  icon: typeof LayoutDashboard;
  ownerOnly?: boolean;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'products', label: 'Products', icon: Package },
  { id: 'categories', label: 'Categories', icon: FolderKanban },
  { id: 'carousel', label: 'Homepage Carousel', icon: SlidersHorizontal },
  { id: 'affiliate', label: 'Affiliate & Clicks', icon: Link2 },
  {
    id: 'sales-analytics',
    label: 'Affiliate Sales & Analytics',
    icon: BarChart3,
  },
  {
    id: 'admin-requests',
    label: 'Admin Requests',
    icon: UserCheck,
    ownerOnly: true,
  },
  {
    id: 'users',
    label: 'Admin Users & Activity',
    icon: Users,
  },
];

export function AdminSidebarNav({
  activeSection,
  onSelectSection,
  counts,
  role,
  userEmail,
  isLiveSupabaseAuth,
  onSignOut,
}: AdminSidebarNavProps) {
  const isOwner = role === 'owner';
  const visibleItems = NAV_ITEMS.filter((item) => !item.ownerOnly || isOwner);
  const roleLabel = formatDashboardRoleLabel(role);

  const getBadge = (id: AdminSectionId): number | null => {
    switch (id) {
      case 'products':
        return counts.products;
      case 'categories':
        return counts.categories;
      case 'carousel':
        return counts.carouselSlides;
      case 'affiliate':
        return counts.totalClicks;
      case 'sales-analytics':
        return counts.affiliateOrders;
      case 'admin-requests':
        return counts.pendingRequests ?? 0;
      case 'users':
        return counts.activityLogs;
      default:
        return null;
    }
  };

  return (
    <>
      {/* Desktop Fixed-Width Sidebar (#171A2C Navy + #F4A62A Orange Accent) */}
      <aside
        aria-label="Admin sidebar navigation"
        className="hidden lg:flex lg:flex-col lg:w-[276px] lg:shrink-0 bg-[#171A2C] text-white border-r border-white/10 min-h-[calc(100vh-4rem)]"
      >
        <div className="p-5 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <BrandMark className="w-8 h-8 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-extrabold tracking-tight truncate">
                Trending <span className="text-[#F4A62A]">Picks</span>
              </p>
              <p className="text-[11px] text-gray-300 truncate">
                Discover. Explore. Shop.
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-white/10 px-3 py-2.5">
            <div className="flex items-center gap-1.5">
              <ShieldCheck
                className="w-3.5 h-3.5 text-[#F4A62A] shrink-0"
                aria-hidden="true"
              />
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#F4A62A]">
                {roleLabel}
              </span>
            </div>
            <p className="text-xs text-gray-200 truncate mt-0.5">{userEmail}</p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            const badge = getBadge(item.id);

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13px] font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#F4A62A] text-[#171A2C]'
                    : 'text-gray-200 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {badge !== null && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${
                      isActive
                        ? 'bg-[#171A2C] text-white'
                        : item.id === 'admin-requests' && badge > 0
                          ? 'bg-[#F4A62A] text-[#171A2C]'
                          : 'bg-white/15 text-gray-200'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {isLiveSupabaseAuth && (
          <div className="p-3 border-t border-white/10">
            <button
              type="button"
              onClick={onSignOut}
              className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold text-amber-300 hover:bg-white/10 cursor-pointer"
            >
              <span>Sign Out</span>
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </aside>

      {/* Mobile Compact Header + Scrollable Section Tabs */}
      <div className="lg:hidden bg-[#171A2C] text-white border-b border-white/10 sticky top-0 z-30">
        <div className="px-3 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BrandMark className="w-7 h-7 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-extrabold truncate">
                Trending <span className="text-[#F4A62A]">Picks</span> {roleLabel}
              </p>
              <p className="text-[10px] text-gray-300 truncate">
                {roleLabel} · {userEmail}
              </p>
            </div>
          </div>

          {isLiveSupabaseAuth && (
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign Out"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 text-xs font-semibold text-amber-300 hover:bg-white/20 cursor-pointer shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          )}
        </div>

        {/* Always-accessible mobile horizontal section strip */}
        <nav
          aria-label="Mobile admin sections"
          className="flex items-center gap-1.5 overflow-x-auto px-3 pb-2.5"
        >
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={`mob-${item.id}`}
                type="button"
                onClick={() => onSelectSection(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-[#F4A62A] text-[#171A2C]'
                    : 'bg-white/10 text-gray-200 hover:bg-white/20'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
}
