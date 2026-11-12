import { useEffect } from 'react';
import Lenis from 'lenis';
import { isBodyScrollLocked, subscribeBodyScrollLock } from './useBodyScrollLock';

export function useLenis(enabled = true) {
  useEffect(() => {
    // Respect user's reduced motion preference or explicit disable
    if (!enabled || typeof window === 'undefined') return;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const lenis = new Lenis({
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
      lenis.stop();
    }

    const unsubscribe = subscribeBodyScrollLock((locked) => {
      if (locked) {
        lenis.stop();
      } else {
        lenis.start();
      }
    });

    let rafId;
    function raf(time) {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    }
    rafId = requestAnimationFrame(raf);

    return () => {
      unsubscribe();
      cancelAnimationFrame(rafId);
      lenis.destroy();
    };
  }, [enabled]);
}
