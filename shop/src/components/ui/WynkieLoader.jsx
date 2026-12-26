// =========================================================================
// WYNKIE — Official Running Mascot & Theme-Aware Symbol Loader (Gate G)
// Features transparent segmented mascot stride runner (no opaque boxes),
// light/dark variants, progressive cadence, fast viewport sprint-exit on
// readiness without artificial delays, and reduced-motion compliance.
// =========================================================================

import React, { useState, useEffect, useRef } from 'react';
import { getLogoAsset, getMascotAssets, BRAND_CONFIG } from '../../config/branding';
import { useOptionalTheme } from '../../context/ThemeContext';

const DEFAULT_MESSAGE = 'Finding your neighbourhood favourites…';
const DEFAULT_SUBMESSAGE = 'Connecting with local stores and services';

function resolveDocumentTheme() {
  if (typeof document === 'undefined') return 'light';
  const root = document.documentElement;
  if (root.getAttribute('data-theme') === 'dark' || root.classList.contains('dark')) {
    return 'dark';
  }
  return 'light';
}

export const WynkieLoader = ({
  message,
  subMessage = DEFAULT_SUBMESSAGE,
  className = '',
  size = 'md', // 'xs' | 'sm' | 'md' | 'lg' | 'fullscreen'
  variant = 'mascot', // 'mascot' | 'symbol'
  isReady = false,
  onExited,
  children = null,
}) => {
  const themeCtx = useOptionalTheme();
  const activeTheme = themeCtx?.theme || resolveDocumentTheme();
  const isDark = activeTheme === 'dark';

  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  // Track whether caller supplied explicit ready=true on mount (zero artificial delay)
  const initiallyReadyRef = useRef(Boolean(isReady));
  const [phase, setPhase] = useState(() => (initiallyReadyRef.current ? 'exited' : 'running'));
  const [stridePace, setStridePace] = useState('normal'); // 'normal' | 'brisk' | 'sprint'
  const [spriteError, setSpriteError] = useState(false);
  const [staticError, setStaticError] = useState(false);

  const onExitedRef = useRef(onExited);
  useEffect(() => {
    onExitedRef.current = onExited;
  }, [onExited]);

  const exitNotifiedRef = useRef(false);
  useEffect(() => {
    if (phase === 'exited' && !exitNotifiedRef.current) {
      exitNotifiedRef.current = true;
      onExitedRef.current?.();
    }
  }, [phase]);

  // Dynamically respect prefers-reduced-motion
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mediaQuery.matches);

    const handler = (e) => setPrefersReducedMotion(e.matches);
    mediaQuery.addEventListener('change', handler);
    return () => mediaQuery.removeEventListener('change', handler);
  }, []);

  // Reset image error state when theme switches between light/dark assets
  useEffect(() => {
    setSpriteError(false);
    setStaticError(false);
  }, [activeTheme]);

  // Progressive speed ramp while waiting for readiness
  useEffect(() => {
    if (isReady || phase === 'exited' || prefersReducedMotion) return undefined;

    setStridePace('normal');
    const briskTimer = window.setTimeout(() => {
      setStridePace((prev) => (prev === 'sprint' ? prev : 'brisk'));
    }, 450);
    const fastTimer = window.setTimeout(() => {
      setStridePace('sprint');
    }, 1150);

    return () => {
      window.clearTimeout(briskTimer);
      window.clearTimeout(fastTimer);
    };
  }, [isReady, phase, prefersReducedMotion]);

  // Read through a ref: the sequence below changes the phase itself, and must not restart when it does
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  // Readiness exit sequence: accelerate -> sprint rapidly off viewport -> reveal content immediately
  useEffect(() => {
    if (!isReady) {
      if (phaseRef.current === 'exited' && !initiallyReadyRef.current) {
        exitNotifiedRef.current = false;
        setPhase('running');
      }
      return undefined;
    }

    if (phaseRef.current === 'exited') {
      return undefined;
    }

    if (prefersReducedMotion || variant === 'symbol' || size === 'xs') {
      setPhase('exited');
      return undefined;
    }

    setPhase('accelerating');
    setStridePace('sprint');

    const accelTimer = window.setTimeout(() => {
      setPhase('exiting');
    }, 120);

    const doneTimer = window.setTimeout(() => {
      setPhase('exited');
    }, 360);

    return () => {
      window.clearTimeout(accelTimer);
      window.clearTimeout(doneTimer);
    };
  }, [isReady, prefersReducedMotion, variant, size]);

  // Already-ready or completed exit reveals wrapped content without blocking
  if (phase === 'exited') {
    return children || null;
  }

  const logoSrc = getLogoAsset(activeTheme);
  const mascotAssets = getMascotAssets(activeTheme);

  const stageSizes = {
    xs: 'w-6 h-6',
    sm: 'w-10 h-10',
    md: 'w-24 h-20 sm:w-24 sm:h-20',
    lg: 'w-28 h-24 sm:w-32 sm:h-28',
    fullscreen: 'w-28 h-24 sm:w-32 sm:h-28',
  };

  const isInline = size === 'xs' || size === 'sm';
  const useMascot = variant === 'mascot' && !isInline && !staticError;

  const strideDurationMap = {
    normal: '0.88s',
    brisk: '0.58s',
    sprint: '0.32s',
  };
  const trailDurationMap = {
    normal: '0.75s',
    brisk: '0.48s',
    sprint: '0.26s',
  };

  const strideDuration = strideDurationMap[stridePace] || '0.88s';
  const trailDuration = trailDurationMap[stridePace] || '0.75s';

  const resolvedMessage = message !== undefined ? message : isInline ? '' : DEFAULT_MESSAGE;
  const accessibleLabel = resolvedMessage || 'Loading WYNKIE';

  const activeStaticSrc = spriteError ? mascotAssets.fallbackSrc : mascotAssets.staticSrc;
  const shouldAnimateSprite = useMascot && !prefersReducedMotion && !spriteError;

  const loaderContent = (
    <div
      className={`flex flex-col items-center justify-center text-center select-none bg-transparent ${
        isInline ? 'p-1 space-y-1.5' : 'p-6 space-y-4 overflow-x-clip'
      } ${className}`}
    >
      {/* 1. Transparent Graphic Stage (Zero rectangular box backdrops) */}
      <div
        className={`relative flex items-center justify-center bg-transparent ${
          phase === 'exiting' ? 'wynkie-runner-stage-exit' : ''
        }`}
      >
        {/* Subtle Theme-Complementary Ambient Glow */}
        {!isInline && (
          <div
            className={`absolute -inset-6 rounded-full blur-2xl pointer-events-none transition-opacity duration-300 ${
              prefersReducedMotion
                ? isDark
                  ? 'opacity-25'
                  : 'opacity-15'
                : stridePace === 'sprint'
                  ? isDark
                    ? 'opacity-55'
                    : 'opacity-35'
                  : isDark
                    ? 'opacity-35'
                    : 'opacity-22'
            }`}
            style={{
              background: isDark
                ? 'radial-gradient(circle, rgba(255, 106, 40, 0.36) 0%, rgba(255, 200, 61, 0.14) 55%, transparent 78%)'
                : 'radial-gradient(circle, rgba(255, 106, 40, 0.24) 0%, rgba(255, 154, 31, 0.1) 55%, transparent 78%)',
            }}
          />
        )}

        {useMascot ? (
          <div
            className={`relative ${stageSizes[size] || stageSizes.md} flex items-center justify-center bg-transparent`}
            data-testid="wynkie-mascot-stage"
            data-pace={stridePace}
          >
            {/* Dynamic Progressive Speed Trail (Theme-adapted, disabled in reduced motion) */}
            {!prefersReducedMotion && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -left-8 inset-y-3 w-12 flex flex-col justify-around"
                style={{ '--trail-duration': trailDuration }}
              >
                <span
                  className={`wynkie-trail-streak block h-[2px] rounded-full ${
                    stridePace === 'sprint' ? 'w-11' : stridePace === 'brisk' ? 'w-9' : 'w-6'
                  }`}
                  style={{
                    background: isDark
                      ? 'linear-gradient(90deg, transparent, rgba(255, 200, 61, 0.85))'
                      : 'linear-gradient(90deg, transparent, rgba(255, 106, 40, 0.55))',
                  }}
                />
                <span
                  className={`wynkie-trail-streak block h-[2.5px] rounded-full ${
                    stridePace === 'sprint' ? 'w-12' : stridePace === 'brisk' ? 'w-10' : 'w-8'
                  }`}
                  style={{
                    animationDelay: '120ms',
                    background: isDark
                      ? 'linear-gradient(90deg, transparent, rgba(255, 154, 31, 0.92))'
                      : 'linear-gradient(90deg, transparent, rgba(255, 106, 40, 0.7))',
                  }}
                />
                <span
                  className={`wynkie-trail-streak block h-[2px] rounded-full ${
                    stridePace === 'sprint' ? 'w-10' : 'w-7'
                  }`}
                  style={{
                    animationDelay: '240ms',
                    background: isDark
                      ? 'linear-gradient(90deg, transparent, rgba(255, 90, 31, 0.8))'
                      : 'linear-gradient(90deg, transparent, rgba(255, 154, 31, 0.55))',
                  }}
                />
              </div>
            )}

            {shouldAnimateSprite ? (
              <div
                className="w-full h-full overflow-hidden bg-transparent"
                style={{ aspectRatio: mascotAssets.aspectRatio }}
              >
                <div
                  className="h-full wynkie-mascot-strip bg-transparent"
                  style={{
                    width: `${mascotAssets.frames * 100}%`,
                    animationDuration: strideDuration,
                    animationTimingFunction: `steps(${mascotAssets.frames}, end)`,
                  }}
                >
                  <img
                    src={mascotAssets.spriteSrc}
                    alt="WYNKIE Mascot Running"
                    onError={() => setSpriteError(true)}
                    className="w-full h-full block object-fill select-none pointer-events-none"
                    loading="eager"
                    draggable={false}
                  />
                </div>
              </div>
            ) : (
              <img
                src={activeStaticSrc}
                alt={prefersReducedMotion ? 'WYNKIE Mascot (Reduced Motion)' : 'WYNKIE Mascot'}
                onError={() => setStaticError(true)}
                className="w-full h-full object-contain select-none pointer-events-none"
                style={{ aspectRatio: mascotAssets.aspectRatio }}
                loading="eager"
                draggable={false}
              />
            )}
          </div>
        ) : (
          /* Clean Transparent Theme-Aware W Logo Fallback (Zero black/white rectangle) */
          <div
            className={`relative ${stageSizes[size] || stageSizes.md} flex items-center justify-center bg-transparent`}
            data-testid="wynkie-symbol-stage"
          >
            <img
              src={logoSrc}
              alt={BRAND_CONFIG.logo.altText || 'WYNKIE'}
              className={`w-full h-full object-contain select-none transition-transform duration-300 ${
                prefersReducedMotion ? 'opacity-90' : 'animate-[wynkie-pulse_2s_ease-in-out_infinite]'
              }`}
              style={{ aspectRatio: BRAND_CONFIG.logo.aspectRatio }}
              loading="eager"
              draggable={false}
            />
          </div>
        )}
      </div>

      {/* 2. Accessible Informational Message */}
      {size !== 'xs' && resolvedMessage && (
        <div className="space-y-1 max-w-xs">
          <h4
            className={`font-display font-bold tracking-tight text-[var(--text-main)] ${
              size === 'sm' ? 'text-xs' : 'text-sm sm:text-base'
            }`}
          >
            {resolvedMessage}
          </h4>
          {!isInline && subMessage && (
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
        aria-label={accessibleLabel}
        data-phase={phase}
        data-theme={activeTheme}
        data-reduced-motion={prefersReducedMotion ? 'true' : 'false'}
        className={`fixed inset-0 z-50 flex items-center justify-center transition-colors duration-200 ${
          isDark ? 'bg-[#121214]/92 backdrop-blur-md' : 'bg-[#FCF8F3]/92 backdrop-blur-md'
        }`}
      >
        {loaderContent}
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={accessibleLabel}
      data-phase={phase}
      data-theme={activeTheme}
      data-reduced-motion={prefersReducedMotion ? 'true' : 'false'}
      className={`flex items-center justify-center bg-transparent ${
        isInline ? '' : 'w-full min-h-[50vh] sm:min-h-[60vh] mx-auto'
      }`}
    >
      {loaderContent}
    </div>
  );
};

export default WynkieLoader;
