import React from 'react';

export function Skeleton({
  variant = 'rectangular',
  width,
  height,
  className = '',
}) {
  const variantStyles = {
    text: 'h-4 rounded-md',
    circular: 'rounded-full',
    rectangular: 'rounded-none',
    rounded: 'rounded-xl',
  };

  const style = {};
  if (width) style.width = typeof width === 'number' ? `${width}px` : width;
  if (height) style.height = typeof height === 'number' ? `${height}px` : height;

  return (
    <div
      aria-hidden="true"
      style={style}
      className={`animate-pulse bg-[var(--border-line)]/60 ${variantStyles[variant] || variantStyles.rounded} ${className}`}
    />
  );
}

export function ProductCardSkeleton() {
  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl p-3.5 space-y-3">
      <Skeleton height={140} variant="rounded" className="w-full" />
      <div className="space-y-2">
        <Skeleton height={16} width="70%" variant="text" />
        <Skeleton height={12} width="40%" variant="text" />
      </div>
      <div className="flex items-center justify-between pt-2">
        <Skeleton height={18} width="30%" variant="text" />
        <Skeleton height={32} width={64} variant="rounded" />
      </div>
    </div>
  );
}

export default Skeleton;
