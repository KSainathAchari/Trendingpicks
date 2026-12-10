import { ShieldAlert, ShoppingBag, X } from 'lucide-react';
import type { Product } from '../types/catalog';
import { Button, ButtonLink } from './Button';

interface AffiliatePendingModalProps {
  product: Product | null;
  onClose: () => void;
}

export function AffiliatePendingModal({
  product,
  onClose,
}: AffiliatePendingModalProps) {
  if (!product) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="affiliate-pending-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#171A2C]/55 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-md bg-white rounded-xl border border-gray-200 shadow-xl p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#F4A62A]/15 text-[#171A2C] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-[#F4A62A]" aria-hidden="true" />
            </div>
            <h3
              id="affiliate-pending-title"
              className="text-lg font-bold text-[#171A2C]"
            >
              Preview Item Notice
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product preview notice"
            className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#171A2C] hover:bg-[#F3F4F6] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-4 text-sm text-[#4B5563] leading-relaxed">
          <strong className="font-semibold text-[#171A2C]">{product.name}</strong>{' '}
          is a catalog preview item and does not currently have an active
          shopping link.
        </p>

        <p className="mt-3 text-sm text-[#4B5563] leading-relaxed">
          Published listings include shopping links to partner retailers such as
          Meesho, where payments, orders, shipping, and delivery are handled
          directly.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
          <Button variant="secondary" size="md" onClick={onClose}>
            Keep Browsing
          </Button>
          <ButtonLink to="/categories" variant="primary" size="md" onClick={onClose}>
            <ShoppingBag className="w-4 h-4" aria-hidden="true" />
            Explore Categories
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}
