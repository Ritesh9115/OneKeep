import React from 'react';
import { PackageSearch } from 'lucide-react';
import Button from './Button';

export function EmptyState({
  icon: Icon = PackageSearch,
  title = 'Nothing found here',
  message = 'Try adjusting your search or filters to discover local items and services.',
  actionLabel,
  onAction,
  className = '',
}) {
  return (
    <div className={`flex flex-col items-center justify-center text-center p-8 md:p-12 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] ${className}`}>
      <div className="w-14 h-14 rounded-2xl bg-[var(--bg-secondary)] flex items-center justify-center text-[var(--brand-primary)] mb-4 shadow-sm">
        <Icon className="w-7 h-7" />
      </div>
      <h3 className="text-base md:text-lg font-semibold text-[var(--text-main)] mb-1.5">
        {title}
      </h3>
      <p className="text-xs md:text-sm text-[var(--text-muted)] max-w-sm mb-6 leading-relaxed">
        {message}
      </p>
      {actionLabel && onAction && (
        <Button variant="primary" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

export default EmptyState;
