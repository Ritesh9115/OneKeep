// =========================================================================
// WYNKIE — Official Brand Mascot & Symbol Animated Loader (Phase 5.1)
// Features running mascot animation, natural timing, speed trail,
// transparent asset integration, and reduced-motion compliance
// =========================================================================

import React, { useState, useEffect } from 'react';
import { getLogoAsset, BRAND_CONFIG } from '../../config/branding';

export const WynkieLoader = ({
  message = 'Finding your neighbourhood favourites…',
  subMessage = 'Connecting with local stores and services',
  className = '',
  size = 'md', // 'xs' | 'sm' | 'md' | 'lg' | 'fullscreen'
  variant = 'mascot', // 'mascot' | 'symbol'
}) => {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mediaQuery.matches);

    const handler = (e) => setPrefersReducedMotion(e.matches);
    mediaQuery.addEventListener('change', handler);
    return () => mediaQuery.removeEventListener('change', handler);
  }, []);

  const logoSrc = getLogoAsset();
  const mascotSrc = '/assets/wynkie-mascot-transparent.png';
  const mascotVideoSrc = '/assets/wynkie-mascot-loader-540p.mp4';

  const symbolSizes = {
    xs: 'w-6 h-6',
    sm: 'w-10 h-10',
    md: 'w-20 h-20 sm:w-24 sm:h-24',
    lg: 'w-32 h-32 sm:w-36 sm:h-36',
    fullscreen: 'w-36 h-36 sm:w-40 sm:h-40',
  };

  const isInline = size === 'xs' || size === 'sm';
  const useMascot = variant === 'mascot' && !isInline;

  const loaderContent = (
    <div
      className={`flex flex-col items-center justify-center text-center select-none ${
        isInline ? 'p-1 space-y-1.5' : 'p-6 space-y-4'
      } ${className}`}
    >
      {/* 1. Animated Graphic Stage */}
      <div className="relative flex items-center justify-center">
        {/* Soft Radial Brand Ambient Glow */}
        {!isInline && (
          <div
            className={`absolute -inset-4 rounded-full blur-2xl pointer-events-none transition-opacity ${
              prefersReducedMotion ? 'opacity-20' : 'opacity-40 animate-pulse'
            }`}
            style={{
              background:
                'radial-gradient(circle, rgba(255, 106, 40, 0.4) 0%, rgba(255, 196, 61, 0.15) 50%, transparent 75%)',
            }}
          />
        )}

        {useMascot ? (
          /* Running Mascot Graphic with Natural Animated Timing */
          <div
            className={`relative ${symbolSizes[size] || symbolSizes.md} flex items-center justify-center bg-transparent overflow-hidden rounded-2xl`}
          >
            {/* Luminous speed trail effect */}
            {!prefersReducedMotion && (
              <div
                className="absolute inset-0 pointer-events-none opacity-30 animate-pulse"
                style={{
                  background: 'linear-gradient(90deg, transparent 0%, rgba(255, 106, 40, 0.25) 50%, transparent 100%)',
                }}
              />
            )}
            <img
              src={mascotSrc}
              alt="WYNKIE Mascot Running"
              className={`w-full h-full object-contain drop-shadow-md select-none transition-transform duration-300 ${
                prefersReducedMotion ? 'opacity-95' : 'animate-[wynkie-bob_1.5s_ease-in-out_infinite]'
              }`}
              loading="eager"
              draggable={false}
            />
          </div>
        ) : (
          /* Clean Logo Symbol without rectangular background */
          <div
            className={`relative ${symbolSizes[size] || symbolSizes.md} flex items-center justify-center bg-transparent`}
          >
            <img
              src={logoSrc}
              alt={BRAND_CONFIG.logo.altText || 'WYNKIE'}
              className={`w-full h-full object-contain drop-shadow-md select-none transition-transform duration-300 ${
                prefersReducedMotion ? 'opacity-90' : 'animate-[wynkie-pulse_2s_ease-in-out_infinite]'
              }`}
              loading="eager"
              draggable={false}
            />
          </div>
        )}
      </div>

      {/* 2. Accessible Informational Message */}
      {!isInline && message && (
        <div className="space-y-1 max-w-xs animate-in fade-in duration-300">
          <h4 className="font-display font-bold text-sm sm:text-base text-[var(--text-main)] tracking-tight">
            {message}
          </h4>
          {subMessage && (
            <p className="text-xs text-[var(--text-muted)] font-normal leading-relaxed">
              {subMessage}
            </p>
          )}
        </div>
      )}
    </div>
  );

  if (size === 'fullscreen') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label={message}
        className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-main)]/85 backdrop-blur-md transition-colors animate-in fade-in duration-200"
      >
        {loaderContent}
      </div>
    );
  }

  return (
    <div role="status" aria-live="polite" aria-label={message} className="flex items-center justify-center">
      {loaderContent}
    </div>
  );
};

export default WynkieLoader;
