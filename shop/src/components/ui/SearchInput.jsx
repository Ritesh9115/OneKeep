// =========================================================================
// WYNKIE Design System — SearchInput Component
// Properly handles responsive sizing, clear button, and accessible controls
// =========================================================================

import React from 'react';
import { Search, X, Sparkles } from 'lucide-react';

export const SearchInput = React.forwardRef(({
  value = '',
  onChange,
  onClear,
  onAiToggle,
  isAiActive = false,
  placeholder = 'Search shops, groceries, food, repairs…',
  className = '',
  size = 'md', // 'sm' | 'md' | 'lg'
  ...props
}, ref) => {
  const sizeStyles = {
    sm: 'h-9 text-xs pl-8 pr-16',
    md: 'h-11 text-sm pl-10 pr-20',
    lg: 'h-13 text-base pl-12 pr-24',
  };

  const iconSizes = {
    sm: 'w-3.5 h-3.5 left-2.5',
    md: 'w-4 h-4 left-3.5',
    lg: 'w-5 h-5 left-4',
  };

  return (
    <div className={`relative flex items-center w-full ${className}`}>
      <Search className={`absolute text-[var(--text-muted)] pointer-events-none transition-colors ${iconSizes[size] || iconSizes.md}`} />

      <input
        ref={ref}
        type="search"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className={`
          w-full bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-full
          text-[var(--text-main)] placeholder-[var(--text-muted)]
          focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/15
          transition-all duration-150
          ${sizeStyles[size] || sizeStyles.md}
        `}
        {...props}
      />

      <div className="absolute right-2.5 flex items-center gap-1">
        {value && onClear && (
          <button
            type="button"
            onClick={onClear}
            className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--border-line)]/50 transition-colors"
            aria-label="Clear search input"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        {onAiToggle && (
          <button
            type="button"
            onClick={onAiToggle}
            className={`px-2 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 transition-all ${
              isAiActive
                ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                : 'bg-[var(--bg-card)] text-[var(--text-muted)] border border-[var(--border-line)] hover:text-[var(--brand-primary)]'
            }`}
            title="Toggle AI natural language search"
          >
            <Sparkles className="w-3 h-3 text-amber-400" />
            <span className="hidden sm:inline">AI</span>
          </button>
        )}
      </div>
    </div>
  );
});

SearchInput.displayName = 'SearchInput';
export default SearchInput;
