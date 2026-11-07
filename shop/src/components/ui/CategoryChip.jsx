// =========================================================================
// WYNKIE Design System — CategoryChip Component
// =========================================================================

import React from 'react';

export const CategoryChip = ({
  label,
  icon = null,
  active = false,
  count = null,
  onClick,
  className = '',
  ...props
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`
        inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold
        transition-all duration-150 shrink-0 select-none cursor-pointer
        ${
          active
            ? 'bg-[var(--brand-primary)] text-white shadow-sm shadow-[var(--brand-primary)]/20'
            : 'bg-[var(--bg-secondary)] text-[var(--text-muted)] border border-[var(--border-line)] hover:text-[var(--text-main)] hover:border-[var(--brand-primary)]/40'
        }
        ${className}
      `}
      {...props}
    >
      {icon && <span className="shrink-0">{icon}</span>}
      <span>{label}</span>
      {count !== null && count !== undefined && (
        <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${active ? 'bg-white/20 text-white' : 'bg-[var(--bg-card)] text-[var(--text-muted)]'}`}>
          {count}
        </span>
      )}
    </button>
  );
};

export default CategoryChip;
