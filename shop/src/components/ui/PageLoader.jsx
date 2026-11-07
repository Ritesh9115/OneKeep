import React from 'react';
import WynkieLoader from './WynkieLoader';

export function PageLoader({
  variant = 'mascot',
  message = 'Loading WYNKIE...',
  className = '',
}) {
  if (variant === 'bar') {
    return (
      <div className={`fixed top-0 left-0 right-0 z-50 h-1 bg-transparent overflow-hidden ${className}`}>
        <div className="h-full bg-gradient-to-r from-[var(--brand-primary)] via-[var(--brand-secondary)] to-[var(--brand-yellow)] animate-[shimmer_1.5s_infinite] w-full origin-left" />
      </div>
    );
  }

  return (
    <div className={`min-h-[60vh] flex items-center justify-center p-6 ${className}`}>
      <WynkieLoader message={message} size="md" />
    </div>
  );
}

export default PageLoader;
