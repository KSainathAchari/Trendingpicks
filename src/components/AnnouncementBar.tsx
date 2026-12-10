import { ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

export function AnnouncementBar() {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  return (
    <div className="bg-[#171A2C] text-white border-b border-white/10">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-8 flex items-center justify-between gap-3 text-[11px] sm:text-xs">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 truncate">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#F4A62A] shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Discover. Explore. Shop.
          </span>
          <span className="text-white/35 hidden sm:inline" aria-hidden="true">
            |
          </span>
          <span className="text-gray-200 truncate">
            Curated product discovery — explore picks here and shop directly with partner retailers like Meesho
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <Link
            to="/#how-it-works"
            className="hidden sm:inline font-medium text-[#F4A62A] hover:underline whitespace-nowrap"
          >
            How It Works
          </Link>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss announcement bar"
            className="p-1 text-gray-300 hover:text-white rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
