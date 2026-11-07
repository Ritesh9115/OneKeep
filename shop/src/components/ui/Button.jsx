// =========================================================================
// WYNKIE Design System — Button Component
// Supports primary, secondary, outline, ghost, and destructive variants
// with strict contrast guarantees across light & dark themes.
// =========================================================================

import React from 'react';
import { Loader2 } from 'lucide-react';

export const Button = React.forwardRef(({
  children,
  variant = 'primary', // 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive'
  size = 'md', // 'sm' | 'md' | 'lg'
  isLoading = false,
  disabled = false,
  leftIcon = null,
  rightIcon = null,
  className = '',
  type = 'button',
  ...props
}, ref) => {
  const variantStyles = {
    primary:
      'bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)] shadow-sm hover:shadow-md hover:shadow-[var(--brand-primary)]/20 border border-transparent',
    secondary:
      'bg-[var(--bg-secondary)] text-[var(--text-main)] hover:bg-[var(--bg-card)] border border-[var(--border-line)] hover:border-[var(--brand-primary)]/40',
    outline:
      'bg-transparent text-[var(--text-main)] border border-[var(--border-line)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]',
    ghost:
      'bg-transparent text-[var(--text-main)] hover:bg-[var(--bg-secondary)] border border-transparent',
    destructive:
      'bg-red-600 text-white hover:bg-red-700 shadow-sm border border-transparent',
  };

  const sizeStyles = {
    sm: 'h-8 px-3 text-xs gap-1.5 rounded-full font-medium',
    md: 'h-10 px-5 text-sm gap-2 rounded-full font-semibold',
    lg: 'h-12 px-7 text-base gap-2.5 rounded-full font-semibold',
  };

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || isLoading}
      className={`
        inline-flex items-center justify-center select-none transition-all duration-150
        active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-2
        disabled:opacity-45 disabled:pointer-events-none disabled:active:scale-100
        ${variantStyles[variant] || variantStyles.primary}
        ${sizeStyles[size] || sizeStyles.md}
        ${className}
      `}
      {...props}
    >
      {isLoading ? (
        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
      ) : (
        <>
          {leftIcon && <span className="shrink-0">{leftIcon}</span>}
          <span>{children}</span>
          {rightIcon && <span className="shrink-0">{rightIcon}</span>}
        </>
      )}
    </button>
  );
});

Button.displayName = 'Button';
export default Button;
