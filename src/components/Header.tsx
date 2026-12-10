import { Heart, Menu, Search, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useWishlist } from '../context/WishlistContext';
import { BrandMark } from './BrandMark';
import { MobileSwipeCategories, Navigation } from './Navigation';
import { ProfileMenu } from './ProfileMenu';

export function Header() {
  const { wishlistIds, openDrawer } = useWishlist();
  const navigate = useNavigate();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileCloseSignal, setProfileCloseSignal] = useState(0);
  const [searchValue, setSearchValue] = useState('');
  const headerWrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileOpen(false);
      }
    };
    const handlePointerDown = (event: MouseEvent) => {
      if (
        headerWrapperRef.current &&
        !headerWrapperRef.current.contains(event.target as Node)
      ) {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [mobileOpen]);

  const handleSearchSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = searchValue.trim();
    setMobileOpen(false);
    if (trimmed) {
      navigate(`/categories?q=${encodeURIComponent(trimmed)}`);
    } else {
      navigate('/categories');
    }
  };

  return (
    <>
      <div
        ref={headerWrapperRef}
        className="sticky top-0 z-40 bg-white border-b border-gray-200 shadow-xs"
      >
        <header>
          <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-3 lg:gap-8">
            {/* Brand Wordmark */}
            <Link
              to="/"
              onClick={() => setMobileOpen(false)}
              className="inline-flex items-center gap-2 sm:gap-2.5 text-base sm:text-xl font-extrabold tracking-tight whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C] rounded"
            >
              <BrandMark className="w-7 h-7 sm:w-8 sm:h-8 shrink-0" />
              <div className="flex flex-col leading-none">
                <span className="font-display">
                  <span className="text-[#171A2C]">Trending</span>{' '}
                  <span className="text-[#F4A62A]">Picks</span>
                </span>
                <span className="text-[10px] font-medium tracking-wide text-[#4B5563] mt-0.5">
                  Discover. Explore. Shop.
                </span>
              </div>
            </Link>

            {/* Desktop Integrated Search Bar */}
            <form
              onSubmit={handleSearchSubmit}
              role="search"
              className="hidden md:flex flex-1 max-w-2xl items-center"
            >
              <label htmlFor="header-search-input" className="sr-only">
                Search for products
              </label>
              <div className="relative flex w-full">
                <input
                  id="header-search-input"
                  type="search"
                  value={searchValue}
                  onChange={(e) => setSearchValue(e.target.value)}
                  placeholder="Search for products, categories, or collections..."
                  className="w-full h-10 pl-4 pr-14 text-sm text-[#171A2C] placeholder:text-[#6B7280] bg-[#F3F4F6] border border-gray-200 rounded-lg focus:bg-white focus:border-[#171A2C] focus:outline-none transition-colors"
                />
                <button
                  type="submit"
                  aria-label="Search products"
                  className="absolute right-0 top-0 bottom-0 w-11 inline-flex items-center justify-center bg-[#F4A62A] hover:bg-[#E09418] text-[#171A2C] rounded-r-lg transition-colors cursor-pointer"
                >
                  <Search className="w-4 h-4 stroke-[2.4]" aria-hidden="true" />
                </button>
              </div>
            </form>

            {/* Profile, Wishlist Icon + Mobile Trigger */}
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              <ProfileMenu
                onBeforeOpen={() => setMobileOpen(false)}
                externalCloseSignal={profileCloseSignal}
              />

              <button
                type="button"
                onClick={openDrawer}
                aria-label={`Open wishlist (${wishlistIds.length} saved)`}
                className="relative inline-flex items-center gap-1.5 min-h-10 px-2 sm:px-3 rounded-lg text-sm font-medium text-[#171A2C] hover:bg-[#F3F4F6] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Heart
                  className={`w-4 h-4 shrink-0 ${
                    wishlistIds.length > 0
                      ? 'text-[#F4A62A] fill-[#F4A62A]'
                      : 'text-[#171A2C]'
                  }`}
                  aria-hidden="true"
                />
                <span className="hidden lg:inline">Wishlist</span>
                <span
                  data-testid="wishlist-count"
                  className="inline-flex items-center justify-center min-w-5 h-5 px-1 text-[11px] font-bold rounded-full bg-[#F4A62A] text-[#171A2C] tabular-nums"
                >
                  {wishlistIds.length}
                </span>
              </button>

              <button
                type="button"
                data-testid="hamburger-menu-trigger"
                onClick={() =>
                  setMobileOpen((prev) => {
                    if (!prev) {
                      setProfileCloseSignal((s) => s + 1);
                    }
                    return !prev;
                  })
                }
                aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileOpen}
                className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-[#171A2C] hover:bg-[#F3F4F6] cursor-pointer transition-colors"
              >
                {mobileOpen ? (
                  <X className="w-5 h-5" aria-hidden="true" />
                ) : (
                  <Menu className="w-5 h-5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Mobile Compact Always-Visible Search Bar */}
          <form
            onSubmit={handleSearchSubmit}
            role="search"
            className="md:hidden px-3 pb-2.5 bg-white"
          >
            <label htmlFor="mobile-header-search" className="sr-only">
              Search products
            </label>
            <div className="relative flex w-full">
              <input
                id="mobile-header-search"
                type="search"
                value={searchValue}
                onChange={(e) => setSearchValue(e.target.value)}
                placeholder="Search products, kurtis, footwear..."
                className="w-full h-9 pl-3.5 pr-12 text-sm text-[#171A2C] placeholder:text-[#6B7280] bg-[#F3F4F6] border border-gray-200 rounded-lg focus:bg-white focus:border-[#171A2C] focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Search"
                className="absolute right-0 top-0 bottom-0 w-10 inline-flex items-center justify-center bg-[#F4A62A] text-[#171A2C] rounded-r-lg cursor-pointer"
              >
                <Search className="w-4 h-4 stroke-[2.4]" aria-hidden="true" />
              </button>
            </div>
          </form>

          {/* Desktop Navy Category Navigation Bar + Mega Menu */}
          <Navigation variant="desktop" />

          {/* Mobile Expandable Drawer */}
          {mobileOpen && (
            <Navigation variant="mobile" onNavigate={() => setMobileOpen(false)} />
          )}
        </header>
      </div>

      {/* Mobile Horizontal Swipeable Categories Strip */}
      <MobileSwipeCategories />
    </>
  );
}
