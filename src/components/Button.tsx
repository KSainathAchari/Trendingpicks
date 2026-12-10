import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';

type ButtonVariant =
  | 'primary'
  | 'accent'
  | 'secondary'
  | 'outline'
  | 'dark-outline'
  | 'ghost';
type ButtonSize = 'sm' | 'md' | 'lg';

const BASE_CLASSES =
  'inline-flex items-center justify-center gap-2 font-medium rounded-lg whitespace-nowrap shrink-0 transition-all duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171A2C] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#171A2C] text-white hover:bg-[#232842] active:translate-y-[0.5px]',
  accent:
    'bg-[#F4A62A] text-[#171A2C] font-semibold hover:bg-[#DF931A] active:translate-y-[0.5px]',
  secondary:
    'bg-[#F3F4F6] text-[#171A2C] hover:bg-gray-200',
  outline:
    'border border-gray-300 bg-white text-[#171A2C] hover:bg-[#F3F4F6]',
  'dark-outline':
    'border border-white/40 bg-[#171A2C]/80 text-white hover:bg-[#171A2C]',
  ghost:
    'bg-transparent text-[#171A2C] hover:bg-[#F3F4F6]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-9 px-3.5 py-1.5 text-xs',
  md: 'min-h-10 px-4 py-2 text-sm',
  lg: 'min-h-11 px-6 py-2.5 text-sm',
};

export function getButtonClasses(
  variant: ButtonVariant = 'primary',
  size: ButtonSize = 'md',
  extra = '',
): string {
  return `${BASE_CLASSES} ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${extra}`.trim();
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={getButtonClasses(variant, size, className)}
      {...rest}
    >
      {children}
    </button>
  );
}

interface ButtonLinkProps extends LinkProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}

export function ButtonLink({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...rest
}: ButtonLinkProps) {
  return (
    <Link className={getButtonClasses(variant, size, className)} {...rest}>
      {children}
    </Link>
  );
}

interface ExternalButtonLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}

export function ExternalButtonLink({
  variant = 'accent',
  size = 'md',
  className = '',
  children,
  ...rest
}: ExternalButtonLinkProps) {
  return (
    <a
      target="_blank"
      rel="noopener noreferrer sponsored"
      className={getButtonClasses(variant, size, className)}
      {...rest}
    >
      {children}
    </a>
  );
}
