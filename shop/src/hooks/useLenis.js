import { useEffect } from 'react';
import { isBodyScrollLocked, subscribeBodyScrollLock } from './useBodyScrollLock';

export function useLenis(enabled = true) {
  useEffect(() => {
    // Respect user's reduced motion preference or explicit disable
    if (!enabled || typeof window === 'undefined') return;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    let cancelled = false;
    let rafId = null;
    let idleId = null;
    let timeoutId = null;
    let unsubscribeLock = null;
    let lenisInstance = null;

    const initLenis = async () => {
      try {
        const mod = await import('lenis');
        if (cancelled) return;
        const Lenis = mod.default || mod;
        lenisInstance = new Lenis({
          duration: 1.1,
          easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
          orientation: 'vertical',
          gestureOrientation: 'vertical',
          smoothWheel: true,
          wheelMultiplier: 0.9,
          touchMultiplier: 1.2,
          infinite: false,
        });

        if (isBodyScrollLocked()) {
          lenisInstance.stop();
        }

        unsubscribeLock = subscribeBodyScrollLock((locked) => {
          if (!lenisInstance) return;
          if (locked) {
            lenisInstance.stop();
          } else {
            lenisInstance.start();
          }
        });

        function raf(time) {
          if (cancelled || !lenisInstance) return;
          lenisInstance.raf(time);
          rafId = requestAnimationFrame(raf);
        }
        rafId = requestAnimationFrame(raf);
      } catch {
        // Non-critical smooth scroll enhancement failure
      }
    };

    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(() => {
        initLenis();
      }, { timeout: 600 });
    } else {
      timeoutId = window.setTimeout(initLenis, 150);
    }

    return () => {
      cancelled = true;
      if (idleId !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      if (unsubscribeLock) unsubscribeLock();
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (lenisInstance) lenisInstance.destroy();
    };
  }, [enabled]);
}
