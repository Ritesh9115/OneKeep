import React from 'react';
import { Logo } from './Logo';

export function VendorCenteredLoader({
  title = 'Setting up your WYNKIE workspace...',
  subtitle = 'Verifying your merchant session securely.',
  fullscreen = true,
}) {
  const isDark =
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

  const content = (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center text-center px-6 py-8 max-w-sm mx-auto"
    >
      <div className="relative flex items-center justify-center mb-4">
        <div
          className="absolute -inset-5 rounded-full blur-2xl pointer-events-none opacity-35 animate-pulse"
          style={{
            background:
              'radial-gradient(circle, rgba(255, 87, 34, 0.35) 0%, rgba(255, 138, 101, 0.14) 60%, transparent 80%)',
          }}
        />
        <img
          src={isDark ? '/assets/wynkie-mascot-dark.webp' : '/assets/wynkie-mascot-light.webp'}
          alt="WYNKIE"
          className="relative w-24 h-24 sm:w-28 sm:h-28 object-contain animate-bounce"
          style={{ animationDuration: '1.6s' }}
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
      </div>

      <div className="mb-3">
        <Logo size="md" />
      </div>

      <h2 className="font-display font-bold text-base sm:text-lg text-[var(--text-main)]">
        {title}
      </h2>
      {subtitle && (
        <p className="mt-1 text-xs text-[var(--text-muted)] leading-relaxed">{subtitle}</p>
      )}

      <div className="mt-4 w-44 h-1.5 rounded-full bg-[var(--bg-secondary)] overflow-hidden">
        <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-[#FF5722] to-[#FF8A65] animate-pulse" />
      </div>
    </div>
  );

  if (fullscreen) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-main)]/95 backdrop-blur-sm">
        {content}
      </div>
    );
  }

  return (
    <div className="min-h-[60vh] w-full flex items-center justify-center">
      {content}
    </div>
  );
}
