// =========================================================================
// WYNKIE Design System — IconButton Component
// =========================================================================

import React from 'react';

export const IconButton = React.forwardRef(({
  icon,
  'aria-label': ariaLabel,
  label, // alias for aria-label
  variant = 'ghost', // 'ghost' | 'outline' | 'primary' | 'secondary'
  size = 'md', // 'sm' | 'md' | 'lg'
  disabled = false,
  className = '',
  type = 'button',
  ...props
}, ref) => {
  const variantStyles = {
    ghost:
      'bg-transparent text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] border border-transparent',
    outline:
      'bg-transparent text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-line)] hover:border-[var(--brand-primary)]/50 bg-[var(--bg-card)]',
    primary:
      'bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)] shadow-sm border border-transparent',
    secondary:
      'bg-[var(--bg-secondary)] text-[var(--text-main)] hover:bg-[var(--bg-card)] border border-[var(--border-line)]',
  };

  const sizeStyles = {
    sm: 'w-7 h-7 p-1 text-xs rounded-full',
    md: 'w-9 h-9 p-2 text-sm rounded-full',
    lg: 'w-11 h-11 p-2.5 text-base rounded-full',
  };

  const renderIcon = () => {
    if (!icon) return null;
    if (React.isValidElement(icon)) return icon;
    const IconComp = icon;
    return <IconComp className="w-4 h-4" />;
  };

  return (
    <button
      ref={ref}
      type={type}
      aria-label={ariaLabel || label}
      disabled={disabled}
      className={`
        inline-flex items-center justify-center select-none transition-all duration-150
        active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]
        disabled:opacity-40 disabled:pointer-events-none
        ${variantStyles[variant] || variantStyles.ghost}
        ${sizeStyles[size] || sizeStyles.md}
        ${className}
      `}
      {...props}
    >
      {renderIcon()}
    </button>
  );
});

IconButton.displayName = 'IconButton';
export default IconButton;
