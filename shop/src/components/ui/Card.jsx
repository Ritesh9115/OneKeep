// =========================================================================
// WYNKIE Design System — Card Component
// Pure solid surfaces with soft controlled shadows and subtle semantic borders.
// Strictly avoids harsh black outlines.
// =========================================================================

import React from 'react';

export const Card = ({
  children,
  variant = 'default', // 'default' | 'elevated' | 'subtle' | 'interactive'
  className = '',
  onClick,
  ...props
}) => {
  const variantStyles = {
    default:
      'bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm',
    elevated:
      'bg-[var(--bg-card)] border border-[var(--border-line)] wynkie-card-shadow',
    subtle:
      'bg-[var(--bg-secondary)] border border-[var(--border-line)]/50',
    interactive:
      'bg-[var(--bg-card)] border border-[var(--border-line)] hover:border-[var(--brand-primary)]/40 hover:shadow-md transition-all duration-200 cursor-pointer active:scale-[0.995]',
  };

  const Component = onClick ? 'div' : 'div';

  return (
    <Component
      onClick={onClick}
      className={`rounded-2xl overflow-hidden ${variantStyles[variant] || variantStyles.default} ${className}`}
      {...props}
    >
      {children}
    </Component>
  );
};

export default Card;
