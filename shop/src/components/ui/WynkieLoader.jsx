// =========================================================================
// WYNKIE — Official Mascot Loader Component
// Features the running WYNKIE mascot in W-cap with speed lines & dust puffs
// =========================================================================

import React, { useState, useEffect } from 'react';
import { BRAND_CONFIG } from '../../config/branding';

export const WynkieLoader = ({
  message = 'Finding your neighbourhood favourites…',
  subMessage = 'Connecting with local stores and services',
  className = '',
  size = 'md', // 'sm' | 'md' | 'lg' | 'fullscreen'
}) => {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [videoError, setVideoError] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mediaQuery.matches);

    const handler = (e) => setPrefersReducedMotion(e.matches);
    mediaQuery.addEventListener('change', handler);
    return () => mediaQuery.removeEventListener('change', handler);
  }, []);

  const sizeDimensions = {
    sm: 'w-48 max-w-[200px]',
    md: 'w-64 max-w-[260px]',
    lg: 'w-80 max-w-[320px]',
    fullscreen: 'w-72 sm:w-80',
  };

  const containerContent = (
    <div className={`flex flex-col items-center justify-center text-center p-6 space-y-4 select-none ${className}`}>
      {/* Subtle warm orange gradient blush surrounding mascot */}
      <div className="relative">
        <div
          className="absolute -inset-6 rounded-full blur-2xl opacity-40 animate-pulse pointer-events-none"
          style={{ background: 'radial-gradient(circle, rgba(255, 90, 31, 0.45) 0%, rgba(255, 200, 61, 0.2) 60%, transparent 80%)' }}
        />

        {/* Mascot Squircle Panel Container */}
        <div className={`relative ${sizeDimensions[size] || sizeDimensions.md} aspect-[16/9] overflow-hidden rounded-[28px] bg-[#000000] shadow-2xl border border-[var(--border-line)]/40 flex items-center justify-center`}>
          {prefersReducedMotion || videoError ? (
            <img
              src={BRAND_CONFIG.logo.mascotPoster}
              alt="WYNKIE Mascot"
              className="w-full h-full object-contain"
              loading="eager"
            />
          ) : (
            <video
              poster={BRAND_CONFIG.logo.mascotPoster}
              autoPlay
              loop
              muted
              playsInline
              onError={() => setVideoError(true)}
              className="w-full h-full object-contain"
              aria-label="WYNKIE Mascot Loading Animation"
            >
              <source src={BRAND_CONFIG.logo.mascotVideo} type="video/mp4" />
              <source src={BRAND_CONFIG.logo.mascotVideoFull} type="video/mp4" />
            </video>
          )}
        </div>
      </div>

      {/* Supporting Text */}
      <div className="space-y-1">
        <h4 className="font-display font-bold text-base sm:text-lg text-[var(--text-main)] tracking-tight">
          {message}
        </h4>
        {subMessage && (
          <p className="text-xs text-[var(--text-muted)] font-normal">
            {subMessage}
          </p>
        )}
      </div>
    </div>
  );

  if (size === 'fullscreen') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-main)]/90 backdrop-blur-md transition-colors"
      >
        {containerContent}
      </div>
    );
  }

  return (
    <div role="status" aria-live="polite">
      {containerContent}
    </div>
  );
};

export default WynkieLoader;
