export function BrandMark({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle cx="18" cy="18" r="18" fill="#171A2C" />
      <path
        d="M10.5 12.5H25.5M18 12.5V25.5"
        stroke="#FFFFFF"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <circle cx="24.5" cy="23.5" r="3" fill="#F4A62A" />
    </svg>
  );
}
