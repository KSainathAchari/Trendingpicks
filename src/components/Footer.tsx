import { Link } from 'react-router-dom';
import { useCatalog } from '../context/CatalogContext';
import { BrandMark } from './BrandMark';

export function Footer() {
  const { categories } = useCatalog();

  return (
    <footer className="bg-[#171A2C] text-white border-t border-[#171A2C]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8 lg:gap-10">
          {/* Brand Summary */}
          <div className="lg:col-span-5">
            <Link
              to="/"
              className="inline-flex items-center gap-2.5 text-lg font-extrabold tracking-tight text-white"
            >
              <BrandMark className="w-8 h-8" />
              <span className="font-display">
                Trending <span className="text-[#F4A62A]">Picks</span>
              </span>
            </Link>
            <p className="mt-1.5 text-xs font-semibold text-[#F4A62A]">
              Discover. Explore. Shop.
            </p>
            <p className="mt-3 text-xs sm:text-sm text-gray-300 leading-relaxed max-w-sm">
              A product discovery platform featuring curated finds and shopping
              links to partner retailers such as Meesho. Trending Picks does not
              process payments, orders, shipping, or delivery.
            </p>
          </div>

          {/* Shop Categories */}
          <div className="lg:col-span-4">
            <h3 className="text-sm font-bold text-white">Shop Categories</h3>
            <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:text-sm text-gray-300">
              {categories.map((category) => (
                <li key={category.id}>
                  <Link
                    to={`/categories/${category.slug}`}
                    className="hover:text-[#F4A62A] transition-colors"
                  >
                    {category.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Marketplace Links */}
          <div className="lg:col-span-3">
            <h3 className="text-sm font-bold text-white">Marketplace</h3>
            <ul className="mt-3 space-y-2 text-xs sm:text-sm text-gray-300">
              <li>
                <Link to="/" className="hover:text-[#F4A62A] transition-colors">
                  Home
                </Link>
              </li>
              <li>
                <Link
                  to="/categories"
                  className="hover:text-[#F4A62A] transition-colors"
                >
                  All Categories
                </Link>
              </li>
              <li>
                <Link
                  to="/#how-it-works"
                  className="hover:text-[#F4A62A] transition-colors"
                >
                  How It Works
                </Link>
              </li>
              <li>
                <Link
                  to="/account"
                  className="hover:text-[#F4A62A] transition-colors"
                >
                  User Account
                </Link>
              </li>
              <li>
                <Link
                  to="/admin"
                  className="hover:text-[#F4A62A] transition-colors"
                >
                  Catalog Admin
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </footer>
  );
}
