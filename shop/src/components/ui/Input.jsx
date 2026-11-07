// =========================================================================
// WYNKIE Design System — Input Component
// =========================================================================

import React from 'react';

export const Input = React.forwardRef(({
  label = null,
  error = null,
  helperText = null,
  leftIcon = null,
  rightIcon = null,
  className = '',
  id,
  ...props
}, ref) => {
  const inputId = id || (label ? `input-${label.toLowerCase().replace(/\s+/g, '-')}` : undefined);

  return (
    <div className="w-full space-y-1.5 text-left">
      {label && (
        <label htmlFor={inputId} className="block text-xs font-semibold text-[var(--text-main)]">
          {label}
        </label>
      )}

      <div className={`
        relative flex items-center bg-[var(--bg-secondary)] border rounded-2xl transition-all duration-150
        ${error ? 'border-red-500 focus-within:ring-2 focus-within:ring-red-500/20' : 'border-[var(--border-line)] focus-within:border-[var(--brand-primary)] focus-within:ring-2 focus-within:ring-[var(--brand-primary)]/15'}
      `}>
        {leftIcon && (
          <div className="pl-3.5 pr-1 text-[var(--text-muted)] shrink-0">
            {leftIcon}
          </div>
        )}

        <input
          ref={ref}
          id={inputId}
          className={`
            w-full bg-transparent px-3.5 py-2.5 text-sm text-[var(--text-main)] placeholder-[var(--text-muted)]
            focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed
            ${leftIcon ? 'pl-1' : ''}
            ${rightIcon ? 'pr-1' : ''}
            ${className}
          `}
          {...props}
        />

        {rightIcon && (
          <div className="pr-3.5 pl-1 text-[var(--text-muted)] shrink-0">
            {rightIcon}
          </div>
        )}
      </div>

      {error ? (
        <p className="text-[11px] text-red-600 font-medium pl-1">{error}</p>
      ) : helperText ? (
        <p className="text-[11px] text-[var(--text-muted)] pl-1">{helperText}</p>
      ) : null}
    </div>
  );
});

Input.displayName = 'Input';
export default Input;
