// =========================================================================
// WYNKIE Design System — Badge Component
// =========================================================================

import React from 'react';

export const Badge = ({
  children,
  variant = 'brand', // 'brand' | 'success' | 'neutral' | 'warning' | 'outline'
  size = 'md', // 'sm' | 'md'
  icon = null,
  className = '',
  ...props
}) => {
  const variantStyles = {
    brand:
      'bg-[var(--brand-glow)] text-[var(--brand-primary)] border border-[var(--brand-primary)]/20',
    success:
      'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20',
    neutral:
      'bg-[var(--bg-secondary)] text-[var(--text-muted)] border border-[var(--border-line)]',
    warning:
      'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20',
    outline:
      'bg-transparent text-[var(--text-main)] border border-[var(--border-line)]',
  };

  const sizeStyles = {
    sm: 'text-[10px] px-2 py-0.5 gap-1 rounded-full font-semibold',
    md: 'text-xs px-2.5 py-1 gap-1.5 rounded-full font-semibold',
  };

  return (
    <span
      className={`inline-flex items-center select-none ${variantStyles[variant] || variantStyles.brand} ${sizeStyles[size] || sizeStyles.md} ${className}`}
      {...props}
    >
      {icon && <span className="shrink-0">{icon}</span>}
      <span>{children}</span>
    </span>
  );
};

export default Badge;
