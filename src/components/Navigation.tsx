import {
  ArrowRight,
  ChevronDown,
  LayoutDashboard,
  LayoutGrid,
  Sparkles,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useCatalog } from '../context/CatalogContext';
import { MEGA_MENU_BY_SLUG } from '../data/megaMenu';
import { formatInr } from '../utils/catalog';
import { getPrimaryProductImage } from '../utils/productImages';
import { ButtonLink } from './Button';
import { ProductMedia } from './ProductMedia';

export const PRIMARY_NAV_ITEMS: Array<{
  label: string;
  to: string;
  icon?: 'dashboard';
}> = [
  { label: 'Home', to: '/' },
  { label: 'All Categories', to: '/categories' },
  { label: 'How It Works', to: '/#how-it-works' },
  { label: 'Admin Dashboard', to: '/admin/dashboard', icon: 'dashboard' },
];

interface NavigationProps {
  variant: 'desktop' | 'mobile';
  onNavigate?: () => void;
}

export function MobileSwipeCategories() {
  const { categories } = useCatalog();

  return (
    <nav
      aria-label="Mobile swipeable categories"
      className="md:hidden bg-[#171A2C] text-white border-b border-white/10"
    >
      <div className="flex items-center gap-2 overflow-x-auto px-3 py-2">
        <NavLink
          to="/categories"
          end
          className={({ isActive }) =>
            `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              isActive
                ? 'bg-[#F4A62A] text-[#171A2C]'
                : 'bg-[#F4A62A]/95 text-[#171A2C]'
            }`
          }
        >
          <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
          All
        </NavLink>
        {categories.map((category) => (
          <NavLink
            key={category.id}
            to={`/categories/${category.slug}`}
            className={({ isActive }) =>
              `px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                isActive
                  ? 'bg-white text-[#171A2C] font-semibold'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`
            }
          >
            {category.name}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

export function Navigation({ variant, onNavigate }: NavigationProps) {
  const { categories, products } = useCatalog();
  const { pathname } = useLocation();
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  const [expandedMobileSlug, setExpandedMobileSlug] = useState<string | null>(null);
  const desktopWrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openSlug) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenSlug(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openSlug]);

  if (variant === 'mobile') {
    return (
      <nav
        aria-label="Navigation menu"
        data-testid="hamburger-menu-drawer"
        className="border-t border-gray-200 bg-white shadow-lg max-h-[75vh] overflow-y-auto"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 md:py-5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 md:gap-8 items-start">
            <div className="md:col-span-4 space-y-1">
              <p className="px-3 text-xs font-semibold text-[#6B7280]">Menu</p>
              {PRIMARY_NAV_ITEMS.map((item) => {
                const isDashboard = item.icon === 'dashboard';
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={onNavigate}
                    className={({ isActive }) => {
                      const highlighted =
                        (isActive && !item.to.startsWith('/#')) ||
                        (isDashboard &&
                          (pathname === '/admin' ||
                            pathname === '/admin/dashboard'));
                      return `flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                        highlighted
                          ? 'bg-[#171A2C] text-white font-semibold border-l-4 border-[#F4A62A]'
                          : 'text-[#171A2C] hover:bg-[#F3F4F6]'
                      }`;
                    }}
                  >
                    {({ isActive }) => {
                      const highlighted =
                        (isActive && !item.to.startsWith('/#')) ||
                        (isDashboard &&
                          (pathname === '/admin' ||
                            pathname === '/admin/dashboard'));
                      return (
                        <>
                          <span className="inline-flex items-center gap-2.5">
                            {isDashboard && (
                              <LayoutDashboard
                                className={`w-4 h-4 shrink-0 ${
                                  highlighted
                                    ? 'text-[#F4A62A]'
                                    : 'text-[#D98207]'
                                }`}
                                aria-hidden="true"
                              />
                            )}
                            <span>{item.label}</span>
                          </span>
                          {isDashboard && highlighted && (
                            <span
                              className="w-2 h-2 rounded-full bg-[#F4A62A] shrink-0"
                              aria-hidden="true"
                            />
                          )}
                        </>
                      );
                    }}
                  </NavLink>
                );
              })}

              <div className="pt-3 hidden md:block">
                <ButtonLink
                  to="/categories"
                  variant="accent"
                  size="md"
                  className="w-full"
                  onClick={onNavigate}
                >
                  Browse All Picks
                </ButtonLink>
              </div>
            </div>

            <div className="md:col-span-8 pt-3 md:pt-0 border-t md:border-t-0 md:border-l border-gray-100 md:pl-6 space-y-1">
              <p className="px-3 text-xs font-semibold text-[#6B7280] md:mb-2">
                Shop by Category
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1">
                {categories.map((category) => {
                  const megaMenu = MEGA_MENU_BY_SLUG[category.slug];
                  const isExpanded = expandedMobileSlug === category.slug;
                  return (
                    <div key={category.id} className="rounded-lg overflow-hidden">
                      <div className="flex items-center justify-between gap-1">
                        <NavLink
                          to={`/categories/${category.slug}`}
                          onClick={onNavigate}
                          className={({ isActive }) =>
                            `flex-1 px-3 py-2.5 rounded-lg text-sm ${
                              isActive
                                ? 'bg-[#F4A62A]/20 font-semibold text-[#171A2C]'
                                : 'text-[#171A2C] font-medium hover:bg-[#F3F4F6]'
                            }`
                          }
                        >
                          {category.name}
                        </NavLink>
                        {megaMenu && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedMobileSlug((prev) =>
                                prev === category.slug ? null : category.slug,
                              )
                            }
                            aria-expanded={isExpanded}
                            aria-label={`Show ${category.name} collections`}
                            className="w-11 h-11 inline-flex items-center justify-center rounded-lg text-[#4B5563] hover:bg-[#F3F4F6] cursor-pointer"
                          >
                            <ChevronDown
                              className={`w-4 h-4 transition-transform ${
                                isExpanded ? 'rotate-180' : ''
                              }`}
                              aria-hidden="true"
                            />
                          </button>
                        )}
                      </div>

                      {isExpanded && megaMenu && (
                        <div className="pl-4 pr-2 pb-2 pt-1 space-y-2 bg-[#F3F4F6]/60 rounded-lg mb-1">
                          {megaMenu.columns.map((col) => (
                            <div key={col.heading} className="space-y-1">
                              <p className="px-2 pt-1 text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                                {col.heading}
                              </p>
                              {col.links.map((link) => (
                                <Link
                                  key={`${col.heading}-${link.label}`}
                                  to={link.to}
                                  onClick={onNavigate}
                                  className="block px-2 py-1.5 text-xs text-[#4B5563] hover:text-[#171A2C] rounded"
                                >
                                  {link.label}
                                </Link>
                              ))}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 md:hidden">
              <ButtonLink
                to="/categories"
                variant="accent"
                size="md"
                className="w-full"
                onClick={onNavigate}
              >
                Browse All Picks
              </ButtonLink>
            </div>
          </div>
        </div>
      </nav>
    );
  }

  const activeCategory = openSlug
    ? categories.find((cat) => cat.slug === openSlug)
    : undefined;
  const activeMegaMenu = openSlug ? MEGA_MENU_BY_SLUG[openSlug] : undefined;
  const spotlightProduct = activeMegaMenu
    ? products.find(
        (item) =>
          item.active && item.slug === activeMegaMenu.spotlightProductSlug,
      ) ??
      products.find((item) => item.active && item.categoryId === activeCategory?.id)
    : undefined;

  return (
    <div
      ref={desktopWrapperRef}
      onMouseLeave={() => setOpenSlug(null)}
      className="hidden md:block relative bg-[#171A2C] text-white"
    >
      <nav aria-label="Category navigation">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-11 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 lg:gap-4 overflow-x-auto text-xs font-medium">
            <NavLink
              to="/categories"
              end
              onMouseEnter={() => setOpenSlug(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#F4A62A] hover:bg-[#E09418] text-[#171A2C] font-bold whitespace-nowrap shrink-0 transition-colors"
            >
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
              All Categories
            </NavLink>

            {categories.map((category) => {
              const isOpen = openSlug === category.slug;
              return (
                <div
                  key={category.id}
                  onMouseEnter={() => setOpenSlug(category.slug)}
                  className="relative flex items-center shrink-0"
                >
                  <NavLink
                    to={`/categories/${category.slug}`}
                    onFocus={() => setOpenSlug(category.slug)}
                    onClick={() => setOpenSlug(null)}
                    aria-expanded={isOpen}
                    className={({ isActive }) =>
                      `inline-flex items-center gap-1 whitespace-nowrap shrink-0 py-2.5 border-b-2 transition-colors ${
                        isActive || isOpen
                          ? 'text-[#F4A62A] border-[#F4A62A] font-semibold'
                          : 'text-white/95 border-transparent hover:text-[#F4A62A]'
                      }`
                    }
                  >
                    <span>{category.name}</span>
                    <ChevronDown
                      className={`w-3 h-3 transition-transform ${
                        isOpen ? 'rotate-180 text-[#F4A62A]' : 'text-white/70'
                      }`}
                      aria-hidden="true"
                    />
                  </NavLink>
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-4 shrink-0 text-xs font-medium">
            <NavLink
              to="/#how-it-works"
              onMouseEnter={() => setOpenSlug(null)}
              className="hidden lg:inline whitespace-nowrap shrink-0 text-gray-200 hover:text-[#F4A62A] transition-colors"
            >
              How It Works
            </NavLink>
          </div>
        </div>
      </nav>

      {/* Responsive Desktop Mega Menu Panel */}
      {activeCategory && activeMegaMenu && (
        <div
          data-testid="desktop-mega-menu"
          role="region"
          aria-label={`${activeCategory.name} mega menu`}
          className="absolute left-0 right-0 top-full z-50 bg-white text-[#171A2C] border-t border-b border-gray-200 shadow-xl"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-7">
            <div className="grid grid-cols-12 gap-8 items-start">
              {/* Department Summary */}
              <div className="col-span-3 pr-4 border-r border-gray-100">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F4A62A]">
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  Department Edit
                </p>
                <h3 className="mt-1.5 text-xl font-bold text-[#171A2C]">
                  {activeCategory.name}
                </h3>
                <p className="mt-2 text-xs text-[#4B5563] leading-relaxed">
                  {activeMegaMenu.tagline}
                </p>
                <div className="mt-4">
                  <Link
                    to={`/categories/${activeCategory.slug}`}
                    onClick={() => setOpenSlug(null)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#171A2C] hover:text-[#F4A62A] transition-colors"
                  >
                    Shop All {activeCategory.name}
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>

              {/* Sub-Collection Link Columns */}
              <div className="col-span-5 grid grid-cols-2 gap-6">
                {activeMegaMenu.columns.map((column) => (
                  <div key={column.heading}>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#6B7280] mb-3">
                      {column.heading}
                    </p>
                    <ul className="space-y-2">
                      {column.links.map((link) => (
                        <li key={`${column.heading}-${link.label}`}>
                          <Link
                            to={link.to}
                            onClick={() => setOpenSlug(null)}
                            className="block py-1 text-sm text-[#171A2C] hover:text-[#F4A62A] hover:translate-x-0.5 transition-all"
                          >
                            {link.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              {/* Spotlight Sample Product Card */}
              <div className="col-span-4">
                {spotlightProduct && (
                  <Link
                    to={`/product/${spotlightProduct.slug}`}
                    onClick={() => setOpenSlug(null)}
                    className="group flex items-center gap-4 p-3 rounded-xl bg-[#F3F4F6] border border-gray-200 hover:border-[#171A2C]/30 transition-colors"
                  >
                    <div className="w-28 shrink-0 rounded-lg overflow-hidden bg-white">
                      <ProductMedia
                        src={getPrimaryProductImage(spotlightProduct)}
                        alt={spotlightProduct.imageAlt}
                        illustration={spotlightProduct.fallbackIllustration}
                        aspectClass="aspect-[4/3]"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-[#F4A62A]">
                        Featured in {activeCategory.name}
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-[#171A2C] line-clamp-2 group-hover:underline">
                        {spotlightProduct.name}
                      </p>
                      <p className="mt-1.5 text-sm font-bold text-[#171A2C] tabular-nums">
                        {formatInr(spotlightProduct.price)}
                      </p>
                      <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#4B5563]">
                        View Pick
                        <ArrowRight className="w-3 h-3" aria-hidden="true" />
                      </span>
                    </div>
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
