import type { ReactNode } from 'react';

interface SectionHeaderProps {
  kicker?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function SectionHeader({
  kicker,
  title,
  description,
  action,
}: SectionHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
      <div className="max-w-2xl">
        {kicker && (
          <p className="text-xs font-semibold tracking-wide text-[#F4A62A] mb-1.5">
            {kicker}
          </p>
        )}
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#171A2C] text-balance">
          {title}
        </h2>
        {description && (
          <p className="mt-2 text-sm sm:text-base text-[#4B5563] leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
