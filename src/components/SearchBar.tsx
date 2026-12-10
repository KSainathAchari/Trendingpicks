import { Search, X } from 'lucide-react';
import type { FormEvent } from 'react';
import { Button } from './Button';

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  placeholder?: string;
  label?: string;
  id?: string;
  showSubmitButton?: boolean;
  className?: string;
}

export function SearchBar({
  value,
  onChange,
  onSubmit,
  placeholder = 'Search kurtis, home decor, bags, electronics...',
  label = 'Search Trending Picks catalog',
  id = 'catalog-search-input',
  showSubmitButton = true,
  className = '',
}: SearchBarProps) {
  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit?.();
  };

  return (
    <form
      onSubmit={handleFormSubmit}
      role="search"
      className={`flex items-center gap-2 w-full ${className}`}
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="relative flex-1">
        <Search
          className="w-4 h-4 text-[#6B7280] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          id={id}
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full min-h-11 pl-10 pr-10 py-2.5 text-sm text-[#171A2C] placeholder:text-[#6B7280] bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C] focus:ring-2 focus:ring-[#171A2C]/15 transition-colors"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Clear search query"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#6B7280] hover:text-[#171A2C] rounded cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {showSubmitButton && (
        <Button type="submit" variant="accent" size="lg">
          Search
        </Button>
      )}
    </form>
  );
}
